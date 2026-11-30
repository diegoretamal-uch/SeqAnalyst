# SeqAnalyst — Master Technical & Scientific Specification

**Version:** 1.0 Architecture Blueprint  
**Target Deliverable:** Cross-platform native desktop bioinformatics application for end-to-end bulk RNA-seq analysis (`SeqAnalyst-Setup-1.0.0.exe` for Windows, Universal `.dmg` for macOS, `.AppImage` / `.deb` for Linux) + headless CLI (`seqanalyst batch`) + reproducible Nextflow DSL2 / `nf-core/rnaseq` upstream bundle.

---

## 1. Product Philosophy, Lineage & Licensing

### 1.1 Core Mandate
**SeqAnalyst** unifies the full bulk RNA-seq lifecycle into ONE dense, native desktop scientific workbench—eliminating multi-container juggling while combining **field-standard computational rigor** with **few-click biological insight for non-experts** and **one-click publication-ready figures & submission packages**:

1. **Three Seamless Entry Points (Work From Any Stage):**
   - **Entry Point A — Raw FASTQ Reads:** Drag-and-drop PE/SE FASTQ files executed via dual-mode **Nextflow DSL2** (`SeqAnalyst Fast-Track SalmonFlow-DSL2` OR full **`nf-core/rnaseq`** v3.x) with live CPU/RAM telemetry and `-resume`.
   - **Entry Point B — Quantification / Count Matrices (100% Offline, Zero Docker/R/Python Required):** Direct import of Salmon `quant.sf` directories, `nf-core/rnaseq` merged count/TPM tables, SalmonFlow `merged_lengthScaledTPM.csv`, or generic `.csv`/`.tsv`/`.xlsx` raw counts + sample metadata.
   - **Entry Point C — External Differential Expression Results (100% Offline):** Direct import of iDEP / patched `idepGolem` (`Results_full_DESeq2.csv`, `DE_matrix.csv`, `DEG_Heatmap_Data.csv`) or external DESeq2 CSVs straight into GSEA, Upstream Mechanisms, Wet-Lab Shortlist, and Publication Figure Studio.
2. **Progressive Non-Expert Ergonomics + Full Expert Control:**
   - Guided 4-Step Path: **1. Data & Health Check → 2. Differential Expression → 3. Pathways & Mechanisms → 4. Publication Figures & Submission**.
   - Every core workspace opens with **automatic plain-English Biological Insight Cards** (deterministic, zero hallucination) linked directly to backing plots or 1-click fixes (e.g., *"Batch explains 26% of variance [Add + Batch]"*, *"Warning: GAPDH shifted +1.3 log₂FC — best RT-qPCR control: RPLP0"*).
3. **Publication-Ready by Default:**
   - Every chart renders on first click with *Nature* / *Cell* / *Science* (`ggplot2` + `ggpubr::theme_pubr()` + `ggsci`) typography, proportions, non-overlapping labels, and editable vector export—zero decorative fluff.

### 1.2 Lineage, "Validated Open-Source First" Policy & MIT Licensing
SeqAnalyst is released under the **MIT License** (100% free, OSI-approved, unrestricted open-source license) and maintains full file-format interoperability with:
- `diegoretamal-uch/salmonflow` (FastQC → fastp → Salmon 2.11 → tximport → MultiQC, smart per-tool thread/RAM planning, live CPU/RAM telemetry, cached `tx2gene`, `_PAR_Y`-safe Ensembl stripping, Resume).
- `diegoretamal-uch/idepGolem` (`salmonflow-full-deseq2` branch concepts & CSV formats: Full DESeq2 results preserving `lfcSE` & Wald `stat`, **Global vs. Pairwise DESeq2 fit mode** with live Fit Mode Summary, thresholded Wald test, exploratory QC/PCA/clustering/ORA/co-expression).
- `diegoretamal-uch/EZplot` (Contrast-sign orientation verification, validated `fgsea`-equivalent GSEA ranked by Wald `stat`, bundled MSigDB v2026.1, bundled Liberation Sans fonts, pathway acronym humanizer, publication Volcano/Heatmap/GSEA Dot & Mountain plots, headless batch CLI).
- `nf-core/rnaseq` v3.x & `nf-core/modules` (MIT-licensed validated samplesheet, reproducible DSL2 modules, execution trace, MultiQC aggregation).

