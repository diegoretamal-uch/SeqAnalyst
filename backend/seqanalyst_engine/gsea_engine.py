"""
Validated `fgsea`-equivalent preranked GSEA engine using `gseapy.prerank`
(`method="multilevel"`, Rust `fgsea_rs` multilevel splitting) plus biological
acronym-preserving pathway humanizer and Mountain curve coordinate extractor.
"""

from __future__ import annotations

import math
from pathlib import Path

import gseapy
import numpy as np
import pandas as pd
from scipy.stats import hypergeom
from statsmodels.stats.multitest import multipletests

from seqanalyst_engine.r_bridge import run_r_fgsea
from seqanalyst_engine.resources import (
    COLLECTION_BY_ID,
    load_collection_gmt,
    parse_gmt_file,
)
from seqanalyst_engine.schemas import (
    BiologicalTheme,
    CnetplotEdge,
    CnetplotNode,
    EnrichmentMapEdge,
    EnrichmentMapNode,
    GseaCollapseRequest,
    GseaCollapseResult,
    GseaMountainCurve,
    GseaMountainRequest,
    GseaPathwayRow,
    GseaRequest,
    GseaResult,
    InsightCard,
    OraPathwayRow,
    OraRequest,
    OraResult,
)
from seqanalyst_engine.state import REGISTRY, StoredGseaAnalysis

_PREFIXES = (
    "HALLMARK_",
    "GOBP_",
    "GOCC_",
    "GOMF_",
    "REACTOME_",
    "KEGG_MEDICUS_",
    "KEGG_",
    "WP_",
    "BIOCARTA_",
    "PID_",
)

_ACRONYM_MAP: dict[str, str] = {
    "TNFA": "TNFα",
    "TNF": "TNF",
    "NFKB": "NF-κB",
    "NFKB1": "NF-κB1",
    "TGFB": "TGF-β",
    "IFNG": "IFN-γ",
    "IFNA": "IFN-α",
    "IFNB": "IFN-β",
    "IL1B": "IL-1β",
    "IL2": "IL-2",
    "IL4": "IL-4",
    "IL6": "IL-6",
    "IL10": "IL-10",
    "IL12": "IL-12",
    "IL17": "IL-17",
    "STAT3": "STAT3",
    "STAT5": "STAT5",
    "JAK": "JAK",
    "PI3K": "PI3K",
    "AKT": "AKT",
    "MTORC1": "mTORC1",
    "MTOR": "mTOR",
    "MAPK": "MAPK",
    "ERK": "ERK",
    "JNK": "JNK",
    "KRAS": "KRAS",
    "MYC": "MYC",
    "E2F": "E2F",
    "P53": "p53",
    "TP53": "p53",
    "G2M": "G2/M",
    "G1S": "G1/S",
    "MHC": "MHC",
    "HLA": "HLA",
    "ATP": "ATP",
    "GTP": "GTP",
    "ADP": "ADP",
    "AMP": "AMP",
    "CAMP": "cAMP",
    "NADH": "NADH",
    "NADPH": "NADPH",
    "ROS": "ROS",
    "DNA": "DNA",
    "RNA": "RNA",
    "MRNA": "mRNA",
    "TRNA": "tRNA",
    "RRNA": "rRNA",
    "NCRNA": "ncRNA",
    "SIRNA": "siRNA",
    "MIRNA": "miRNA",
    "ER": "ER",
    "UPR": "UPR",
    "EMT": "EMT",
    "UV": "UV",
    "CA2": "Ca²⁺",
    "VEGF": "VEGF",
    "PDGF": "PDGF",
    "EGFR": "EGFR",
    "FGFR": "FGFR",
    "TLR": "TLR",
    "NLR": "NLR",
    "BCR": "BCR",
    "TCR": "TCR",
    "GPCR": "GPCR",
    "HDAC": "HDAC",
    "WNT": "WNT",
    "SHH": "SHH",
    "OXPHOS": "OXPHOS",
    "TCA": "TCA",
    "BETA": "β",
    "ALPHA": "α",
    "GAMMA": "γ",
    "DELTA": "δ",
    "KAPPA": "κ",
    "V1": "v1",
    "V2": "v2",
    "UP": "up",
    "DN": "down",
}


