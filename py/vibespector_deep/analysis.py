"""The analyses themselves.

Everything here operates on the *runtime* graph: `type-only` and `server-action`
edges are dropped before anything is computed. That is not a detail. A type
import is erased at build time and an action call is a network hop, so counting
either as a dependency manufactures clusters, cycles and chokepoints that do not
exist — and a report containing fiction stops being read.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable

import networkx as nx

#: Edge kinds that do not put one module inside another's bundle.
#: Mirrors ``ERASED_EDGE_KINDS`` in ``packages/core/src/util/reachability.ts``.
ERASED_EDGE_KINDS = frozenset({"type-only", "server-action"})


@dataclass(frozen=True)
class DeepRequest:
    nodes: list[str]
    #: ``(from, to, kind)`` triples.
    edges: list[tuple[str, str, str]]
    #: Maximum number of feedback edges to suggest cutting.
    max_feedback_edges: int = 12
    #: Communities smaller than this are folded into no cluster at all.
    min_cluster_size: int = 2
    #: Deterministic seed for Louvain, which is otherwise randomised.
    seed: int = 20_260_726

    @staticmethod
    def from_json(payload: dict[str, Any]) -> "DeepRequest":
        raw_edges = payload.get("edges") or []
        edges = [
            (str(edge["from"]), str(edge["to"]), str(edge.get("kind", "import")))
            for edge in raw_edges
            if edge.get("from") and edge.get("to")
        ]
        options = payload.get("options") or {}
        return DeepRequest(
            nodes=[str(node) for node in (payload.get("nodes") or [])],
            edges=edges,
            max_feedback_edges=int(options.get("maxFeedbackEdges", 12)),
            min_cluster_size=int(options.get("minClusterSize", 2)),
            seed=int(options.get("seed", 20_260_726)),
        )


@dataclass
class DeepResult:
    #: ``node id -> {"pagerank": float, "betweenness": float}``
    metrics: dict[str, dict[str, float]] = field(default_factory=dict)
    #: ``[{"id", "label", "nodes"}]`` — the architectural clusters.
    clusters: list[dict[str, Any]] = field(default_factory=list)
    #: Every elementary cycle found, capped.
    cycles: list[list[str]] = field(default_factory=list)
    #: Edges whose removal breaks the most cycles, best first.
    feedback_edges: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        return {
            "metrics": self.metrics,
            "clusters": self.clusters,
            "cycles": self.cycles,
            "feedbackEdges": self.feedback_edges,
            "notes": self.notes,
        }


def analyze(request: DeepRequest) -> DeepResult:
    graph = _build(request)
    result = DeepResult()

    if graph.number_of_nodes() == 0:
        result.notes.append("Empty graph — nothing to analyze.")
        return result

    result.metrics = _metrics(graph)
    result.clusters = _clusters(graph, request)
    result.cycles, capped = _cycles(graph)
    if capped:
        result.notes.append(
            f"Cycle enumeration stopped at {len(result.cycles)} — "
            "the graph has more cycles than are worth listing."
        )
    result.feedback_edges = _feedback_edges(result.cycles, request.max_feedback_edges)
    return result


def _build(request: DeepRequest) -> nx.DiGraph:
    graph = nx.DiGraph()
    graph.add_nodes_from(request.nodes)
    known = set(request.nodes)

    for source, target, kind in request.edges:
        if kind in ERASED_EDGE_KINDS:
            continue
        if source not in known or target not in known:
            continue
        # A module importing itself is legal and meaningless; a self-loop makes
        # every centrality measure marginally wrong for no gain.
        if source == target:
            continue
        graph.add_edge(source, target)

    return graph


def _metrics(graph: nx.DiGraph) -> dict[str, dict[str, float]]:
    """PageRank and betweenness for every node.

    PageRank answers "how structurally important is this module" better than a
    raw importer count does, because it weights an import from a widely-used
    module more than one from a leaf.

    Betweenness is the one with no cheap approximation, and it is the reason
    this sidecar exists: it finds the modules every path runs through, which are
    exactly the refactoring hazards. On a large graph it is sampled — exact
    betweenness is O(V·E) and a scan is not the place to spend thirty seconds.
    """
    node_count = graph.number_of_nodes()
    k = None if node_count <= 400 else min(400, node_count)
    betweenness = nx.betweenness_centrality(graph, k=k, seed=42, normalized=True)
    pagerank = _pagerank(graph)

    return {
        node: {
            "pagerank": round(float(pagerank.get(node, 0.0)), 8),
            "betweenness": round(float(betweenness.get(node, 0.0)), 8),
        }
        for node in graph.nodes
    }


def _pagerank(
    graph: nx.DiGraph,
    damping: float = 0.85,
    tolerance: float = 1e-10,
    max_iterations: int = 100,
) -> dict[str, float]:
    """Power iteration, written out rather than delegated to networkx.

    ``nx.pagerank`` requires scipy, and scipy plus numpy is a far higher install
    bar than networkx alone — on a machine without a compiler it is the
    difference between the sidecar working and not. Everything else here
    (betweenness, Louvain, cycle enumeration) runs on stock networkx, so paying
    that cost for twenty lines of arithmetic would be the one thing standing
    between most users and ``--deep``.

    Dangling nodes — modules that import nothing — have their mass redistributed
    uniformly rather than dropped, which is what keeps the vector summing to 1.
    A leaf util is most of a real codebase, and losing their share would deflate
    every score in the graph.
    """
    nodes = list(graph.nodes)
    count = len(nodes)
    if count == 0:
        return {}

    out_degree = {node: graph.out_degree(node) for node in nodes}
    incoming = {node: list(graph.predecessors(node)) for node in nodes}

    rank = {node: 1.0 / count for node in nodes}
    teleport = (1.0 - damping) / count

    for _ in range(max_iterations):
        dangling = sum(rank[node] for node in nodes if out_degree[node] == 0)
        shared = damping * dangling / count

        updated = {
            node: teleport
            + shared
            + damping
            * sum(rank[source] / out_degree[source] for source in incoming[node])
            for node in nodes
        }

        delta = sum(abs(updated[node] - rank[node]) for node in nodes)
        rank = updated
        if delta < tolerance * count:
            break

    return rank


def _clusters(graph: nx.DiGraph, request: DeepRequest) -> list[dict[str, Any]]:
    """Louvain community detection — the genuinely novel output.

    Run on the *undirected* projection on purpose. Communities are about mutual
    coupling, and direction is not part of that question: two modules that lean
    on each other belong together whichever way the import points.

    Seeded, because Louvain is randomised and a tool whose clusters reshuffle
    between two runs over the same code is telling you nothing you can act on.
    """
    undirected = graph.to_undirected()
    communities = nx.community.louvain_communities(
        undirected, seed=request.seed, resolution=1.0
    )

    clusters: list[dict[str, Any]] = []
    for members in communities:
        if len(members) < request.min_cluster_size:
            continue
        nodes = sorted(members)
        clusters.append({"nodes": nodes, "label": _label(nodes)})

    # Largest first, then by label, so cluster ordering is stable across runs.
    clusters.sort(key=lambda cluster: (-len(cluster["nodes"]), cluster["label"]))
    for position, cluster in enumerate(clusters):
        cluster["id"] = f"cluster:{position}"

    return clusters


def _label(nodes: list[str]) -> str:
    """Names a cluster after the directory most of it lives in.

    A cluster whose members share no common directory is the interesting case —
    it is a subsystem the folder tree does not know about — and labelling it
    with the two most common directories says exactly that.
    """
    counts: dict[str, int] = {}
    for node in nodes:
        folder = node.rsplit("/", 1)[0] if "/" in node else "(root)"
        counts[folder] = counts.get(folder, 0) + 1

    ranked = sorted(counts.items(), key=lambda entry: (-entry[1], entry[0]))
    if len(ranked) == 1:
        return ranked[0][0]

    dominant, dominant_count = ranked[0]
    if dominant_count >= len(nodes) * 0.75:
        return dominant
    return " + ".join(folder for folder, _ in ranked[:2])


#: Enumerating every elementary cycle is exponential in the worst case. Past
#: this many the list has stopped being a to-do and become a wall of text.
CYCLE_LIMIT = 500


def _cycles(graph: nx.DiGraph) -> tuple[list[list[str]], bool]:
    cycles: list[list[str]] = []
    capped = False

    for cycle in nx.simple_cycles(graph):
        if len(cycles) >= CYCLE_LIMIT:
            capped = True
            break
        cycles.append(_canonical(cycle))

    cycles.sort(key=lambda cycle: (len(cycle), cycle))
    return cycles, capped


def _canonical(cycle: Iterable[str]) -> list[str]:
    """Rotates a cycle to start at its smallest member.

    ``simple_cycles`` returns whichever node it happened to enter from, so the
    same loop comes back written three different ways across runs. Rotating
    rather than sorting keeps the traversal order — which is the only reason a
    cycle listing is readable at all — while making the identity stable.
    """
    members = list(cycle)
    if not members:
        return members
    start = members.index(min(members))
    return members[start:] + members[:start]


def _feedback_edges(cycles: list[list[str]], limit: int) -> list[dict[str, Any]]:
    """Which edges to cut to kill the most cycles.

    A greedy approximation of the minimum feedback arc set: repeatedly remove
    the edge that appears in the most remaining cycles. The exact problem is
    NP-hard, and the greedy answer is both good in practice and — more
    importantly here — explainable. "Cut these 3 edges and 14 cycles vanish" is
    advice someone can act on; an optimal answer they cannot verify is not.
    """
    remaining = [tuple(cycle) for cycle in cycles]
    suggestions: list[dict[str, Any]] = []

    while remaining and len(suggestions) < limit:
        counts: dict[tuple[str, str], int] = {}
        for cycle in remaining:
            for index, source in enumerate(cycle):
                target = cycle[(index + 1) % len(cycle)]
                counts[(source, target)] = counts.get((source, target), 0) + 1

        if not counts:
            break

        # Ties broken by the edge itself so the suggestion list is deterministic.
        (source, target), breaks = max(
            counts.items(), key=lambda entry: (entry[1], entry[0])
        )
        suggestions.append({"from": source, "to": target, "breaks": breaks})

        remaining = [
            cycle
            for cycle in remaining
            if not any(
                cycle[index] == source and cycle[(index + 1) % len(cycle)] == target
                for index in range(len(cycle))
            )
        ]

    return suggestions