**Scientific & Open-Source Licensing Mandate ("Validated Open-Source First"):**
1. **Prefer Peer-Reviewed, Validated Open-Source Packages Over Reinventing Math:** Always use battle-tested, permissively licensed scientific libraries (`pydeseq2` [MIT], `gseapy` [BSD-3], `decoupler` [BSD-3 `ulm`], `scipy` / `statsmodels` / `scikit-learn` / `numpy` / `pandas` / `anndata` [BSD-3], `nf-core` [MIT]) rather than writing fragile custom statistical engines from scratch.
2. **Direct Reuse & Adaptation of Permissive Open-Source Code IS Encouraged:** Workers MAY freely copy, port, vendor, and adapt validated open-source code, palettes, layout geometry (`ggbeeswarm`, `adjustText`/`ggrepel` label repulsion, `ggsci`/`viridis` color tables), `tximport` logic, and Nextflow modules from any permissively licensed project (**MIT, BSD-2/3-Clause, Apache-2.0, ISC, Zlib, CC0, CC BY 4.0, SIL OFL 1.1** — including `EZplot`, `salmonflow`, and `nf-core`), preserving copyright notices in root `LICENSE` + `THIRD_PARTY_NOTICES.txt`.
3. **Strict License Hygiene (Keep SeqAnalyst 100% Permissive MIT):**
   - **NEVER copy non-commercial (`CC BY-NC`) source code** (e.g., upstream Ge Lab `idepGolem` R code or `viper`) or **copyleft (`GPL` / `AGPL`) source code** into SeqAnalyst's codebase or frozen PyInstaller bundle. (Invoking external user-installed/containerized CLI tools like R/Bioconductor, FastQC, or Salmon via subprocess/Nextflow in Phase 3 is permitted at arm's length.)
   - Bundled third-party assets MUST include verbatim attribution files:
     - Root `LICENSE` (MIT) + `THIRD_PARTY_NOTICES.txt` (all reused/bundled permissive packages & code)
     - MSigDB v2026.1 gene sets (CC BY 4.0) → `backend/assets/genesets/NOTICE.txt`
     - Liberation Sans fonts (SIL OFL 1.1) → `assets/fonts/LICENSE-OFL.txt`
     - Curated open-licensed TF/pathway/cell-marker footprints → `backend/assets/knowledge/CITATIONS.txt`

---

## 2. Canonical Repository Layout & Directory Ownership

No two parallel workers may edit files inside the same directory. Shared contracts in `src/shared/`, `backend/seqanalyst_engine/schemas.py`, and `pipeline/schema/` are established in Phase 0 / before parallel edits.

```text
SeqAnalyst/
├── SPEC.md                          # Master specification (this document)
├── LICENSE                          # MIT License (100% open-source)
├── THIRD_PARTY_NOTICES.txt          # Attribution for bundled/adapted permissive OSS & datasets
├── docs/prompts/                    # Phase 1, Phase 2, Phase 3 prompts (/swarm or /teamwork)
├── package.json                     # Root Electron/React/Vite scripts & deps
├── electron-builder.yml             # Multiplatform packaging (Win/macOS/Linux)
├── electron.vite.config.ts
├── tsconfig.json
├── assets/
│   ├── fonts/                       # Bundled Liberation Sans .ttf + LICENSE-OFL.txt
│   └── icons/                       # App icons (.ico, .icns, .png)
├── src/
│   ├── shared/
│   │   └── types.ts                 # LOCKED CONTRACT: TS domain models, IPC, charts
│   ├── main/
│   │   ├── index.ts                 # Electron lifecycle (owned by packaging)
│   │   ├── sidecar.ts               # PyInstaller engine spawner & cleanup (packaging)
│   │   ├── ipc/                     # Renderer ↔ Main IPC handlers (ui)
│   │   └── pipeline/                # Nextflow/Docker/WSL2/EnvDoctor/RefMgr (pipeline)
│   ├── preload/
│   │   └── index.ts                 # Safe contextBridge API (packaging)
│   └── renderer/
│       ├── store/                   # Reactive Live-Link state & .seqanalyst I/O (ui)
│       ├── charts/                  # Pure vector SVG/Canvas publication charts (charts)
│       └── ui/                      # Native scientific desktop workbench UI (ui)
├── backend/
│   ├── pyproject.toml               # Python 3.11+ deps (FastAPI, pydeseq2, gseapy, decoupler, scipy, statsmodels...)
│   ├── pyinstaller.spec             # PyInstaller --onedir freeze spec (packaging)
│   ├── seqanalyst_engine/
│   │   ├── schemas.py               # LOCKED CONTRACT: Pydantic models matching types.ts
│   │   ├── server.py                # FastAPI loopback server + session token auth
│   │   ├── io_parsers.py            # quant.sf/tximport, Ensembl _PAR_Y, iDEP/nf-core I/O
│   │   ├── deseq_runner.py          # PyDESeq2 (Global/Pairwise, shrunk LFC, LOO, R bridge)
│   │   ├── gsea_engine.py           # fgsea-equiv multilevel GSEA, Jaccard themes, ORA
│   │   ├── health_qc.py             # Sex check, contamination, variance partitioning
│   │   ├── mechanisms.py            # ULM TF/PROGENy activity, cell-type check, WGCNA
│   │   ├── validation.py            # Wet-lab shortlist + RT-qPCR housekeeping checker
│   │   ├── exploratory.py           # VST/CPM, PCA+ellipses+ANOVA, clustering
│   │   ├── export_engine.py         # Source Data, Supplementary+GEO, Methods, R/Py/NF code
│   │   └── cli.py                   # Headless `seqanalyst batch` CLI
│   └── assets/
│       ├── genesets/                # MSigDB v2026.1 Human & Mouse .gmt.gz + NOTICE.txt
│       ├── knowledge/               # Offline gene DB, TF/pathway/cell-type/HK tables
│       └── demo/                    # Planted-ground-truth synthetic RNA-seq dataset
├── pipeline/                        # Nextflow DSL2 SalmonFlow + nf-core/rnaseq glue
│   ├── schema/params_contract.json  # LOCKED CONTRACT: pipeline params & samplesheet
│   ├── main.nf
│   ├── nextflow.config
│   ├── modules/                     # fastqc, fastp, salmon_index, salmon_quant, tximport, multiqc
│   └── nfcore/                      # nf-core/rnaseq v3 samplesheet & output adapters
├── docker/
│   └── Dockerfile                   # Pinned FastQC 0.12.1 + fastp 1.3.6 + Salmon 2.11 + R + MultiQC
├── scripts/                         # Build/freeze helper scripts (packaging)
├── .github/workflows/               # CI test + Win/macOS/Linux release builds (packaging)
└── tests/                           # Owned exclusively by read-only verifier
    ├── backend/                     # pytest numerical, parity & ground-truth suites
    ├── frontend/                    # vitest store, chart geometry & contract suites
    └── e2e/                         # Playwright live packaged-app & visual audits
```