def humanize_pathway_name(pathway_id: str) -> str:
    """
    Convert MSigDB identifier into crisp publication-grade display name,
    e.g. `HALLMARK_TNFA_SIGNALING_VIA_NFKB` -> `TNFα signaling via NF-κB`.
    """
    raw = pathway_id.strip()
    for px in _PREFIXES:
        if raw.startswith(px):
            raw = raw[len(px) :]
            break

    # Handle multi-token special forms like `TGF_BETA` before splitting
    raw = raw.replace("TGF_BETA", "TGFB").replace("NF_KAPPA_B", "NFKB").replace("CA2_PLUS", "CA2")
    tokens = [t for t in raw.split("_") if t]
    if not tokens:
        return pathway_id

    out: list[str] = []
    for idx, tok in enumerate(tokens):
        upper = tok.upper()
        if upper in _ACRONYM_MAP:
            out.append(_ACRONYM_MAP[upper])
        elif idx == 0:
            out.append(tok.capitalize())
        else:
            out.append(tok.lower())

    text = " ".join(out)
    # Clean up common biological multi-word connectors
    text = text.replace("JAK STAT", "JAK-STAT").replace("IL-6 JAK-STAT3", "IL-6/JAK/STAT3")
    text = text.replace("PI3K AKT mTOR", "PI3K/AKT/mTOR")
    return text


def _compute_weighted_ks_curve(
    ranked_genes: list[str],
    ranked_vals: np.ndarray,
    pathway_genes: set[str],
    es: float,
    nes: float,
    pval: float,
    padj: float,
    lead_genes: list[str],
) -> dict:
    """Compute weighted Kolmogorov-Smirnov running-ES curve (p = 1.0) in Python."""
    n_ranked = len(ranked_genes)
    hits = [i for i, g in enumerate(ranked_genes) if g in pathway_genes]
    hit_mask = np.zeros(n_ranked, dtype=bool)
    if hits:
        hit_mask[hits] = True
    weights = np.abs(ranked_vals) * hit_mask
    nr = float(weights.sum())
    nh = len(hits)
    miss_pen = 1.0 / max(1, n_ranked - nh)
    if nr > 0.0:
        steps = np.where(hit_mask, weights / nr, -miss_pen)
    else:
        steps = np.where(hit_mask, 1.0 / max(1, nh), -miss_pen)
    res_arr = np.cumsum(steps) if n_ranked > 0 else np.asarray([], dtype=float)
    return {
        "RES": res_arr,
        "hits": hits,
        "lead_genes": ";".join(lead_genes),
        "es": es,
        "nes": nes,
        "pval": pval,
        "fdr": padj,
    }


def _build_mountain_curve(
    pathway_id: str,
    display_name: str,
    info: dict,
    ranked_genes: list[str],
    ranked_vals: np.ndarray,
) -> GseaMountainCurve:
    n_ranked = len(ranked_genes)
    res_arr = np.asarray(info.get("RES", []), dtype=float)
    hits = [int(h) for h in info.get("hits", [])]
    hit_genes = [ranked_genes[h] for h in hits if 0 <= h < n_ranked]

    lead_str = str(info.get("lead_genes", "") or "")
    lead_genes = [g.strip() for g in lead_str.split(";") if g.strip()]
    lead_set = set(lead_genes)
    lead_indices = [h for h in hits if 0 <= h < n_ranked and ranked_genes[h] in lead_set]

    es = float(info.get("es", 0.0))
    nes = float(info.get("nes", 0.0))
    pval = max(float(info.get("pval", 1.0)), 1e-50)
    padj = max(float(info.get("fdr", 1.0)), 1e-50)

    if len(res_arr) > 0:
        peak_idx = int(np.argmax(res_arr) if es >= 0 else np.argmin(res_arr))
        peak_es = float(res_arr[peak_idx])
        if len(res_arr) <= 600:
            sampled_idx = list(range(len(res_arr)))
        else:
            grid = set(np.linspace(0, len(res_arr) - 1, 350, dtype=int).tolist())
            grid.update(hits)
            grid.add(peak_idx)
            grid.add(0)
            grid.add(len(res_arr) - 1)
            sampled_idx = sorted(i for i in grid if 0 <= i < len(res_arr))
        curve_x = sampled_idx
        curve_y = [float(res_arr[i]) for i in sampled_idx]
    else:
        peak_idx = 0
        peak_es = 0.0
        curve_x = [0, max(0, n_ranked - 1)]
        curve_y = [0.0, 0.0]

    # Sample ranked metric barcode/gradient profile (~200 points)
    if n_ranked > 0:
        rm_idx = (
            list(range(n_ranked))
            if n_ranked <= 200
            else sorted(set(np.linspace(0, n_ranked - 1, 200, dtype=int).tolist()))
        )
        rm_x = rm_idx
        rm_y = [float(ranked_vals[i]) for i in rm_idx]
    else:
        rm_x, rm_y = [], []

    return GseaMountainCurve(
        pathway_id=pathway_id,
        display_name=display_name,
        nes=nes,
        es=es,
        pval=pval,
        padj=padj,
        n_ranked_genes=n_ranked,
        curve_x=curve_x,
        curve_y=curve_y,
        hit_indices=hits,
        hit_genes=hit_genes,
        leading_edge_indices=lead_indices,
        leading_edge_genes=lead_genes,
        peak_index=peak_idx,
        peak_es=peak_es,
        ranked_metric_sampled_x=rm_x,
        ranked_metric_sampled_y=rm_y,
    )


