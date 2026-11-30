from __future__ import annotations

import gzip
import re

from conftest import REPO_ROOT


def test_third_party_notices_and_citations_complete() -> None:
    """
    Verify `THIRD_PARTY_NOTICES.txt` and `backend/assets/knowledge/CITATIONS.txt`
    exist with proper permissive attributions for Phase 2 (`decoupler`, `CollecTRI`,
    `PROGENy`, `CellMarker`/`PanglaoDB`/`HGNC`, `PyDESeq2`, `GSEApy`).
    """
    notices_path = REPO_ROOT / "THIRD_PARTY_NOTICES.txt"
    citations_path = REPO_ROOT / "backend" / "assets" / "knowledge" / "CITATIONS.txt"

    assert notices_path.is_file(), "THIRD_PARTY_NOTICES.txt missing"
    assert citations_path.is_file(), "backend/assets/knowledge/CITATIONS.txt missing"

    notices = notices_path.read_text(encoding="utf-8")
    notices_lower = notices.lower()
    for required in ("pydeseq2", "gseapy", "decoupler", "collectri", "progeny"):
        assert required in notices_lower, f"Missing {required!r} attribution in THIRD_PARTY_NOTICES.txt"

    citations = citations_path.read_text(encoding="utf-8")
    citations_lower = citations.lower()
    for required in ("hgnc", "decoupler", "collectri", "progeny"):
        assert required in citations_lower, f"Missing {required!r} in CITATIONS.txt"
    assert "cc by-nc" not in citations_lower, "Non-commercial CC BY-NC attribution forbidden in CITATIONS.txt"


def test_no_noncommercial_or_copyleft_code_in_pyproject_and_backend() -> None:
    """
    Verify NO `idepGolem`, `viper` (upstream CC BY-NC), or GPL/AGPL packages are
    declared in `backend/pyproject.toml` or bundled in `backend/seqanalyst_engine/`
    and `backend/assets/knowledge/`.
    """
    pyproject_text = (REPO_ROOT / "backend" / "pyproject.toml").read_text(encoding="utf-8").lower()
    for forbidden in ("viper", "pyviper", "idepgolem", "gpl", "agpl", "cc-by-nc", "cc by-nc"):
        assert forbidden not in pyproject_text, f"Forbidden reference {forbidden!r} in backend/pyproject.toml"

    engine_dir = REPO_ROOT / "backend" / "seqanalyst_engine"
    for py_file in engine_dir.rglob("*.py"):
        content = py_file.read_text(encoding="utf-8", errors="replace")
        # Ensure no `viper` package import or `idepGolem` / GPL / CC BY-NC code bundled
        assert not re.search(r"^\s*(?:import|from)\s+(?:py)?viper\b", content, re.MULTILINE), (
            f"Forbidden viper import in {py_file}"
        )
        assert not re.search(r"\bidepGolem\b", content), (
            f"Forbidden idepGolem reference in {py_file}"
        )
        assert not re.search(r"GNU General Public License|GNU Affero|CC BY-NC", content, re.IGNORECASE), (
            f"Forbidden license header in {py_file}"
        )

    knowledge_dir = REPO_ROOT / "backend" / "assets" / "knowledge"
    for asset_file in knowledge_dir.iterdir():
        if asset_file.suffix == ".gz":
            with gzip.open(asset_file, "rt", encoding="utf-8", errors="replace") as fh:
                sample = fh.read(4096)
        elif asset_file.is_file():
            sample = asset_file.read_text(encoding="utf-8", errors="replace")
        else:
            continue
        assert "cc by-nc" not in sample.lower(), f"CC BY-NC reference in {asset_file}"
        assert "agpl" not in sample.lower(), f"AGPL reference in {asset_file}"
        assert not re.search(r"\bidepGolem\b", sample), f"idepGolem reference in {asset_file}"


def test_phase2_offline_knowledge_assets_present_and_nonempty() -> None:
    """
    Verify all required Phase 2 offline knowledge files exist and are non-empty
    so runtime requires zero network access.
    """
    kn = REPO_ROOT / "backend" / "assets" / "knowledge"
    for name in (
        "tf_regulons_human.tsv.gz",
        "tf_regulons_mouse.tsv.gz",
        "pathway_footprints_human.tsv.gz",
        "pathway_footprints_mouse.tsv.gz",
        "cell_type_markers.tsv.gz",
    ):
        p = kn / name
        assert p.is_file(), f"Missing Phase 2 knowledge asset: {p}"
        assert p.stat().st_size > 200, f"Knowledge asset too small: {p}"

    hk_candidates = [kn / "housekeeping_genes.json", kn / "housekeeping_genes.tsv"]
    assert any(p.is_file() and p.stat().st_size > 100 for p in hk_candidates), (
        "Missing housekeeping_genes.json or housekeeping_genes.tsv in backend/assets/knowledge/"
    )