---

## 3. Exact Visual & Publication Specification

### 3.1 Curated Color Palettes (NPG Nature Active by Default)
- **NPG (Nature — DEFAULT):** `#E64B35`, `#4DBBD5`, `#00A087`, `#3C5488`, `#F39B7F`, `#8491B4`, `#91D1C2`, `#DC0000`, `#7E6148`, `#B09C85`
- **EZplot Classic:** Control `#18C7C9`, Treatment `#F28B82`, Down `#0072B2`, Up `#D55E00`, NS `#C9CCD1`, Zero Line `#1F77D4`
- **AAAS (Science):** `#3B4992`, `#EE0000`, `#008B45`, `#631879`, `#008280`, `#BB0021`, `#5F559B`, `#A20056`, `#808180`, `#1B1919`
- **Cell / NEJM:** `#BC3C29`, `#0072B5`, `#E18727`, `#20854E`, `#7876B1`, `#6F99AD`, `#FFDC91`, `#EE4C97`
- **Okabe-Ito (Colorblind-Safe):** `#E69F00`, `#56B4E9`, `#009E73`, `#F0E442`, `#0072B2`, `#D55E00`, `#CC79A7`, `#000000`
- **Continuous & Diverging Colormaps:** `RdYlBu_r` (heatmap default), `RdBu_r`, `Viridis` (GSEA dot default), `Magma`, `Plasma`, `Cividis`

### 3.2 Typography, Geometry, Journal Presets & Export Fidelity
- **Font:** Bundled **Liberation Sans** (Regular, Bold, Italic, BoldItalic — Arial-metric, SIL OFL 1.1). Text MUST remain editable `<text>` in SVG and embedded TrueType in PDF (never converted to uneditable outlines or rasterized).
- **Sizes & Strokes (`Nature / theme_pubr` default):**
  - Open-L axes: `0.65 pt` (`#111111`, `stroke-linecap="square"`), outward ticks `3 pt`, zero background gridlines.
  - Axis titles: `7.5–8 pt` (`#111111`); tick labels: `6.5–7 pt` (`#222222`); gene symbols italicized where standard; frameless legends.
  - Full Unicode support (`log₂FC`, `−log₁₀(FDR)`, `NF-κB`, `TNFα`, `TGF-β`, `Ca²⁺`, `±`).
  - 1-click theme switcher: `Nature / theme_pubr` (default) | `Cell / cowplot` | `Science / AAAS` | `ggplot2 theme_bw` | `theme_minimal`.
- **Physical Journal Column Presets:**
  - Nature: `89 mm` (1-col), `120 mm` (1.5-col), `183 mm` (2-col) — panel labels lowercase bold `8 pt` (`a, b, c`).
  - Cell: `85 mm` (1-col), `174 mm` (2-col) — panel labels uppercase bold `10 pt` (`A, B, C`).
  - Science: `55 mm` (1-col), `120 mm` (2-col) — panel labels uppercase bold `10 pt` (`A, B, C`).
- **Colorblindness & Print Simulator:** Live 1-click SVG/CSS matrix filter in every chart toolbar (`Normal | Deuteranopia | Protanopia | Grayscale`).
- **Export Formats:** Vector **SVG**, Vector **PDF**, **PNG** and **TIFF** at `300 / 600 / 1200 DPI`, plus **Batch Export All (`.zip`)** containing figures, tables, and `seqanalyst_provenance.json`.

