from __future__ import annotations

import os
import signal
import subprocess
import time
from pathlib import Path
from typing import Iterator

import pytest

from seqanalyst_engine.state import REGISTRY

REPO_ROOT = Path(__file__).resolve().parents[2]
DEMO_DIR = REPO_ROOT / "backend" / "assets" / "demo"
FROZEN_SIDECAR = REPO_ROOT / "resources" / "backend" / "seqanalyst-engine" / "seqanalyst-engine"
PACKAGED_APP = REPO_ROOT / "release" / "linux-unpacked" / "seqanalyst"


@pytest.fixture(autouse=True)
def _clear_registry() -> Iterator[None]:
    """Ensure every test runs against a clean in-memory SessionRegistry."""
    REGISTRY.datasets.clear()
    REGISTRY.exploratory.clear()
    REGISTRY.deseq_analyses.clear()
    REGISTRY.gsea_results.clear()
    yield
    REGISTRY.datasets.clear()
    REGISTRY.exploratory.clear()
    REGISTRY.deseq_analyses.clear()
    REGISTRY.gsea_results.clear()


def spawn_frozen_sidecar(token: str) -> tuple[subprocess.Popen[str], str]:
    """
    Spawn the frozen PyInstaller `--onedir` sidecar in its own session with
    minimal PATH=/usr/bin:/bin (no external Python/R/Docker).
    """
    assert FROZEN_SIDECAR.is_file(), f"Frozen sidecar missing at {FROZEN_SIDECAR}"
    env = {
        "HOME": os.environ.get("HOME", "/tmp"),
        "PATH": "/usr/bin:/bin",
        "LC_ALL": "C.UTF-8",
        "LANG": "C.UTF-8",
    }
    proc = subprocess.Popen(
        [
            str(FROZEN_SIDECAR),
            "--host",
            "127.0.0.1",
            "--port",
            "0",
            "--token",
            token,
            "--log-level",
            "warning",
        ],
        cwd="/tmp",
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    base_url = ""
    deadline = time.monotonic() + 30.0
    assert proc.stdout is not None
    while time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            if proc.poll() is not None:
                stderr_out = proc.stderr.read() if proc.stderr else ""
                raise RuntimeError(
                    f"Frozen sidecar exited early (code={proc.returncode}): {stderr_out}"
                )
            time.sleep(0.05)
            continue
        if "SEQANALYST_ENGINE_READY" in line:
            for part in line.strip().split():
                if part.startswith("url="):
                    base_url = part.split("=", 1)[1]
            if base_url:
                return proc, base_url
    terminate_process_group(proc)
    raise TimeoutError("Timed out waiting for SEQANALYST_ENGINE_READY from frozen sidecar")


def terminate_process_group(proc: subprocess.Popen[str]) -> None:
    """Terminate the sidecar and all LokyProcess children via process group."""
    if proc.poll() is not None:
        return
    try:
        pgid = os.getpgid(proc.pid)
        os.killpg(pgid, signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        proc.wait(timeout=8.0)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=3.0)
