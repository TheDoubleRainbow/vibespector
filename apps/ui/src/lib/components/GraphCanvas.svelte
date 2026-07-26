<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { Snapshot } from "@vibespector/schema";
  import { scopeIds } from "../scope.js";
  import { deriveGraph } from "../graph/derive.js";
  import {
    IDENTITY,
    centerOn,
    contains,
    cull,
    fitRect,
    pan,
    visibleWorld,
    zoomAt,
    type Camera,
  } from "../graph/viewport.js";
  import { tweenCamera, type CameraTween } from "../motion/camera.js";
  import { captureFlip, worthFlipping, type FlipHandle } from "../motion/flip.js";
  import { revealByGroup } from "../motion/reveal.js";
  import { select, view } from "../state/view.svelte.js";
  import EmptyState from "./EmptyState.svelte";
  import GraphEdge from "./GraphEdge.svelte";
  import GraphNode from "./GraphNode.svelte";

  interface Props {
    snapshot: Snapshot;
  }

  const { snapshot }: Props = $props();

  const graph = $derived(
    deriveGraph(snapshot, {
      query: view.query,
      folders: view.folders,
      ids: scopeIds(snapshot, view.mode, view.cluster),
      selected: view.selected,
    }),
  );

  let frame: HTMLDivElement | undefined = $state();
  let size = $state({ width: 0, height: 0 });
  let camera = $state<Camera>({ ...IDENTITY });

  /**
   * Culling margin, in layout units.
   *
   * Generous enough that a fast drag reveals nodes that are already in the DOM
   * rather than nodes popping into existence at the edge of the viewport, and
   * small enough that it is still a fraction of a large graph.
   */
  const CULL_MARGIN = 400;

  const world = $derived(visibleWorld(camera, size, CULL_MARGIN));
  const nodes = $derived(cull(graph.nodes, world));
  const edges = $derived(cull(graph.edges, world));
  const hasSelection = $derived(
    view.selected !== null &&
      graph.nodes.some((entry) => entry.node.id === view.selected),
  );

  $effect(() => {
    const element = frame;
    if (element === undefined) return;

    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return;
      size = {
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      };
    });
    observer.observe(element);
    return () => observer.disconnect();
  });

  /**
   * Frames whatever is visible, and re-frames when that changes.
   *
   * Keyed on the extent of the visible nodes rather than on the layout's, which
   * is the difference between a filter that works and one that appears to do
   * nothing: narrowing a hundred modules to four leaves those four somewhere in
   * a canvas three thousand units wide, and a camera still framing the whole
   * layout shows an empty screen.
   *
   * A window resize re-runs this effect and correctly does nothing, because the
   * key has not changed — throwing away someone's pan because they dragged the
   * window edge is a small betrayal that happens a lot.
   */
  let framedFor = "";
  $effect(() => {
    const { x, y, width, height } = graph.extent;
    const key = `${x},${y},${width},${height}`;
    if (size.width === 0 || size.height === 0 || key === framedFor) return;

    const first = framedFor === "";
    framedFor = key;
    const target = fitRect(graph.extent, size);

    untrack(() => {
      tween?.cancel();
      // The opening view arrives, it does not fly in from an arbitrary default.
      if (first) {
        camera = target;
        return;
      }

      // When a Flip is about to run, the camera snaps and Flip owns the motion.
      // Two animations moving the same pixels — one translating the whole world,
      // one translating each node — do not compose into anything a reader can
      // follow; they compose into a shuffle. Flip is the better of the two here
      // because it is the one that can also show what left and what arrived.
      if (pendingFlip !== undefined) {
        camera = target;
        return;
      }

      // Every other re-frame is a move the reader asked for, so it is animated —
      // watching the camera travel is what tells you where the survivors were.
      tween = tweenCamera(camera, target, (next) => {
        camera = next;
      });
    });
  });

  /**
   * Morphs between filters instead of cutting between them.
   *
   * The whole point of M7's Flip pass. Narrowing a hundred modules to four is
   * otherwise a hard cut: the survivors appear somewhere new and you cannot tell
   * which of the hundred they were. Recording where every node was, letting the
   * filter apply, and animating from there means the survivors visibly travel —
   * so "which ones made it" is something you watched rather than worked out.
   *
   * Keyed on the *filtered* node set rather than the culled one. Culling changes
   * on every pan, and animating a pan node-by-node would be both wrong and
   * expensive.
   */
  let visibleKey = $derived(graph.nodes.map((entry) => entry.node.id));
  let flippedFor: string[] = [];
  let pendingFlip: FlipHandle | undefined;

  $effect.pre(() => {
    const next = visibleKey;
    const element = frame;
    if (element === undefined) return;

    // Nothing to morph *from* on the first render — that is the entrance, and
    // `revealByGroup` already owns it.
    if (flippedFor.length === 0 || !worthFlipping(flippedFor, next)) {
      flippedFor = next;
      return;
    }

    flippedFor = next;
    pendingFlip = captureFlip([...element.querySelectorAll("[data-node-id]")]);
  });

  $effect(() => {
    void visibleKey;
    const handle = pendingFlip;
    if (handle === undefined) return;
    pendingFlip = undefined;

    // After `tick`, not immediately. The camera snap above is itself a state
    // change, and Flip measures the DOM — playing before Svelte has written the
    // new transform would animate every node towards where it used to be going.
    void tick().then(() => handle.play());
  });

  /**
   * The entrance, run once when the canvas first has something to draw.
   *
   * Deliberately not re-run on filter changes. Re-staggering the whole graph
   * every time someone types a character turns a search box into a slot machine;
   * filtered nodes appearing instantly is the correct behaviour, and M7's Flip
   * transitions are what will make that legible.
   */
  let revealed = false;
  let entrance: ReturnType<typeof revealByGroup>;
  $effect(() => {
    if (revealed || frame === undefined || nodes.length === 0) return;
    revealed = true;

    const items = [...frame.querySelectorAll<SVGGElement>("[data-node-id]")].map(
      (element) => ({ element, group: element.dataset["folder"] ?? "" }),
    );
    entrance = revealByGroup(items);
  });

  // Its own effect, with nothing reactive in it, so it runs exactly once and its
  // teardown fires on destroy. Returning this cleanup from the effect above
  // instead would kill the entrance the first time the camera moved, because a
  // re-running effect cleans up after itself before the guard can bail out.
  $effect(() => () => {
    entrance?.kill();
    tween?.cancel();
  });

  /**
   * Pans to the selection, but only when it is not already on screen.
   *
   * Clicking a node you can see should not move the world under your hand — the
   * pan exists for selections that arrive from somewhere else, a click in the
   * tree or a shared URL, where the node might be anywhere.
   *
   * `untrack` around the camera read matters: this effect writes the camera every
   * frame of the tween, and reading it reactively would make it re-trigger itself
   * into a loop that never settles.
   */
  let tween: CameraTween | undefined;
  $effect(() => {
    const selected = view.selected;
    if (selected === null || size.width === 0) return;

    const target = graph.nodes.find((entry) => entry.node.id === selected);
    if (target === undefined) return;

    untrack(() => {
      // A small inset, so a node touching the very edge still counts as needing
      // the camera — being half under the zoom buttons is not "visible".
      if (contains(visibleWorld(camera, size, -40 / camera.scale), target)) return;

      tween?.cancel();
      tween = tweenCamera(
        camera,
        centerOn(camera, { x: target.cx, y: target.cy }, size),
        (next) => {
          camera = next;
        },
      );
    });
  });

  /**
   * Pointer handling, on the canvas rather than per node.
   *
   * One listener instead of a few thousand, and it is also what keeps the node
   * components free of click handlers — an `<g>` with an onclick needs a role and
   * a keyboard equivalent to be honest about being a button, and a thousand
   * focusable graph nodes is not a keyboard experience anybody wants. The tree
   * beside the graph is the keyboard path to the same selection.
   */
  let dragging = $state(false);
  let dragged = false;
  let last = { x: 0, y: 0 };

  const DRAG_SLOP = 4;

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
    dragging = true;
    dragged = false;
    last = { x: event.clientX, y: event.clientY };
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    if (Math.abs(dx) > DRAG_SLOP || Math.abs(dy) > DRAG_SLOP) dragged = true;

    last = { x: event.clientX, y: event.clientY };
    tween?.cancel();
    camera = pan(camera, dx, dy);
  }

  function onPointerUp(event: PointerEvent): void {
    if (!dragging) return;
    (event.currentTarget as SVGSVGElement).releasePointerCapture(event.pointerId);
    dragging = false;

    // A drag that happened to end over a node is not a click on it.
    if (dragged) return;
    const hit = (event.target as Element | null)?.closest("[data-node-id]");
    const id = hit instanceof SVGElement ? (hit.dataset["nodeId"] ?? null) : null;

    // Clicking empty canvas clears the selection; `select` toggles, so the
    // already-selected id has to be passed to mean "deselect".
    select(id ?? view.selected);
  }

  /**
   * Wheel zoom, anchored on the cursor.
   *
   * `passive: false` is why this is wired through an effect rather than an
   * `onwheel` attribute — Svelte registers those as passive, and a passive
   * listener cannot call `preventDefault`, so every zoom would also scroll the
   * page behind the canvas.
   */
  let svg: SVGSVGElement | undefined = $state();
  $effect(() => {
    const element = svg;
    if (element === undefined) return;

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      tween?.cancel();
      camera = zoomAt(camera, at, Math.exp(-event.deltaY * 0.0015));
    };

    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  });

  function zoomFromCenter(factor: number): void {
    tween?.cancel();
    camera = zoomAt(camera, { x: size.width / 2, y: size.height / 2 }, factor);
  }

  function refit(): void {
    tween?.cancel();
    tween = tweenCamera(camera, fitRect(graph.extent, size), (next) => {
      camera = next;
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    switch (event.key) {
      case "+":
      case "=":
        zoomFromCenter(1.25);
        break;
      case "-":
        zoomFromCenter(0.8);
        break;
      case "0":
        refit();
        break;
      case "Escape":
        if (view.selected !== null) select(view.selected);
        break;
      default:
        return;
    }
    event.preventDefault();
  }
</script>

<!--
  `role="application"` on the frame rather than `img` on the svg: this is a
  surface with its own key bindings, and that role is what stops a screen reader
  intercepting `+`, `-` and `0` before the canvas sees them. The graph itself is
  marked presentational because the tree beside it is the same information in a
  form a screen reader can actually walk.

  Svelte's a11y pass classifies `application` as non-interactive and objects to
  both the tabindex and the key handler. Suppressed rather than worked around:
  making the frame a `<button>` to satisfy the rule would be a lie about what it
  is, and dropping the tabindex would leave the graph's keyboard bindings
  unreachable, which is the outcome the rule exists to prevent.
-->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={frame}
  role="application"
  aria-label="Module graph. Drag to pan, scroll to zoom, plus and minus to zoom, 0 to fit."
  tabindex="0"
  onkeydown={onKeyDown}
  class="relative h-full w-full overflow-hidden bg-base-100 outline-none"
>
  {#if graph.nodes.length === 0}
    <EmptyState
      title={snapshot.layout === undefined
        ? "This snapshot has no layout"
        : "Nothing matches those filters"}
      body={snapshot.layout === undefined
        ? "Re-run `vibespector scan` — layout is computed by the analyzer and shipped inside the snapshot, so an older document has no coordinates to draw."
        : "Clear the search box or a folder chip to widen the view."}
    />
  {:else}
    <svg
      bind:this={svg}
      role="presentation"
      class="h-full w-full touch-none select-none"
      class:cursor-grabbing={dragging}
      class:cursor-grab={!dragging}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
    >
      <defs>
        <!-- `context-stroke` makes one marker take the colour of whichever path
             uses it, so imports and importers keep their two colours without a
             marker per edge. -->
        <marker
          id="vs-arrow"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 8 4 L 0 8 z" fill="context-stroke" />
        </marker>
      </defs>

      <g transform="translate({camera.x} {camera.y}) scale({camera.scale})">
        <!-- Edges first so no line is ever drawn over a filename. -->
        <g>
          {#each edges as item (item.edge.id)}
            <GraphEdge {item} {hasSelection} />
          {/each}
        </g>
        <g>
          {#each nodes as item (item.node.id)}
            <GraphNode {item} {hasSelection} />
          {/each}
        </g>
      </g>
    </svg>

    <div
      class="pointer-events-none absolute bottom-2 left-3 flex items-center gap-3
             font-mono text-xs text-base-content/40"
    >
      <span>{graph.nodes.length} drawn · {Math.round(camera.scale * 100)}%</span>
      {#if graph.undrawn > 0}
        <span class="text-warning/70">
          {graph.undrawn} over the layout budget — raise --max-nodes to draw them
        </span>
      {/if}
    </div>

    <div class="absolute top-2 right-3 flex gap-1">
      <button type="button" class="btn btn-xs btn-ghost" onclick={() => zoomFromCenter(1.25)}>
        +
      </button>
      <button type="button" class="btn btn-xs btn-ghost" onclick={() => zoomFromCenter(0.8)}>
        −
      </button>
      <button type="button" class="btn btn-xs btn-ghost" onclick={refit}>fit</button>
    </div>
  {/if}
</div>