### 3.3 Publication Chart Catalog (Phased Tagging)
| # | Chart | Phase | Key Mathematical & Visual Requirements |
|---|---|---|---|
| 1 | **PCA / MDS + Scree & Factor-PC ANOVA** | Phase 1 | Selectable PCx vs. PCy, % variance, 95% confidence ellipses, color by primary factor + shape by batch/sex, non-overlapping sample labels, paired Scree plot + factor-vs-PC ANOVA $P$-value table |
| 2 | **MA-Plot** | Phase 1 | $\log_{10}(\text{baseMean})$ vs. shrunken (default) or raw `log2FC`, high-speed canvas background for >15k NS points, colored Up/Down with white halo, $y=0$ & $\pm\text{LFC}$ guides, collision-free italicized gene labels |
| 3 | **Volcano Plot (+ Regulon Overlay in P2)** | Phase 1 (+ P2) | Oriented `log2FC` (symmetric auto-x, raw/shrunk toggle) vs. $-\log_{10}(\text{FDR})$ (safe zero-floor), dashed thresholds, Up/Down/NS count badges, deterministic repulsion + leader lines (`Significant` / `Top-N` by FDR, LFC, or $\pi$-score / `Custom` / P2 `TF Regulon Targets`) |
| 4 | **Clustered DEG & Sample Distance Heatmaps** | Phase 1 | Live from DESeq2 (live FDR/LFC & Top-N by FDR/LFC/$\pi$-score) or `DEG_Heatmap_Data.csv`; row Z-score (`ddof=1`, R `scale()` parity) clipped `[-vlim, +vlim]`, selectable linkage (`average`/`ward`/`complete`/`single`) & distance (`euclidean`/`correlation`/`cityblock`/`cosine`), dendrograms, top condition/batch bars, italicized gene labels |
| 5 | **GSEA Summary Dotplot (+ Redundancy Toggle in P2)** | Phase 1 (+ P2) | Top $N$ significant sets (`Both`/`Pos`/`Neg`), x = NES with zero line, fill = $-\log_{10}(q)$ clipped `qmax`, bubble area = set size with **constant edge-to-edge gap size legend box**, humanized wrapped names, P2 1-click **"Collapse Redundant Pathways (>50% Jaccard)"** |
| 6 | **GSEA Mountain / Enrichment Plot** | Phase 1 | 3-panel layout (running ES curve + hit barcode + ranked metric gradient); Single-Pathway mode (NES, $P$, FDR $q$, leading-edge peak, **non-overlapping leading-edge gene callouts along curve**) + Multi-Pathway overlay (up to 6 stacked colored barcodes) |
| 7 | **Single/Multi-Gene Expression Beeswarm + Housekeeping Plot** | Phase 1 (Gene) + Phase 2 (HK) | VST / normalized counts / TPM across groups; translucent bars/violins + deterministic `ggbeeswarm` sample points + Mean ± SEM/SD + exact DESeq2 `padj` brackets; P2 Housekeeping CV% vs. $|\log_2\text{FC}|$ comparison plot |
| 8 | **Dataset Health & QC Panels** | Phase 2 (+ P3 MultiQC) | Sex concordance (`XIST` vs. Y-chr), Contamination stacked barplot (`MT%`, `rRNA%`, `HBA/HBB%`, top-5 genes), Variance Partitioning bar/violin, Library Size, Dispersion-Mean curve, Cook's Distance boxplot, $P$-value histogram, P3 Salmon mapping % & embedded `multiqc_report.html` |
| 9 | **Multi-Contrast 4-Quadrant Fold-Change Scatter** | Phase 2 | `log2FC` Contrast A vs. Contrast B, colored Shared Up / Shared Down / Rescued-Opposite / Contrast-Specific, Pearson $r$, quadrant counts, collision-free labels on rescued/concordant genes |
| 10 | **EnrichmentMap Network, `cnetplot` & ORA Dot/Barplot** | Phase 2 | Leading-edge Jaccard overlap pathway network grouped by Biological Themes, Gene–Pathway hub `cnetplot`, and Up/Down/All DEG hypergeometric ORA dot/barplot |
| 11 | **Upstream TF & Signaling Activity + Cell-Type Shift Plots** | Phase 2 | Signed diverging lollipop plots for top active/repressed TFs (click TF → highlights regulon targets on Volcano), 14 canonical signaling pathway scores, and Cell-Type signature shift dotplot/heatmap |
| 12 | **Venn / UpSet & Multi-Panel Layout Composer** | Phase 2 | 2–6 contrast overlap diagrams with clickable gene export + drag-and-arrange live-linked Multi-Panel Layout Canvas at exact journal mm widths with `a, b, c` / `A, B, C` tags |

---

