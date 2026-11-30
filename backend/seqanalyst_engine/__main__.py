"""Module entry point for `python -m seqanalyst_engine`."""

from __future__ import annotations

import sys

from seqanalyst_engine.server import main

if __name__ == "__main__":
    sys.exit(main())