def run_gsea(req: GseaRequest) -> GseaResult:
    de_stored = REGISTRY.get_deseq(req.analysis_id)
    de_res = de_stored.result

    if req.custom_gmt_path:
        gmt_path = Path(req.custom_gmt_path).expanduser().resolve()
        if not gmt_path.is_file():
            raise FileNotFoundError(f"Custom GMT file not found: {gmt_path}")
        raw_gmt = parse_gmt_file(gmt_path)
        collection_id = f"custom:{gmt_path.name}"
    else:
        if req.collection_id not in COLLECTION_BY_ID:
            raise ValueError(f"Unknown GSEA collection_id: {req.collection_id!r}")
        raw_gmt = load_collection_gmt(req.collection_id)
        collection_id = req.collection_id

    # Build ranked gene series oriented Treatment vs. Control
    records: list[tuple[str, float]] = []
    for r in de_res.rows:
        sym = (r.symbol or r.gene_id).strip()
        if not sym:
            continue
        if req.ranking_metric == "wald_stat":
            val = r.stat
        elif req.ranking_metric == "log2fc":
            val = r.log2FoldChange
        elif req.ranking_metric == "log2fc_shrunk":
            val = r.log2FoldChange_shrunk if r.log2FoldChange_shrunk is not None else r.log2FoldChange
        else:
            sign = 1.0 if r.log2FoldChange >= 0 else -1.0
            val = sign * (-math.log10(max(r.pvalue, 1e-300)))
        if math.isfinite(val):
            records.append((sym, float(val)))

    if len(records) < 10:
        raise ValueError("Too few valid ranked genes (<10) to execute GSEA.")

    # Align symbol casing to GMT symbol casing (handles both Human UPPER and Mouse TitleCase)
    sample_gmt_genes = [g for genes in list(raw_gmt.values())[:10] for g in genes[:20]]
    gmt_upper_frac = (
        sum(1 for g in sample_gmt_genes if g.isupper()) / max(1, len(sample_gmt_genes))
    )
    if gmt_upper_frac >= 0.7:
        records = [(sym.upper(), v) for sym, v in records]
        gmt_aligned = {k: [g.upper() for g in v] for k, v in raw_gmt.items()}
    else:
        # Case-insensitive canonicalization to GMT symbol casing when matching mixed/mouse sets
        gmt_case_map: dict[str, str] = {}
        for genes in raw_gmt.values():
            for g in genes:
                gmt_case_map.setdefault(g.upper(), g)
        records = [(gmt_case_map.get(sym.upper(), sym), v) for sym, v in records]
        gmt_aligned = raw_gmt

    rnk_df = pd.DataFrame(records, columns=["symbol", "score"])
    # Collapse duplicate symbols by mean metric and sort descending
    rnk_series = (
        rnk_df.groupby("symbol", sort=False)["score"]
        .mean()
        .sort_values(ascending=False)
    )

    ranked_genes = rnk_series.index.astype(str).tolist()
    ranked_vals = rnk_series.values.astype(float)

    snap = de_stored.request_snapshot or {}
    engine = snap.get("engine", "pydeseq2")
    all_curves: dict[str, GseaMountainCurve] = {}
    pathway_rows: list[GseaPathwayRow] = []

    if engine == "bioconductor_r":
        r_runtime = snap.get("r_runtime", "auto")
        r_docker_image = snap.get("r_docker_image")
        fgsea_df, _, _, r_vers = run_r_fgsea(
            ranked_series=rnk_series,
            gene_sets=gmt_aligned,
            min_size=req.min_size,
            max_size=req.max_size,
            n_perm=req.n_perm,
            seed=req.seed,
            r_runtime=r_runtime,
            r_docker_image=r_docker_image,
        )
        if fgsea_df is None or fgsea_df.empty:
            raise ValueError(
                "No gene sets passed size filters (min_size..max_size) for this ranked gene list."
            )
        if r_vers and isinstance(de_stored.request_snapshot, dict):
            existing_rv = dict(de_stored.request_snapshot.get("r_software_versions") or {})
            existing_rv.update(r_vers)
            de_stored.request_snapshot["r_software_versions"] = existing_rv

        for _, row in fgsea_df.iterrows():
            term = str(row["pathway"])
            display_name = humanize_pathway_name(term)
            lead_raw = "" if pd.isna(row.get("leadingEdge")) else str(row.get("leadingEdge", ""))
            lead_genes = [g.strip() for g in lead_raw.split(";") if g.strip()]

            es = float(row["ES"]) if pd.notna(row.get("ES")) else 0.0
            nes = float(row["NES"]) if pd.notna(row.get("NES")) else 0.0
            pval = max(float(row["pval"]), 1e-50) if pd.notna(row.get("pval")) else 1.0
            padj = max(float(row["padj"]), 1e-50) if pd.notna(row.get("padj")) else 1.0
            if not math.isfinite(es):
                es = 0.0
            if not math.isfinite(nes):
                nes = 0.0
            if not math.isfinite(pval):
                pval = 1.0
            if not math.isfinite(padj):
                padj = 1.0

            pw_genes = set(gmt_aligned.get(term, []))
            info = _compute_weighted_ks_curve(
                ranked_genes=ranked_genes,
                ranked_vals=ranked_vals,
                pathway_genes=pw_genes,
                es=es,
                nes=nes,
                pval=pval,
                padj=padj,
                lead_genes=lead_genes,
            )
            matched_count = (
                int(row["size"])
                if "size" in row and pd.notna(row["size"])
                else len(info["hits"])
            )

            pathway_rows.append(
                GseaPathwayRow(
                    pathway_id=term,
                    display_name=display_name,
                    collection_id=collection_id,
                    size=matched_count,
                    es=es,
                    nes=nes,
                    pval=pval,
                    padj=padj,
                    leading_edge_count=len(lead_genes),
                    leading_edge_genes=lead_genes,
                    direction="Activated" if nes >= 0 else "Suppressed",
                    neg_log10_padj=-math.log10(max(padj, 1e-50)),
                )
            )
            all_curves[term] = _build_mountain_curve(
                pathway_id=term,
                display_name=display_name,
                info=info,
                ranked_genes=ranked_genes,
                ranked_vals=ranked_vals,
            )
    else:
        pr_res = gseapy.prerank(
            rnk=rnk_series,
            gene_sets=gmt_aligned,
            method="multilevel",
            min_size=req.min_size,
            max_size=req.max_size,
            permutation_num=req.n_perm,
            weight=1.0,
            seed=req.seed,
            threads=1,
            no_plot=True,
            outdir=None,
        )

        res2d = pr_res.res2d
        if res2d is None or res2d.empty:
            raise ValueError(
                "No gene sets passed size filters (min_size..max_size) for this ranked gene list."
            )

        for _, row in res2d.iterrows():
            term = str(row["Term"])
            display_name = humanize_pathway_name(term)
            info = pr_res.results.get(term, {})
            matched_str = str(info.get("matched_genes", "") or "")
            matched_count = (
                len([x for x in matched_str.split(";") if x.strip()])
                if matched_str
                else len(info.get("hits", []))
            )
            lead_str = str(row.get("Lead_genes", "") or info.get("lead_genes", "") or "")
            lead_genes = [g.strip() for g in lead_str.split(";") if g.strip()]

            es = float(row["ES"])
            nes = float(row["NES"])
            pval = max(float(row["NOM p-val"]), 1e-50)
            padj = max(float(row["FDR q-val"]), 1e-50)
            if not math.isfinite(es):
                es = 0.0
            if not math.isfinite(nes):
                nes = 0.0
            if not math.isfinite(pval):
                pval = 1.0
            if not math.isfinite(padj):
                padj = 1.0

            pathway_rows.append(
                GseaPathwayRow(
                    pathway_id=term,
                    display_name=display_name,
                    collection_id=collection_id,
                    size=matched_count,
                    es=es,
                    nes=nes,
                    pval=pval,
                    padj=padj,
                    leading_edge_count=len(lead_genes),
                    leading_edge_genes=lead_genes,
                    direction="Activated" if nes >= 0 else "Suppressed",
                    neg_log10_padj=-math.log10(max(padj, 1e-50)),
                )
            )
            all_curves[term] = _build_mountain_curve(
                pathway_id=term,
                display_name=display_name,
                info=info,
                ranked_genes=ranked_genes,
                ranked_vals=ranked_vals,
            )

    # Sort by FDR ascending, then |NES| descending
    pathway_rows.sort(key=lambda r: (r.padj, -abs(r.nes)))
    n_sig = sum(1 for r in pathway_rows if r.padj < req.padj_cutoff)
    top_curves = {r.pathway_id: all_curves[r.pathway_id] for r in pathway_rows[:15] if r.pathway_id in all_curves}

    insights: list[InsightCard] = []
    if pathway_rows:
        top_pos = next((r for r in pathway_rows if r.nes > 0), None)
        top_neg = next((r for r in pathway_rows if r.nes < 0), None)
        msg_parts = [
            f"Tested {len(pathway_rows)} pathways ({n_sig} significant at FDR < {req.padj_cutoff})."
        ]
        if top_pos:
            msg_parts.append(
                f"Top activated: {top_pos.display_name} (NES = +{top_pos.nes:.2f}, q = {top_pos.padj:.2e})."
            )
        if top_neg:
            msg_parts.append(
                f"Top suppressed: {top_neg.display_name} (NES = {top_neg.nes:.2f}, q = {top_neg.padj:.2e})."
            )
        insights.append(
            InsightCard(
                id="gsea_top_summary",
                severity="success" if n_sig > 0 else "info",
                title=f"GSEA Complete ({n_sig} Significant Pathways)",
                message=" ".join(msg_parts),
                action_label="Inspect Mountain Plot",
                action_target=f"gsea_mountain:{pathway_rows[0].pathway_id}",
            )
        )

    gsea_id = REGISTRY.new_id("gsea")
    result = GseaResult(
        gsea_id=gsea_id,
        analysis_id=req.analysis_id,
        collection_id=collection_id,
        ranking_metric=req.ranking_metric,
        seed=req.seed,
        n_perm=req.n_perm,
        n_ranked_genes=len(ranked_genes),
        n_pathways_tested=len(pathway_rows),
        n_significant=n_sig,
        contrast_orientation_label=de_res.fit_summary.contrast_orientation_label,
        pathways=pathway_rows,
        top_curves=top_curves,
        insight_cards=insights,
    )
    REGISTRY.put_gsea(StoredGseaAnalysis(result=result, all_curves=all_curves))
    return result