## 4. Native Scientific Desktop UI Architecture

- **Window & Visual Chrome:** `100vw × 100vh` native desktop shell (zero outer page scroll, system UI `12px`, neutral scientific chrome `#F3F4F6`/`#E5E7EB`, crisp `1px solid #C6C6C6` borders, zero rounded SaaS marketing cards; dark/light chrome switch while figures remain pure white canvas).
- **Welcome & Project Hub:** 3 direct entry cards (Raw FASTQs / Counts & `quant.sf` / iDEP & DE Results), recent `.seqanalyst` files, Environment Doctor pill (Phase 3), and 1-click **"Load Bundled Demo RNA-seq Dataset"**.
- **Top Bar:** Native Menu Bar (`26px`) + Contextual Ribbon (`52px`) + Guided 4-Step Progress Bar (`1. Data & Health → 2. Differential Expression → 3. Pathways & Mechanisms → 4. Figures & Submission`).
- **Left Navigator (`235px`):** Structured workspace tree + collapsible **Live Contrast & Guardrail Footer** always showing active contrast orientation (*"Positive log₂FC / NES = higher in [Treatment] than in [Control]"*) and active warnings.
- **Automatic Plain-English Insight Banner:** 3–4 clickable deterministic findings pinned at the top of each core tab linking straight to the backing plot or action.
- **Live-Link Store & `.seqanalyst` Bundle:** JSON/ZIP workspace storing sample design, exclusion flags, contrast definitions, fit mode, thresholds, cached results, figure styling, multi-panel layouts, and provenance. Editing thresholds, flipping contrast sign, toggling Global vs. Pairwise, or excluding a sample propagates cleanly across all open views.

---

## 5. Bioinformatics, Statistical & Mechanistic Engine Specification

### 5.1 Data Ingestion, `tximport` Math & Hygiene (`io_parsers.py`)
- **`tximport`-Exact Python Engine:** Parses Salmon `quant.sf` (`Name`, `Length`, `EffectiveLength`, `TPM`, `NumReads`) + GTF (with size+mtime-keyed cached `tx2gene` and GENCODE `|` header stripping) computing:
  - Raw gene counts $\sum_{t \in g} \text{NumReads}_t$, gene TPM $\sum_{t \in g} \text{TPM}_t$, abundance-weighted average transcript length matrix (`length`), `scaledTPM`, and `lengthScaledTPM` (matching Bioconductor `tximport` within floating-point precision $< 10^{-6}$).
- **Ensembl ID Hygiene:** Strip `.N` version suffixes (`ENSG00000000003.16` → `ENSG00000000003`) while **explicitly preserving `_PAR_Y`** (`ENSG00000182378.14_PAR_Y` → `ENSG00000182378_PAR_Y`). Collapse colliding duplicate IDs by summing counts at full floating-point precision.
- **Offline Gene Annotation DB (`backend/assets/knowledge/`):** Bundled compact SQLite/gzipped lookup tables for Human (GRCh38), Mouse (GRCm39), Rat, and Zebrafish mapping `ensembl_id ↔ symbol ↔ entrez_id`, `biotype`, short `description`, and functional class tags (`TF`, `Kinase`, `Secreted`, `SurfaceReceptor`, `MetabolicEnzyme`).
- **Auto-Detecting Importers:** Automatically recognize and validate:
  - Salmon `quant.sf` folders, `nf-core/rnaseq` merged count/TPM TSVs, SalmonFlow `merged_lengthScaledTPM.csv` + `salmonflow_idep_counts_*.csv` + `salmonflow_idep_design_*.csv`, iDEP / patched `idepGolem` (`Results_full_DESeq2.csv`, `DE_matrix.csv`, `DEG_Heatmap_Data.csv`), generic count CSV/TSV/XLSX, and custom `.gmt` / `.gmt.gz`.
- **Automatic Contrast Direction Verifier:** When loading external DE tables with per-sample expression columns, correlate `log2FC` against `(mean_treatment - mean_control)` to verify sign orientation (reporting confidence score and offering 1-click flip so positive ALWAYS means higher in Treatment).

### 5.2 Hybrid Differential Expression (`deseq_runner.py`)
- **Default Offline Engine (`PyDESeq2`):**
  - Supports **Global Fit Mode** (one model across all samples, shared size factors & dispersion; multi-factor designs `~ Batch + Condition`, blocking factors, interaction terms) AND **Pairwise Fit Mode** (one independent model per contrast using strictly the two groups compared, preventing high-variance unrelated groups from inflating dispersion), exposing live **Fit Mode Summary** (samples included + genes tested per contrast).
  - Always preserves full columns: `gene_id`, `symbol`, `baseMean`, `log2FoldChange` (raw), `log2FoldChange_shrunk` (MAP shrinkage via `lfc_shrink`), `lfcSE`, `stat` (Wald statistic), `pvalue`, `padj`, plus Cook's distance max and dispersion diagnostics.
  - Supports **Threshold-based Wald Test** (`lfcThreshold`), **Independent Filtering** toggle, and **Leave-One-Out Outlier Fragility Scoring** (flags top DEGs whose significance breaks when any single replicate is dropped).
