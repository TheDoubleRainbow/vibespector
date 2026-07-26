"""stdin → stdout JSON entry point.

Invoked as ``python3 -m vibespector_deep`` by ``@vibespector/py-bridge``.

Every failure mode ends the same way: a JSON document on stdout with an ``error``
field, and exit code 0. That is deliberate. The bridge has to distinguish
"networkx is not installed" from "the analysis crashed" from "python is not on
this machine", and a non-zero exit with a traceback on stderr collapses all
three into one unhelpful outcome. The sidecar is optional by design — it must
never be able to take the scan down with it.
"""

from __future__ import annotations

import json
import sys
from typing import Any


def _fail(message: str, kind: str) -> int:
    json.dump({"error": message, "errorKind": kind}, sys.stdout)
    sys.stdout.write("\n")
    return 0


def main(argv: list[str]) -> int:
    if "--probe" in argv:
        # `vibespector doctor` asks only whether this would work at all, and
        # answering that must not require sending a graph.
        try:
            import networkx

            from . import __version__

            json.dump(
                {
                    "ok": True,
                    "version": __version__,
                    "python": sys.version.split()[0],
                    "networkx": networkx.__version__,
                },
                sys.stdout,
            )
            sys.stdout.write("\n")
            return 0
        except ImportError as error:
            return _fail(str(error), "missing-dependency")

    try:
        import networkx  # noqa: F401
    except ImportError:
        return _fail(
            "networkx is not installed. Run `python3 -m pip install networkx`.",
            "missing-dependency",
        )

    from .analysis import DeepRequest, analyze

    try:
        payload: Any = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError as error:
        return _fail(f"stdin was not valid JSON: {error}", "bad-request")

    if not isinstance(payload, dict):
        return _fail("Expected a JSON object on stdin.", "bad-request")

    try:
        result = analyze(DeepRequest.from_json(payload))
    except Exception as error:  # noqa: BLE001 — the boundary is the point
        return _fail(f"{type(error).__name__}: {error}", "analysis-failed")

    json.dump(result.to_json(), sys.stdout)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