def get_gsea_mountain(req: GseaMountainRequest) -> list[GseaMountainCurve]:
    stored = REGISTRY.get_gsea(req.gsea_id)
    out: list[GseaMountainCurve] = []
    for pid in req.pathway_ids:
        if pid in stored.all_curves:
            out.append(stored.all_curves[pid])
    return out


def _spring_layout(
    n_nodes: int,
    edges: list[tuple[int, int, float]],
    seed: int = 42,
    iterations: int = 80,
) -> list[tuple[float, float]]:
    """Deterministic force-directed 2D layout normalized to [-1.0, 1.0]."""
    if n_nodes == 0:
        return []
    if n_nodes == 1:
        return [(0.0, 0.0)]

    rng = np.random.default_rng(seed)
    # Initialize on a circle + tiny deterministic jitter for symmetry breaking
    angles = np.linspace(0, 2 * np.pi, n_nodes, endpoint=False)
    pos = np.column_stack([np.cos(angles), np.sin(angles)]) * 0.7
    pos += rng.normal(0.0, 0.03, size=pos.shape)

    k = 1.0 / math.sqrt(max(1, n_nodes))
    temp = 0.25

    for it in range(iterations):
        disp = np.zeros_like(pos)
        # Repulsive forces between all node pairs
        diff = pos[:, None, :] - pos[None, :, :]
        dist = np.sqrt((diff**2).sum(axis=-1)) + 1e-4
        np.fill_diagonal(dist, np.inf)
        rep = (k**2) / (dist**2)
        disp += np.sum(diff * rep[:, :, None], axis=1)

        # Attractive forces along weighted edges
        for u, v, w in edges:
            delta = pos[v] - pos[u]
            d = float(np.linalg.norm(delta)) + 1e-4
            att = (d**2 / k) * max(0.1, w)
            step = (delta / d) * att
            disp[u] += step
            disp[v] -= step

        # Mild gravity toward origin to prevent drift of disconnected components
        disp -= 0.05 * pos

        norms = np.linalg.norm(disp, axis=1, keepdims=True)
        norms = np.where(norms > 1e-9, norms, 1.0)
        step_sizes = np.minimum(norms, temp)
        pos += (disp / norms) * step_sizes
        temp *= 0.96

    # Normalize to [-0.9, 0.9]
    pos -= pos.mean(axis=0, keepdims=True)
    max_abs = float(np.max(np.abs(pos)))
    if max_abs > 1e-9:
        pos = (pos / max_abs) * 0.9
    return [(round(float(x), 4), round(float(y), 4)) for x, y in pos]