- **Optional R/Bioconductor Bridge (Phase 3):** Auto-detects local R or the `seqanalyst-pipeline` container to optionally run exact Bioconductor `DESeq2` (`DESeqDataSetFromTximport` / `apeglm`) + `fgsea`, returning the exact same canonical schema.

### 5.3 Validated `fgsea`-Equivalent Preranked GSEA & Pathway Suite (`gsea_engine.py`)
- **Ranking:** Ranks all tested genes (strictly oriented Treatment vs. Control) by **DESeq2 Wald `stat`** by default (switchable to `log2FC` or signed $-\log_{10} p$), explicitly recording the ranking metric in UI, Methods text, and `provenance.json`.
- **Validated Engine (`gseapy` BSD-3 Preferred + Exact Running-ES Coordinates):** Prefer wrapping peer-reviewed **`gseapy`** (`gseapy.prerank`, BSD-3, Fang et al., *Bioinformatics* 2023) or validated permissive open-source `fgsea`-equivalent multilevel splitting implementations (weighted Kolmogorov-Smirnov running ES $p=1$, true **NES** normalized separately against positive/negative mean ES of `1,000–10,000` size-matched permutations, adaptive multilevel splitting for extreme $P$-values matching `fgsea` within median $|\Delta\text{NES}| \le 0.02$ and $\log_{10} p$ correlation $r \ge 0.99$, Benjamini-Hochberg FDR, deterministic RNG seed, leading-edge gene extraction, and exact running-ES curve coordinates for Mountain plots).
- **Bundled MSigDB v2026.1 (CC BY 4.0):** Human (`Hallmark`, `GO BP/CC/MF`, `Reactome`, `KEGG MEDICUS`) and Mouse (`Hallmark`, `GO BP/CC/MF`, `Reactome`) + custom `.gmt` upload.
- **Pathway Name Humanizer:** Converts MSigDB identifiers (`HALLMARK_TNFA_SIGNALING_VIA_NFKB` → `TNFα signaling via NF-κB`) preserving biological acronyms (`MHC`, `ATP`, `DNA`, `RNA`, `MAPK`, `NF-κB`, `TNFα`, `TGF-β`, `IL-2`, `IL-6`, `PI3K`, `mTORC1`, `G2/M`, `Ca²⁺`, etc.).
- **Redundancy Collapse & ORA (Phase 2):** Computes pairwise **leading-edge Jaccard similarity** across significant pathways, clusters sets exceeding user threshold (default `0.50`) into **Biological Themes** selecting the lowest-FDR representative, exports EnrichmentMap node/edge tables & `cnetplot` bipartite edges, plus exact Fisher/hypergeometric ORA (`scipy.stats.hypergeom` / `gseapy`) on Up/Down/All DEGs.

### 5.4 Dataset Health Scorecard, Mechanisms & Wet-Lab Modules (Phase 2)
- **Health Scorecard (`health_qc.py`):**
  - Sex inference (`XIST` vs. Y-chr `DDX3Y/UTY/KDM5D/RPS4Y1` and mouse orthologs `Xist/Ddx3y/Uty/Kdm5d/Eif2s3y`), contamination % (`MT-`/`mt-`, rRNA, `HBA`/`HBB`, top-5 genes), linear-model variance partitioning ($R^2$ by Condition/Batch/Sex/Residual via `statsmodels` / OLS), and design-matrix rank/confounding checks.
- **Mechanisms (`mechanisms.py`):**
  - Prefer **`decoupler`** (`decoupler.run_ulm`, BSD-3, Badia-i-Mompel et al., *Bioinformatics Advances* 2022 — excluding non-commercial `viper`) or parity-verified vectorized Univariate Linear Modeling (ULM) on the DESeq2 Wald `stat` vector against bundled curated Human/Mouse **signed TF regulons** (`CollecTRI`-style) and **14 canonical signaling pathways** (`PROGENy`-style: NFkB, TNFa, JAK-STAT, MAPK, PI3K, TGFb, Hypoxia, p53, WNT, VEGF, EGFR, Estrogen, Androgen, Trail).
  - Curated Human/Mouse **Cell-Type Composition** signature scoring (z-score / `gseapy.ssgsea` + optional `scipy.optimize.nnls` against user scRNA-seq reference) with plain-English tissue-infiltration alerts.
  - Fast signed correlation co-expression module detection (WGCNA-style module eigengenes & module-trait correlation heatmap).
