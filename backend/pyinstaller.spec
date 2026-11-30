# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller --onedir freeze specification for SeqAnalyst offline analytics engine.

Produces: resources/backend/seqanalyst-engine/seqanalyst-engine(.exe)
Never uses --onefile (avoids slow startup unpacking and Windows Defender false positives).
"""

from __future__ import annotations

import sys
from pathlib import Path
from PyInstaller.utils.hooks import (
    collect_data_files,
    collect_dynamic_libs,
    collect_submodules,
)

SPEC_DIR = Path(SPECPATH).resolve()
REPO_ROOT = SPEC_DIR.parent
BACKEND_DIR = SPEC_DIR
ENTRY_SCRIPT = REPO_ROOT / "scripts" / "sidecar_entry.py"
ASSETS_DIR = BACKEND_DIR / "assets"
ICON_ICO = REPO_ROOT / "assets" / "icons" / "icon.ico"
ICON_ICNS = REPO_ROOT / "assets" / "icons" / "icon.icns"

SUBMODULE_PACKAGES = [
    "seqanalyst_engine",
    "pydeseq2",
    "gseapy",
    "decoupler",
    "numba",
    "llvmlite",
    "adjustText",
    "marsilea",
    "legendkit",
    "seaborn",
    "tqdm",
    "docrep",
    "narwhals",
    "msgspec",
    "scipy",
    "statsmodels",
    "sklearn",
    "fastapi",
    "uvicorn",
    "pydantic",
    "pydantic_core",
    "starlette",
    "anyio",
    "openpyxl",
    "et_xmlfile",
    "pandas",
    "numpy",
    "anndata",
    "formulaic",
    "formulaic_contrasts",
    "matplotlib",
    "multipart",
    "h11",
    "httpx",
    "joblib",
]

DATA_PACKAGES = [
    "pydeseq2",
    "gseapy",
    "decoupler",
    "numba",
    "marsilea",
    "legendkit",
    "seaborn",
    "tqdm",
    "scipy",
    "statsmodels",
    "sklearn",
    "fastapi",
    "uvicorn",
    "pydantic",
    "openpyxl",
    "pandas",
    "numpy",
    "anndata",
    "formulaic",
    "formulaic_contrasts",
    "matplotlib",
    "seqanalyst_engine",
]

BINARY_PACKAGES = [
    "gseapy",
    "llvmlite",
    "pyarrow",
    "scipy",
    "sklearn",
    "statsmodels",
    "numpy",
    "pandas",
    "pydantic_core",
    "pydeseq2",
]

hiddenimports: list[str] = [
    "seqanalyst_engine.cli",
    "seqanalyst_engine.health_qc",
    "seqanalyst_engine.mechanisms",
    "seqanalyst_engine.validation",
    "decoupler.mt",
    "decoupler.mt._ulm",
    "decoupler.mt._ora",
    "decoupler.mt._zscore",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "scipy.special._cdflib",
    "scipy.linalg.cython_blas",
    "scipy.linalg.cython_lapack",
    "sklearn.utils._cython_blas",
    "sklearn.neighbors._typedefs",
    "sklearn.neighbors._quad_tree",
    "sklearn.tree._utils",
    "joblib.externals.loky.backend.popen_loky_posix",
    "joblib.externals.loky.backend.popen_loky_win32",
    "joblib.externals.loky.backend.resource_tracker",
    "multiprocessing",
    "multiprocessing.spawn",
]

datas: list[tuple[str, str]] = []
binaries: list[tuple[str, str]] = []

for pkg in SUBMODULE_PACKAGES:
    try:
        hiddenimports.extend(collect_submodules(pkg))
    except Exception:
        pass

try:
    hiddenimports.extend(
        collect_submodules("pyarrow", filter=lambda name: "tests" not in name.split("."))
    )
except Exception:
    pass

for pkg in DATA_PACKAGES:
    try:
        datas.extend(collect_data_files(pkg))
    except Exception:
        pass

for pkg in BINARY_PACKAGES:
    try:
        binaries.extend(collect_dynamic_libs(pkg))
    except Exception:
        pass

# Deduplicate hiddenimports preserving order
hiddenimports = list(dict.fromkeys(hiddenimports))

# Bundle backend/assets/ (genesets/, knowledge/, demo/) into backend/assets inside _internal
if ASSETS_DIR.exists():
    for item in ASSETS_DIR.rglob("*"):
        if item.is_file():
            rel_parent = item.relative_to(BACKEND_DIR).parent
            datas.append((str(item), str(rel_parent)))

icon_path: str | None = None
if sys.platform.startswith("win") and ICON_ICO.exists():
    icon_path = str(ICON_ICO)
elif sys.platform == "darwin" and ICON_ICNS.exists():
    icon_path = str(ICON_ICNS)

block_cipher = None

a = Analysis(
    [str(ENTRY_SCRIPT)],
    pathex=[str(BACKEND_DIR), str(REPO_ROOT / "scripts")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "PyQt5", "PyQt6", "PySide2", "PySide6", "IPython", "jupyter"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="seqanalyst-engine",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=icon_path,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="seqanalyst-engine",
)