def collapse_gsea_redundancy(req: GseaCollapseRequest) -> GseaCollapseResult:
    """
    Cluster redundant GSEA pathways via leading-edge Jaccard similarity into Biological Themes,
    and produce EnrichmentMap & cnetplot network coordinates.
    """
    stored = REGISTRY.get_gsea(req.gsea_id)
    gsea_res = stored.result

    sig = [p for p in gsea_res.pathways if p.padj <= req.padj_cutoff]
    sig.sort(key=lambda p: (p.padj, -abs(p.nes)))
    n_sig_input = len(sig)
    selected = sig[: max(1, req.max_pathways)] if sig else []

    if not selected:
        res = GseaCollapseResult(
            gsea_id=req.gsea_id,
            jaccard_threshold=req.jaccard_threshold,
            n_significant_input=0,
            n_themes=0,
            themes=[],
            enrichment_map_nodes=[],
            enrichment_map_edges=[],
            cnet_nodes=[],
            cnet_edges=[],
            insight_cards=[
                InsightCard(
                    id="gsea_collapse_empty",
                    severity="info",
                    title="No Significant Pathways to Collapse",
                    message=f"0 pathways met FDR <= {req.padj_cutoff}. Relax the FDR cutoff to inspect pathway overlaps.",
                    action_label="Open GSEA",
                    action_target="gsea",
                )
            ],
        )
        REGISTRY.put_gsea_collapse(req.gsea_id, res)
        return res

    lead_sets: list[set[str]] = []
    for p in selected:
        if p.leading_edge_genes:
            lead_sets.append({g.upper() for g in p.leading_edge_genes})
        else:
            curve = stored.all_curves.get(p.pathway_id)
            if curve and curve.hit_genes:
                lead_sets.append({g.upper() for g in curve.hit_genes})
            else:
                lead_sets.append(set())

    n_sel = len(selected)
    adj_cluster: list[list[int]] = [[] for _ in range(n_sel)]
    map_edges: list[EnrichmentMapEdge] = []
    spring_edges: list[tuple[int, int, float]] = []

    for i in range(n_sel):
        for j in range(i + 1, n_sel):
            si, sj = lead_sets[i], lead_sets[j]
            union = si | sj
            if not union:
                continue
            inter = si & sj
            jacc = len(inter) / len(union)
            if jacc >= req.jaccard_threshold and selected[i].direction == selected[j].direction:
                adj_cluster[i].append(j)
                adj_cluster[j].append(i)
            if jacc >= req.edge_min_jaccard:
                map_edges.append(
                    EnrichmentMapEdge(
                        source=selected[i].pathway_id,
                        target=selected[j].pathway_id,
                        jaccard=round(float(jacc), 4),
                        shared_genes=sorted(inter),
                        n_shared=len(inter),
                    )
                )
                spring_edges.append((i, j, float(jacc)))

    # Connected components on cluster graph (sorted in order of lowest FDR)
    visited = [False] * n_sel
    components: list[list[int]] = []
    for i in range(n_sel):
        if visited[i]:
            continue
        comp: list[int] = []
        stack = [i]
        visited[i] = True
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for nb in adj_cluster[cur]:
                if not visited[nb]:
                    visited[nb] = True
                    stack.append(nb)
        comp.sort(key=lambda idx: (selected[idx].padj, -abs(selected[idx].nes)))
        components.append(comp)

    components.sort(key=lambda c: (selected[c[0]].padj, -abs(selected[c[0]].nes)))

    themes: list[BiologicalTheme] = []
    pathway_to_theme: dict[str, tuple[str, str, bool]] = {}
    for t_idx, comp in enumerate(components):
        rep = selected[comp[0]]
        theme_id = f"theme_{t_idx + 1}"
        theme_name = rep.display_name
        union_genes = sorted({g for idx in comp for g in selected[idx].leading_edge_genes})
        themes.append(
            BiologicalTheme(
                theme_id=theme_id,
                theme_name=theme_name,
                representative_pathway_id=rep.pathway_id,
                representative_display_name=rep.display_name,
                nes=rep.nes,
                padj=rep.padj,
                direction=rep.direction,
                member_pathway_ids=[selected[idx].pathway_id for idx in comp],
                member_display_names=[selected[idx].display_name for idx in comp],
                n_members=len(comp),
                union_leading_edge_genes=union_genes,
            )
        )
        for pos, idx in enumerate(comp):
            pathway_to_theme[selected[idx].pathway_id] = (theme_id, theme_name, pos == 0)

    coords = _spring_layout(n_sel, spring_edges, seed=gsea_res.seed)
    map_nodes: list[EnrichmentMapNode] = []
    for idx, p in enumerate(selected):
        t_id, t_name, is_rep = pathway_to_theme[p.pathway_id]
        x, y = coords[idx]
        map_nodes.append(
            EnrichmentMapNode(
                pathway_id=p.pathway_id,
                display_name=p.display_name,
                nes=p.nes,
                padj=p.padj,
                neg_log10_padj=p.neg_log10_padj,
                size=p.size,
                direction=p.direction,
                theme_id=t_id,
                theme_name=t_name,
                is_representative=is_rep,
                x=x,
                y=y,
            )
        )

    # cnetplot bipartite network (top pathways <-> top leading-edge genes)
    de_lfc_map: dict[str, float] = {}
    de_padj_map: dict[str, float] = {}
    if gsea_res.analysis_id in REGISTRY.deseq_analyses:
        de_rows = REGISTRY.get_deseq(gsea_res.analysis_id).result.rows
        for r in de_rows:
            sym_up = (r.symbol or r.gene_id).upper()
            de_lfc_map[sym_up] = r.log2FoldChange
            de_padj_map[sym_up] = r.padj

    rep_ids = [t.representative_pathway_id for t in themes]
    rep_set = set(rep_ids)
    cnet_pws = [p for p in selected if p.pathway_id in rep_set][: req.cnet_top_pathways]
    if len(cnet_pws) < req.cnet_top_pathways:
        seen_cnet = {p.pathway_id for p in cnet_pws}
        for p in selected:
            if p.pathway_id not in seen_cnet:
                cnet_pws.append(p)
                seen_cnet.add(p.pathway_id)
                if len(cnet_pws) >= req.cnet_top_pathways:
                    break

    gene_degree: dict[str, int] = {}
    pw_gene_pairs: list[tuple[GseaPathwayRow, str]] = []
    for p in cnet_pws:
        genes_p = p.leading_edge_genes or []
        for g in genes_p:
            gu = g.strip()
            if not gu:
                continue
            gene_degree[gu] = gene_degree.get(gu, 0) + 1
            pw_gene_pairs.append((p, gu))

    ranked_cnet_genes = sorted(
        gene_degree.keys(),
        key=lambda g: (-gene_degree[g], -abs(de_lfc_map.get(g.upper(), 0.0)), g),
    )[: req.cnet_max_genes]
    chosen_gene_set = set(ranked_cnet_genes)

    cnet_edges: list[CnetplotEdge] = []
    for p, g in pw_gene_pairs:
        if g in chosen_gene_set:
            cnet_edges.append(
                CnetplotEdge(
                    pathway_id=p.pathway_id,
                    gene_symbol=g,
                    log2fc=round(float(de_lfc_map.get(g.upper(), p.nes)), 4),
                )
            )

    # Spring layout on bipartite cnetplot graph
    pw_idx_map = {p.pathway_id: i for i, p in enumerate(cnet_pws)}
    gene_offset = len(cnet_pws)
    g_idx_map = {g: gene_offset + i for i, g in enumerate(ranked_cnet_genes)}
    cnet_spring_edges = [
        (pw_idx_map[e.pathway_id], g_idx_map[e.gene_symbol], 1.0) for e in cnet_edges
    ]
    cnet_coords = _spring_layout(
        len(cnet_pws) + len(ranked_cnet_genes), cnet_spring_edges, seed=gsea_res.seed + 1
    )

    cnet_nodes: list[CnetplotNode] = []
    for p in cnet_pws:
        idx = pw_idx_map[p.pathway_id]
        deg = sum(1 for e in cnet_edges if e.pathway_id == p.pathway_id)
        x, y = cnet_coords[idx]
        cnet_nodes.append(
            CnetplotNode(
                id=p.pathway_id,
                label=p.display_name,
                node_type="pathway",
                score=p.nes,
                padj=p.padj,
                degree=deg,
                x=x,
                y=y,
            )
        )
    for g in ranked_cnet_genes:
        idx = g_idx_map[g]
        deg = sum(1 for e in cnet_edges if e.gene_symbol == g)
        x, y = cnet_coords[idx]
        cnet_nodes.append(
            CnetplotNode(
                id=f"gene:{g}",
                label=g,
                node_type="gene",
                score=round(float(de_lfc_map.get(g.upper(), 0.0)), 4),
                padj=float(de_padj_map.get(g.upper(), 1.0)),
                degree=deg,
                x=x,
                y=y,
            )
        )

    collapsed_ratio = (
        f"Collapsed {n_sig_input} significant pathways into {len(themes)} non-redundant Biological Theme(s)"
    )
    top_theme = themes[0]
    insights = [
        InsightCard(
            id="gsea_themes_summary",
            severity="success",
            title=f"{len(themes)} Biological Themes (from {n_sig_input} Pathways)",
            message=(
                f"{collapsed_ratio} at leading-edge Jaccard >= {req.jaccard_threshold:.2f}. "
                f"Lead theme: {top_theme.theme_name} (NES = {top_theme.nes:+.2f}, {top_theme.n_members} member(s))."
            ),
            action_label="Open EnrichmentMap",
            action_target="mechanisms",
            action_payload={"action": "navigate", "section": "mechanisms", "chart": "enrichment_map"},
        )
    ]

    result = GseaCollapseResult(
        gsea_id=req.gsea_id,
        jaccard_threshold=req.jaccard_threshold,
        n_significant_input=n_sig_input,
        n_themes=len(themes),
        themes=themes,
        enrichment_map_nodes=map_nodes,
        enrichment_map_edges=map_edges,
        cnet_nodes=cnet_nodes,
        cnet_edges=cnet_edges,
        insight_cards=insights,
    )
    REGISTRY.put_gsea_collapse(req.gsea_id, result)
    return result