- **Wet-Lab Validation & Housekeeping Checker (`validation.py`):**
  - Candidate Validation Shortlist scoring DEGs by replicate consistency (low within-group CV, non-fragile, low Cook's), expressibility (`baseMean ≥ 50` / `TPM ≥ 5`), pathway/regulon centrality, and functional class tags.
  - **Dataset-Specific RT-qPCR Housekeeping Stability Checker:** Evaluates `ACTB`, `GAPDH`, `RPLP0`, `HPRT1`, `TBP`, `B2M`, `PPIA`, `TFRC` (and mouse orthologs) inside the active dataset by CV% and `|log2FC|`/`padj`, flagging unstable controls and recommending the top invariant genes.

### 5.5 Planted-Ground-Truth Bundled Demo Dataset (`backend/assets/demo/`)
Every phase validates against one realistic bundled 12-sample synthetic bulk RNA-seq dataset (Human symbols + Ensembl IDs with version suffixes + `_PAR_Y` test case; 3 groups: `Control`, `Stimulated`, `Stimulated_Drug` × 4 replicates; 2 batches `B1`/`B2`; balanced Male/Female samples; plus matching miniature `quant.sf` + `tx2gene` + iDEP CSV fixtures) with **explicitly planted signals**:
1. ~300 true DEGs in `Stimulated vs. Control` and a second contrast `Stimulated_Drug vs. Stimulated` containing both **shared** and **rescued (opposite-direction)** genes (validates 4-Quadrant plot & Global vs. Pairwise DESeq2).
2. Measurable **Batch** effect explaining ~20–30% of global variance (validates Variance Partitioning & `+ Batch` formula adjustment).
3. Clear **Male/Female sex markers** (`XIST` vs. `DDX3Y/UTY/KDM5D`) + known MT%/HBB baseline (validates Sex & Contamination Health Scorecard).
4. **Shifted `GAPDH`** (`log2FC ≈ +1.4, padj < 0.01`) alongside invariant **`RPLP0` and `HPRT1`** (`CV < 5%, padj > 0.7`) (validates RT-qPCR Housekeeping Checker).
5. One intentionally **1-sample outlier-driven DEG** (validates Cook's / Leave-One-Out fragility flag).
6. Planted **NF-κB / TNFα (`HALLMARK_TNFA_SIGNALING_VIA_NFKB`)** & **STAT3** regulon enrichment (validates multilevel GSEA, Jaccard redundancy collapse, and ULM TF/PROGENy activity).
7. Mild **Macrophage/Immune marker shift** in `Stimulated` (validates Cell-Type Infiltration alert).

### 5.6 Submission Deliverables & Reproducibility (`export_engine.py` & `cli.py`)
- **Phase 1:** 1-click **Nature/Cell Source Data (`.xlsx`)** per chart, deterministic **Methods / Results / Figure Legend** text, executable **R script** (`tximport` + `DESeq2` + `fgsea` + `ggplot2`/`ggpubr`/`ggsci`) & **Python script**, and `seqanalyst_provenance.json`.
- **Phase 2:** Multi-panel Layout Source Data `.xlsx`, publication-formatted **`Supplementary_Data_RNAseq.xlsx`**, **NCBI GEO Submission Prep Pack** (MD5 checksum table + GEO processed counts + pre-filled GEO metadata `.xlsx`), **Reviewer #2 Defense Card** + Data & Code Availability text, and headless **`seqanalyst batch`** CLI.
- **Phase 3:** Complete **Nextflow reproducibility bundle** (`samplesheet.csv`, `params.json`, `nextflow.config`, launch command) integrated into provenance & Methods writer.

---

## 6. Upstream Nextflow DSL2 / `nf-core/rnaseq` Engine (Phase 3)

- **Mode 1 — `SeqAnalyst Fast-Track` (`pipeline/main.nf` + `pipeline/modules/`):**
  - Nextflow DSL2 pipeline: `FastQC 0.12.1` → `fastp 1.3.6` (auto PE adapter detection, quality trimming) → `Salmon 2.11.0` (selective alignment or `--sketch`, `--gcBias`, `--seqBias`, deterministic RAD quant, `-l A` or manual strandness, `-k 31`, `--numBootstraps`, `--minScoreFraction`, `--ramLimit`, `sshash` v3 / decoy-aware index) → `tximport` (with cached `tx2gene` keyed on GTF size+mtime & GENCODE `|` header auto-detection) → `MultiQC`.
  - Accompanied by pinned reproducible `docker/Dockerfile`.
- **Mode 2 — `nf-core/rnaseq` v3 Standard Mode (`pipeline/nfcore/`):**
  - Generates validated `samplesheet.csv` (`sample,fastq_1,fastq_2,strandedness`), `params.json`, and `nextflow.config` (`-profile docker|podman|singularity|apptainer|conda`), executes `nextflow run nf-core/rnaseq ... -resume`, parses `pipeline_info/execution_trace.txt`, and directly imports Salmon/STAR-Salmon count/TPM matrices + `multiqc_report.html`.
- **Environment Doctor, Cross-Platform Runner & Resource Planner (`src/main/pipeline/`):**
  - Auto-detects Docker Desktop, Podman, Singularity, Apptainer, Conda/Mamba, Nextflow, R, and WSL2; transparently translates Windows `C:\...` ↔ `/mnt/c/...` paths for WSL2 Nextflow; falls back to direct Docker container execution if Docker is available without local Nextflow.
  - Smart per-tool thread/RAM budget: `FastQC` (`min(n_files, budget)` + JVM heap guard `memory × threads` ≥ 250 MB/file), `fastp` (`min(8, budget)`), `Salmon` (full CPU budget), overlapping FastQC with Salmon, writing live `cpu_usage.csv` & `run_summary.log`.
  - Reference Genome Manager: local FASTA/GTF/index picker + 1-click guided downloader for official Ensembl/GENCODE Human (GRCh38) and Mouse (GRCm39) + index builder + FASTQ MD5 checksum generator for GEO.

---

## 7. Multiplatform Packaging & Anti-Blockage Rules

- **Embedded Offline Analytics Engine:** Frozen via **PyInstaller `--onedir`** (`backend/pyinstaller.spec`, explicitly including `collect_submodules` / `collect_data_files` for `pydeseq2`, `gseapy`, `decoupler`, `scipy`, `statsmodels`, and `sklearn`) into `resources/backend/seqanalyst-engine/` (NEVER `--onefile`, avoiding slow extraction and Defender false positives) and bundled via Electron `extraResources`. Spawns on an ephemeral `127.0.0.1` loopback port with a random per-session Bearer token, splash-screen health wait, and guaranteed process-tree termination on exit.
- **Windows Anti-Blockage (`electron-builder.yml`):**
  - `win.signAndEditExecutable: false`
  - `npmRebuild: false` (zero native Node C++ modules)
  - NSIS two-click installer (`SeqAnalyst-Setup-1.0.0.exe`), Desktop & Start Menu shortcuts, `.seqanalyst` file association.
- **Multiplatform Targets & CI/CD (`.github/workflows/`):**
  - Windows NSIS `.exe` (built & smoke-tested locally on Windows during Phase 1 & Phase 3).
  - macOS Universal `.dmg` (`arm64` + `x64`) & Linux `.AppImage` + `.deb` configured in `electron-builder.yml` and automated via GitHub Actions matrix workflows (`ci-test.yml`, `build-windows.yml`, `build-macos.yml`, `build-linux.yml`).

---

## 8. Three-Phase Execution Roadmap & Gates

1. **Phase 1 (`docs/prompts/PHASE_1_PROMPT.md`) — Core Offline RNA-seq App, Core 6 Publication Charts & Verified `.exe` Shell:**
   - Locks contracts, builds the full PyInstaller-frozen offline backend (`tximport`, `_PAR_Y` hygiene, Global & Pairwise `PyDESeq2`, validated multilevel GSEA + MSigDB v2026.1, contrast-sign verifier, Demo Dataset), native desktop shell, Core 6 *Nature*/*Cell* charts + Gene Beeswarm, core Paper-Submission exports, and delivers a verified working `SeqAnalyst-Setup-1.0.0.exe`.
2. **Phase 2 (`docs/prompts/PHASE_2_PROMPT.md`) — Biological Insight Superpowers, Health Scorecard, Wet-Lab Shortlist, Layouts & GEO Pack:**
   - Adds Dataset Health Scorecard (Sex, Contamination, Variance Partitioning, LOO Fragility), Upstream TF/PROGENy Activity + Volcano Regulon Overlay, GSEA Jaccard Redundancy Collapse + EnrichmentMap/`cnetplot` + ORA, Cell-Type Composition, WGCNA modules, Wet-Lab Shortlist + RT-qPCR Housekeeping Stability Checker, 4-Quadrant & Venn/UpSet plots, Multi-Panel Layout Composer, `Supplementary_Data_RNAseq.xlsx` + NCBI GEO Submission Pack, Reviewer #2 Defense Card, and `seqanalyst batch` CLI—proving every planted ground-truth signal in automated tests and live visual audits.
3. **Phase 3 (`docs/prompts/PHASE_3_PROMPT.md`) — Dual-Mode Nextflow DSL2 / `nf-core/rnaseq` Upstream Engine, Reference Manager & Multiplatform CI/CD Release:**
   - Adds `SalmonFlow-DSL2`, `nf-core/rnaseq` v3 launcher/importer, `docker/Dockerfile`, WSL2/Docker/Podman/Apptainer/Conda Environment Doctor, smart Resource Planner + live CPU/RAM telemetry + MultiQC viewer, Reference Genome Manager, optional R/Bioconductor bridge, multiplatform GitHub Actions CI/CD, and final release build & smoke verification of `SeqAnalyst-Setup-1.0.0.exe`.
