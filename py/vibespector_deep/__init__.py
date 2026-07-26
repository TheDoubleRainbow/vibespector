"""Deep graph analysis for vibespector.

Answers the questions networkx is genuinely better at than a hand-written JS
pass would be: which subsystems the code actually has (as opposed to the ones
the folder tree claims), which modules are chokepoints, and which handful of
edges are holding all the cycles together.

The contract with the JS side is one JSON document in on stdin, one JSON
document out on stdout, and nothing else. No HTTP, no long-lived process, no
shared state — a one-shot subprocess is trivially cancellable, cannot leak, and
fails in exactly one way the caller already has to handle.
"""

from typing import Any

__all__ = ["DeepRequest", "DeepResult", "analyze", "__version__"]

__version__ = "0.1.0"


def __getattr__(name: str) -> Any:
    """Defers the networkx import until something actually needs it.

    Importing ``.analysis`` here would make ``python3 -m vibespector_deep`` die
    with a traceback on a machine without networkx — before ``__main__`` ever
    runs, and therefore before the code that exists specifically to report that
    situation as JSON. The whole sidecar is optional, so "not installed" has to
    be an answer it can give rather than a way for it to crash.
    """
    if name in {"DeepRequest", "DeepResult", "analyze"}:
        from . import analysis

        return getattr(analysis, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
