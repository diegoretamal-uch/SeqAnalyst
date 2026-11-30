"""
Resource & offline asset resolution for SeqAnalyst.

Handles both development mode (`backend/assets/`) and frozen PyInstaller
`--onedir` bundles (`sys._MEIPASS`, executable directory, or `--assets-dir` /
`SEQANALYST_ASSETS_DIR`).
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import sys
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import pandas as pd

from seqanalyst_engine.schemas import GseaCollection, Species

_EXPLICIT_ASSETS_DIR: Path | None = None


def set_assets_dir(path: str | Path | None) -> None:
    """Explicitly configure the root assets directory (e.g., from CLI --assets-dir)."""
    global _EXPLICIT_ASSETS_DIR
    if path is None:
        _EXPLICIT_ASSETS_DIR = None
    else:
        _EXPLICIT_ASSETS_DIR = Path(path).expanduser().resolve()


def get_assets_dir() -> Path:
    """Resolve the `backend/assets/` directory in dev or frozen PyInstaller mode."""
    candidates: list[Path] = []

    if _EXPLICIT_ASSETS_DIR is not None:
        candidates.append(_EXPLICIT_ASSETS_DIR)
        candidates.append(_EXPLICIT_ASSETS_DIR / "assets")

    env_dir = os.environ.get("SEQANALYST_ASSETS_DIR")
    if env_dir:
        p = Path(env_dir).expanduser().resolve()
        candidates.append(p)
        candidates.append(p / "assets")

    # Frozen PyInstaller --onedir / --onefile paths
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        mp = Path(meipass)
        candidates.extend([mp / "assets", mp / "backend" / "assets", mp])

    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.extend(
            [
                exe_dir / "assets",
                exe_dir / "_internal" / "assets",
                exe_dir / "backend" / "assets",
                exe_dir / "_internal" / "backend" / "assets",
            ]
        )

    # Development repo layout: backend/seqanalyst_engine/resources.py -> backend/assets
    dev_assets = Path(__file__).resolve().parent.parent / "assets"
    candidates.append(dev_assets)

    for cand in candidates:
        if (cand / "genesets").is_dir() or (cand / "knowledge").is_dir():
            return cand

    return dev_assets


def get_genesets_dir() -> Path:
    return get_assets_dir() / "genesets"


def get_knowledge_dir() -> Path:
    return get_assets_dir() / "knowledge"


def get_demo_dir() -> Path:
    return get_assets_dir() / "demo"


def assets_health_ok() -> bool:
    """Return True if core bundled genesets, knowledge tables, and demo files exist."""
    gs = get_genesets_dir()
    kn = get_knowledge_dir()
    dm = get_demo_dir()
    return (
        (gs / "h.all.v2026.1.Hs.symbols.gmt.gz").is_file()
        and (kn / "human_grch38.tsv.gz").is_file()
        and (kn / "mouse_grcm39.tsv.gz").is_file()
        and (kn / "tf_regulons_human.tsv.gz").is_file()
        and (kn / "pathway_footprints_human.tsv.gz").is_file()
        and (kn / "cell_type_markers.tsv.gz").is_file()
        and (kn / "housekeeping_genes.json").is_file()
        and (dm / "demo_counts.csv").is_file()
        and (dm / "demo_metadata.csv").is_file()
    )


@dataclass(frozen=True)
class CollectionSpec:
    id: str
    name: str
    species: Species
    filename: str
    source: str = "MSigDB v2026.1 (CC BY 4.0)"


COLLECTION_SPECS: tuple[CollectionSpec, ...] = (
    CollectionSpec(
        id="human_hallmark",
        name="Hallmark (Human)",
        species="human",
        filename="h.all.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="human_go_bp",
        name="GO Biological Process (Human)",
        species="human",
        filename="c5.go.bp.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="human_go_cc",
        name="GO Cellular Component (Human)",
        species="human",
        filename="c5.go.cc.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="human_go_mf",
        name="GO Molecular Function (Human)",
        species="human",
        filename="c5.go.mf.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="human_reactome",
        name="Reactome Pathways (Human)",
        species="human",
        filename="c2.cp.reactome.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="human_kegg_medicus",
        name="KEGG MEDICUS (Human)",
        species="human",
        filename="c2.cp.kegg_medicus.v2026.1.Hs.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="mouse_hallmark",
        name="Hallmark (Mouse)",
        species="mouse",
        filename="mh.all.v2026.1.Mm.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="mouse_go_bp",
        name="GO Biological Process (Mouse)",
        species="mouse",
        filename="m5.go.bp.v2026.1.Mm.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="mouse_go_cc",
        name="GO Cellular Component (Mouse)",
        species="mouse",
        filename="m5.go.cc.v2026.1.Mm.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="mouse_go_mf",
        name="GO Molecular Function (Mouse)",
        species="mouse",
        filename="m5.go.mf.v2026.1.Mm.symbols.gmt.gz",
    ),
    CollectionSpec(
        id="mouse_reactome",
        name="Reactome Pathways (Mouse)",
        species="mouse",
        filename="m2.cp.reactome.v2026.1.Mm.symbols.gmt.gz",
    ),
)

COLLECTION_BY_ID: dict[str, CollectionSpec] = {c.id: c for c in COLLECTION_SPECS}


def parse_gmt_file(path: Path) -> dict[str, list[str]]:
    """Parse a `.gmt` or `.gmt.gz` file into `{pathway_name: [gene_symbols]}`."""
    opener = gzip.open if path.suffix == ".gz" or path.name.endswith(".gmt.gz") else open
    gene_sets: dict[str, list[str]] = {}
    with opener(path, "rt", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.rstrip("\r\n")
            if not line or line.startswith("#"):
                continue
            parts = line.split("\t")
            if len(parts) < 3:
                continue
            term = parts[0].strip()
            genes = [g.strip() for g in parts[2:] if g.strip()]
            if term and genes:
                gene_sets[term] = genes
    return gene_sets


@lru_cache(maxsize=16)
def load_collection_gmt(collection_id: str) -> dict[str, list[str]]:
    spec = COLLECTION_BY_ID.get(collection_id)
    if spec is None:
        raise ValueError(f"Unknown MSigDB collection_id: {collection_id!r}")
    path = get_genesets_dir() / spec.filename
    if not path.is_file():
        raise FileNotFoundError(f"Bundled gene set file missing: {path}")
    return parse_gmt_file(path)


@lru_cache(maxsize=1)
def list_gsea_collections() -> list[GseaCollection]:
    gs_dir = get_genesets_dir()
    out: list[GseaCollection] = []
    for spec in COLLECTION_SPECS:
        p = gs_dir / spec.filename
        if p.is_file():
            # Fast line count without allocating full gene lists repeatedly
            n_sets = 0
            with gzip.open(p, "rt", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if line.strip() and not line.startswith("#"):
                        n_sets += 1
            out.append(
                GseaCollection(
                    id=spec.id,
                    name=spec.name,
                    species=spec.species,
                    source=spec.source,
                    n_sets=n_sets,
                )
            )
    return out


@dataclass(frozen=True)
class GeneAnnotation:
    ensembl_id: str
    symbol: str
    entrez_id: str
    biotype: str
    description: str
    functional_classes: tuple[str, ...]


@dataclass
class KnowledgeIndex:
    by_ensembl: dict[str, GeneAnnotation]
    by_symbol: dict[str, GeneAnnotation]
    by_symbol_upper: dict[str, GeneAnnotation]


@lru_cache(maxsize=4)
def load_knowledge(species: Species) -> KnowledgeIndex:
    kn_dir = get_knowledge_dir()
    if species == "mouse":
        path = kn_dir / "mouse_grcm39.tsv.gz"
    elif species == "human":
        path = kn_dir / "human_grch38.tsv.gz"
    else:
        return KnowledgeIndex(by_ensembl={}, by_symbol={}, by_symbol_upper={})

    if not path.is_file():
        return KnowledgeIndex(by_ensembl={}, by_symbol={}, by_symbol_upper={})

    by_ens: dict[str, GeneAnnotation] = {}
    by_sym: dict[str, GeneAnnotation] = {}
    by_sym_upper: dict[str, GeneAnnotation] = {}

    with gzip.open(path, "rt", encoding="utf-8", errors="replace") as fh:
        header = fh.readline()
        if not header:
            return KnowledgeIndex(by_ensembl={}, by_symbol={}, by_symbol_upper={})
        for line in fh:
            parts = line.rstrip("\r\n").split("\t")
            if len(parts) < 6:
                continue
            ens, sym, ent, bio, desc, fcls = parts[:6]
            tags = tuple(t for t in fcls.split(",") if t)
            rec = GeneAnnotation(
                ensembl_id=ens,
                symbol=sym,
                entrez_id=ent,
                biotype=bio,
                description=desc,
                functional_classes=tags,
            )
            if ens and ens not in by_ens:
                by_ens[ens] = rec
            if sym and sym not in by_sym:
                by_sym[sym] = rec
                by_sym_upper[sym.upper()] = rec
    return KnowledgeIndex(by_ensembl=by_ens, by_symbol=by_sym, by_symbol_upper=by_sym_upper)


def lookup_gene_annotation(gene_id: str, species: Species) -> GeneAnnotation | None:
    """Look up annotation by Ensembl ID (with or without _PAR_Y) or gene symbol."""
    idx = load_knowledge(species)
    clean = gene_id.strip()
    is_par_y = clean.endswith("_PAR_Y")
    base = clean[:-6] if is_par_y else clean
    # Also strip trailing .N if unstripped
    if "." in base and base.startswith(("ENS", "ENSMUS")):
        stem, _, ver = base.rpartition(".")
        if ver.isdigit():
            base = stem
    rec = idx.by_ensembl.get(base) or idx.by_symbol.get(base) or idx.by_symbol_upper.get(base.upper())
    if rec is None:
        return None
    if is_par_y:
        return GeneAnnotation(
            ensembl_id=f"{rec.ensembl_id}_PAR_Y",
            symbol=f"{rec.symbol}_PAR_Y",
            entrez_id=rec.entrez_id,
            biotype=rec.biotype,
            description=f"{rec.description} (PAR_Y)",
            functional_classes=rec.functional_classes,
        )
    return rec


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


@lru_cache(maxsize=4)
def load_tf_regulons(species: Species) -> pd.DataFrame:
    """Load signed TF regulons (`source`, `target`, `weight`, `confidence`) for species."""
    kn_dir = get_knowledge_dir()
    fname = "tf_regulons_mouse.tsv.gz" if species == "mouse" else "tf_regulons_human.tsv.gz"
    path = kn_dir / fname
    if not path.is_file():
        return pd.DataFrame(columns=["source", "target", "weight", "confidence"])
    df = pd.read_csv(path, sep="\t", compression="gzip")
    df["weight"] = pd.to_numeric(df["weight"], errors="coerce").fillna(1.0)
    return df


@lru_cache(maxsize=4)
def load_pathway_footprints(species: Species) -> pd.DataFrame:
    """Load 14 canonical PROGENy-style pathway footprints (`source`, `target`, `weight`)."""
    kn_dir = get_knowledge_dir()
    fname = (
        "pathway_footprints_mouse.tsv.gz"
        if species == "mouse"
        else "pathway_footprints_human.tsv.gz"
    )
    path = kn_dir / fname
    if not path.is_file():
        return pd.DataFrame(columns=["source", "target", "weight"])
    df = pd.read_csv(path, sep="\t", compression="gzip")
    df["weight"] = pd.to_numeric(df["weight"], errors="coerce").fillna(1.0)
    return df


@lru_cache(maxsize=4)
def load_cell_type_markers(species: Species) -> pd.DataFrame:
    """Load curated cell-type markers (`species`, `cell_type`, `category`, `gene_symbol`, `weight`)."""
    kn_dir = get_knowledge_dir()
    path = kn_dir / "cell_type_markers.tsv.gz"
    if not path.is_file():
        return pd.DataFrame(columns=["species", "cell_type", "category", "gene_symbol", "weight"])
    df = pd.read_csv(path, sep="\t", compression="gzip")
    target_sp = "mouse" if species == "mouse" else "human"
    sub = df[df["species"] == target_sp].copy()
    sub["weight"] = pd.to_numeric(sub["weight"], errors="coerce").fillna(1.0)
    return sub.reset_index(drop=True)


@lru_cache(maxsize=1)
def load_housekeeping_config() -> dict[str, dict]:
    """Load housekeeping, sex-determination, and contamination marker rules."""
    path = get_knowledge_dir() / "housekeeping_genes.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))