def run_ora(req: OraRequest) -> OraResult:
    """Exact Hypergeometric Over-Representation Analysis (ORA) on Up/Down/All DEGs."""
    de_stored = REGISTRY.get_deseq(req.analysis_id)
    de_res = de_stored.result

    if req.custom_gmt_path:
        gmt_path = Path(req.custom_gmt_path).expanduser().resolve()
        if not gmt_path.is_file():
            raise FileNotFoundError(f"Custom GMT file not found: {gmt_path}")
        raw_gmt = parse_gmt_file(gmt_path)
        collection_id = f"custom:{gmt_path.name}"
    else:
        if req.collection_id not in COLLECTION_BY_ID:
            raise ValueError(f"Unknown ORA collection_id: {req.collection_id!r}")
        raw_gmt = load_collection_gmt(req.collection_id)
        collection_id = req.collection_id

    # Canonical uppercase matching against GMT genes
    bg_genes: set[str] = set()
    query_genes: set[str] = set()
    canon_case: dict[str, str] = {}

    for r in de_res.rows:
        sym = (r.symbol or r.gene_id).strip()
        if not sym:
            continue
        su = sym.upper()
        bg_genes.add(su)
        canon_case.setdefault(su, sym)
        is_sig = r.padj <= req.alpha
        if not is_sig:
            continue
        if (
            (req.direction_filter == "Up" and r.log2FoldChange >= req.lfc_cutoff)
            or (req.direction_filter == "Down" and r.log2FoldChange <= -req.lfc_cutoff)
            or (req.direction_filter == "All" and abs(r.log2FoldChange) >= req.lfc_cutoff)
        ):
            query_genes.add(su)

    M = len(bg_genes)
    N = len(query_genes)
    if M == 0 or N == 0:
        ora_id = REGISTRY.new_id("ora")
        empty_res = OraResult(
            ora_id=ora_id,
            analysis_id=req.analysis_id,
            collection_id=collection_id,
            direction_filter=req.direction_filter,
            n_query_genes=N,
            n_background_genes=M,
            n_pathways_tested=0,
            n_significant=0,
            pathways=[],
            insight_cards=[
                InsightCard(
                    id="ora_empty",
                    severity="info",
                    title=f"No {req.direction_filter} DEGs for ORA",
                    message=f"0 DEGs passed FDR <= {req.alpha} and |log2FC| >= {req.lfc_cutoff}.",
                )
            ],
        )
        REGISTRY.put_ora(empty_res)
        return empty_res

    tested_records: list[tuple[str, str, int, int, float, float, list[str]]] = []
    for term, genes in raw_gmt.items():
        pw_set = {g.strip().upper() for g in genes if g.strip()} & bg_genes
        n_pw = len(pw_set)
        if n_pw < req.min_size or n_pw > req.max_size:
            continue
        overlap = sorted(query_genes & pw_set)
        k = len(overlap)
        pval = float(hypergeom.sf(k - 1, M, n_pw, N)) if k > 0 else 1.0
        pval = min(max(pval, 1e-300), 1.0)
        denom = max(1e-9, float((N - k) * (n_pw - k)))
        odds = float(k * max(0, M - n_pw - N + k)) / denom
        tested_records.append(
            (
                term,
                humanize_pathway_name(term),
                k,
                n_pw,
                odds,
                pval,
                [canon_case.get(g, g) for g in overlap],
            )
        )

    pathway_rows: list[OraPathwayRow] = []
    if tested_records:
        pvals_arr = np.array([rec[5] for rec in tested_records], dtype=float)
        _, padj_arr, _, _ = multipletests(pvals_arr, method="fdr_bh")
        for idx, (term, disp, k, n_pw, odds, pval, ov_genes) in enumerate(tested_records):
            padj = max(float(padj_arr[idx]), 1e-300)
            pathway_rows.append(
                OraPathwayRow(
                    pathway_id=term,
                    display_name=disp,
                    collection_id=collection_id,
                    direction_filter=req.direction_filter,
                    overlap_count=k,
                    pathway_size=n_pw,
                    query_size=N,
                    background_size=M,
                    gene_ratio=round(k / max(1, N), 4),
                    odds_ratio=round(odds, 3),
                    pval=pval,
                    padj=padj,
                    neg_log10_padj=-math.log10(padj),
                    overlap_genes=ov_genes,
                )
            )
        pathway_rows.sort(key=lambda r: (r.padj, r.pval, -r.overlap_count))

    n_sig = sum(1 for r in pathway_rows if r.padj <= req.padj_cutoff)
    insights: list[InsightCard] = []
    if pathway_rows and n_sig > 0:
        top = pathway_rows[0]
        insights.append(
            InsightCard(
                id="ora_summary",
                severity="success",
                title=f"ORA ({req.direction_filter} DEGs): {n_sig} Enriched Pathways",
                message=(
                    f"Tested {N} {req.direction_filter} DEGs against {len(pathway_rows)} pathways. "
                    f"Top hit: {top.display_name} ({top.overlap_count}/{top.query_size} genes, FDR = {top.padj:.2e})."
                ),
                action_label="View ORA Dotplot",
                action_target="mechanisms",
                action_payload={"action": "navigate", "section": "mechanisms", "chart": "ora_dotplot"},
            )
        )

    ora_id = REGISTRY.new_id("ora")
    result = OraResult(
        ora_id=ora_id,
        analysis_id=req.analysis_id,
        collection_id=collection_id,
        direction_filter=req.direction_filter,
        n_query_genes=N,
        n_background_genes=M,
        n_pathways_tested=len(pathway_rows),
        n_significant=n_sig,
        pathways=pathway_rows,
        insight_cards=insights,
    )
    REGISTRY.put_ora(result)
    return result
