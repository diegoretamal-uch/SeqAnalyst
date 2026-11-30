#!/usr/bin/env python3
"""PyInstaller & standalone launcher entry point for SeqAnalyst analytics sidecar.

Resides in scripts/ so packaging remains cleanly separated from backend/seqanalyst_engine/.
Handles multiprocessing freeze_support, bundled asset path resolution via sys._MEIPASS,
writable temporary MPLCONFIGDIR, and CLI/environment normalization before booting
`seqanalyst_engine.server`.
"""

from __future__ import annotations

import argparse
import multiprocessing
import os
import runpy
import sys
import tempfile
from pathlib import Path


def _resolve_default_assets_dir() -> Path:
    if getattr(sys, "frozen", False):
        candidates: list[Path] = []
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            candidates.append(Path(meipass) / "backend" / "assets")
            candidates.append(Path(meipass) / "assets")
        exe_dir = Path(sys.executable).resolve().parent
        candidates.extend(
            [
                exe_dir / "_internal" / "backend" / "assets",
                exe_dir / "backend" / "assets",
                exe_dir / "assets",
            ]
        )
        for candidate in candidates:
            if candidate.exists():
                return candidate
        return candidates[0]

    repo_root = Path(__file__).resolve().parent.parent
    return repo_root / "backend" / "assets"


def _configure_mpl_and_dev_path() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    backend_dir = repo_root / "backend"
    if not getattr(sys, "frozen", False) and str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))

    if not os.environ.get("MPLCONFIGDIR"):
        mpl_dir = Path(tempfile.gettempdir()) / "seqanalyst_mpl_cache"
        mpl_dir.mkdir(parents=True, exist_ok=True)
        os.environ["MPLCONFIGDIR"] = str(mpl_dir)


def _locate_subcommand(argv: list[str]) -> tuple[int, str, str | None] | None:
    """Locate a leading `batch`/`cli`/`serve` subcommand, skipping leading runtime options."""
    explicit_assets_dir: str | None = None
    idx = 0
    value_options = {"--assets-dir", "--host", "--port", "--token", "--log-level"}
    value_prefixes = tuple(f"{opt}=" for opt in value_options)
    while idx < len(argv):
        arg = argv[idx]
        if arg == "--assets-dir" and idx + 1 < len(argv):
            explicit_assets_dir = argv[idx + 1]
            idx += 2
            continue
        if arg.startswith("--assets-dir="):
            explicit_assets_dir = arg.split("=", 1)[1]
            idx += 1
            continue
        if arg in value_options and idx + 1 < len(argv):
            idx += 2
            continue
        if arg.startswith(value_prefixes):
            idx += 1
            continue
        if arg.startswith("-"):
            return None
        if arg in {"batch", "cli", "serve"}:
            return idx, arg, explicit_assets_dir
        return None
    return None


def _configure_runtime(add_help: bool = True) -> tuple[str, int, str]:
    _configure_mpl_and_dev_path()

    parser = argparse.ArgumentParser(
        description="SeqAnalyst Analytics Sidecar (supports 'serve' and 'batch' subcommands)",
        add_help=add_help,
    )
    parser.add_argument("--host", default=os.environ.get("SEQANALYST_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("SEQANALYST_PORT", "8765")))
    parser.add_argument(
        "--token",
        default=os.environ.get("SEQANALYST_TOKEN") or os.environ.get("SEQANALYST_AUTH_TOKEN", ""),
    )
    parser.add_argument(
        "--assets-dir",
        default=os.environ.get("SEQANALYST_ASSETS_DIR", ""),
    )
    args, _unknown = parser.parse_known_args()

    assets_dir = Path(args.assets_dir) if args.assets_dir else _resolve_default_assets_dir()

    os.environ["SEQANALYST_HOST"] = str(args.host)
    os.environ["SEQANALYST_PORT"] = str(args.port)
    if args.token:
        os.environ["SEQANALYST_TOKEN"] = str(args.token)
        os.environ["SEQANALYST_AUTH_TOKEN"] = str(args.token)
    os.environ["SEQANALYST_ASSETS_DIR"] = str(assets_dir)

    return str(args.host), int(args.port), str(args.token)


def _maybe_dispatch_cli_subcommand() -> bool:
    """Dispatch `seqanalyst-engine batch ...` to `seqanalyst_engine.cli`."""
    argv = sys.argv[1:]
    if not argv:
        return False

    located = _locate_subcommand(argv)
    if located is None:
        return False
    idx, subcommand, explicit_assets_dir = located
    if subcommand not in {"batch", "cli"}:
        return False

    cli_argv = argv[idx:]

    _configure_mpl_and_dev_path()
    if explicit_assets_dir:
        os.environ["SEQANALYST_ASSETS_DIR"] = str(Path(explicit_assets_dir).expanduser())
    elif not os.environ.get("SEQANALYST_ASSETS_DIR"):
        os.environ["SEQANALYST_ASSETS_DIR"] = str(_resolve_default_assets_dir())

    from seqanalyst_engine import cli

    exit_code = cli.main(cli_argv)
    raise SystemExit(exit_code if isinstance(exit_code, int) else 0)


def _maybe_dispatch_interpreter_subcommand() -> bool:
    """Handle Python -m / -c subprocess invocations (e.g. joblib/loky workers) when frozen."""
    argv = sys.argv[1:]
    if not argv:
        return False

    idx = 0
    while idx < len(argv):
        arg = argv[idx]
        if arg in {"-B", "-S", "-I", "-E", "-O", "-OO", "-s", "-u", "-q", "-v"} or (
            arg.startswith("-")
            and len(arg) > 1
            and arg[1:] != "m"
            and arg[1:] != "c"
            and not arg.startswith("--")
            and all(ch in "BSIEOsuqv" for ch in arg[1:])
        ):
            idx += 1
            continue
        break

    if idx >= len(argv):
        return False

    flag = argv[idx]
    if flag == "-m" and idx + 1 < len(argv):
        module_name = argv[idx + 1]
        sys.argv = [module_name, *argv[idx + 2 :]]
        runpy.run_module(module_name, run_name="__main__", alter_sys=True)
        return True

    if flag.startswith("-m") and len(flag) > 2:
        module_name = flag[2:]
        sys.argv = [module_name, *argv[idx + 1 :]]
        runpy.run_module(module_name, run_name="__main__", alter_sys=True)
        return True

    if (flag == "-c" and idx + 1 < len(argv)) or (flag.startswith("-c") and len(flag) > 2):
        code_str = argv[idx + 1] if flag == "-c" else flag[2:]
        extra_args = argv[idx + 2 :] if flag == "-c" else argv[idx + 1 :]
        sys.argv = ["-c", *extra_args]
        # Required to emulate `python -c` for joblib/loky resource_tracker subprocesses in frozen builds
        exec(compile(code_str, "<string>", "exec"), {"__name__": "__main__"})  # noqa: S102
        return True

    return False


def main() -> None:
    multiprocessing.freeze_support()
    if _maybe_dispatch_interpreter_subcommand():
        return
    if _maybe_dispatch_cli_subcommand():
        return
    argv = sys.argv[1:]
    located = _locate_subcommand(argv)
    is_serve = located is not None and located[1] == "serve"
    if is_serve:
        assert located is not None
        idx = located[0]
        sys.argv = [sys.argv[0], *argv[:idx], *argv[idx + 1 :]]
    host, port, _token = _configure_runtime(add_help=not is_serve)

    from seqanalyst_engine import server

    if hasattr(server, "main") and callable(server.main):
        server.main()
        return

    import uvicorn

    app = server.app
    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
