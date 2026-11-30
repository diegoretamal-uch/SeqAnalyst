# SeqAnalyst

**SeqAnalyst v1.0.0** is an offline-first, MIT-licensed desktop bulk RNA-seq workbench and publication figure studio built with Electron, React, TypeScript, and a frozen Python analytics sidecar (`PyDESeq2`, `GSEApy`, `decoupler`). It pairs zero-setup offline differential expression, multilevel GSEA (MSigDB v2026.1), Dataset Health QC, TF/PROGENy mechanistic scoring, and Nature/Cell/Science vector figure export with an optional Dual-Mode Nextflow DSL2 / `nf-core/rnaseq` upstream raw-FASTQ pipeline and optional Bioconductor R Bridge.

All bundled source code, fonts, gene sets, and offline knowledge tables comply strictly with permissive open-source licenses (`MIT`, `BSD-2/3-Clause`, `Apache-2.0`, `CC0`, `CC BY 4.0`, `SIL OFL 1.1`) with zero bundled `CC BY-NC` or `GPL`/`AGPL` source code.

---

## Multiplatform Installation

All desktop packages bundle the frozen PyInstaller `--onedir` analytics sidecar (`seqanalyst-engine`), Liberation Sans fonts, MSigDB v2026.1 gene sets, offline GRCh38/GRCm39 knowledge tables, and `pipeline/` + `docker/` templates—so **Mode A (Count Matrix / `quant.sf` / iDEP)** works **100% offline** with no Python, R, or Docker installation required.

### Windows (`x64`)
1. Download `SeqAnalyst-Setup-1.0.0.exe` (NSIS installer).
2. Double-click the installer to install with Desktop/Start Menu shortcuts and `.seqanalyst` workspace file associations (community builds are unsigned via `signAndEditExecutable: false`).

### macOS (`arm64` Apple Silicon & `x64` Intel)
1. Download the native disk image matching your Mac architecture from CI/Releases:
   - Apple Silicon (`M1`/`M2`/`M3`/`M4`): `SeqAnalyst-1.0.0-arm64.dmg`
   - Intel (`x64`): `SeqAnalyst-1.0.0.dmg`
2. Open the `.dmg` and drag `SeqAnalyst.app` into `/Applications`.
3. If macOS Gatekeeper warns on an unsigned community build, right-click `SeqAnalyst.app` → **Open**, or run:
   ```bash
   xattr -cr /Applications/SeqAnalyst.app
   ```

### Linux (`x64`)
- **AppImage:**
  ```bash
  chmod +x SeqAnalyst-1.0.0.AppImage
  ./SeqAnalyst-1.0.0.AppImage
  ```
- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo apt install ./seqanalyst_1.0.0_amd64.deb
  ```

---

## Quick Start

### Mode A: Offline Count Matrix / `quant.sf` / iDEP Mode (Zero External Tools)
1. Launch **SeqAnalyst** and select **Load Bundled Demo RNA-seq Dataset** (or choose **Import Counts / `quant.sf`** / **Import Pre-Computed DE Results** from the Welcome Hub).
   - Supports generic count matrices (`.csv`, `.tsv`, `.xlsx`), Salmon `quant.sf` folders + GTF (`tximport`), `nf-core/rnaseq` merged gene count/TPM TSVs, `SalmonFlow` `merged_lengthScaledTPM.csv`, and pre-computed DESeq2 / iDEP DE tables.
2. **Data & Health Check:** Inspect sample design, sex-marker concordance, contamination screening, and variance partitioning in the Dataset Health Scorecard.
3. **Differential Expression:** Run offline `PyDESeq2` (Global or Pairwise fit modes) with Leave-One-Out fragility checks, or toggle the **Optional Bioconductor R Bridge** (`DESeq2` + `apeglm` + `fgsea`) when local R or the `seqanalyst-pipeline` container is present.
4. **Pathways & Mechanisms:** Run Wald-`stat` multilevel GSEA against MSigDB v2026.1 with Jaccard theme collapse, `decoupler` ULM transcription-factor (CollecTRI) & signaling (PROGENy) activity scoring, cell-type deconvolution checks, and RT-qPCR housekeeping stability ranking.
5. **Figures & Submission:** Compose multi-panel figures and export pure SVG, PDF, 600–1200 DPI PNG/TIFF, `Supplementary_Data_RNAseq.xlsx`, NCBI GEO Submission Pack (with FASTQ MD5s), Deterministic Methods text, Reviewer #2 Defense Card, and reproducible R/Python/Nextflow scripts.

### Mode B: Raw FASTQ Nextflow / Docker Mode (Entry Point A)
1. **Preflight with Environment Doctor:** Select **Run Raw FASTQ Pipeline** from the Welcome Hub. Environment Doctor automatically probes **Docker Desktop**, **Podman**, **Singularity/Apptainer**, **Conda/Mamba**, **Nextflow**, **Java**, **R/Bioconductor**, and **Windows WSL2**.
   - On Windows, SeqAnalyst automatically performs bidirectional **WSL2 path translation** (`C:\...` ↔ `/mnt/c/...`) when running Nextflow inside WSL2, and provides a **Direct Docker fallback** when Docker Desktop is available without local Nextflow.
2. **Build the Optional Pipeline Container (if using Docker):**
   ```bash
   docker build -t seqanalyst-pipeline ./docker
   ```
   *(In packaged desktop installs, `docker/Dockerfile` and `pipeline/` are bundled inside the app's `resources/` directory.)*
3. **Stage FASTQs & Reference Genomes:** Drag-and-drop raw FASTQ files for automatic `_R1`/`_R2` or `_1`/`_2` paired-end/single-end pairing, strandedness/condition/batch assignment, and streaming MD5 calculation (automatically carried into the NCBI GEO Pack). Pick local FASTA/GTF/Salmon index paths or use the Reference Genome Manager to fetch official Human (`GRCh38`) or Mouse (`GRCm39`) bundles with checksum verification.
4. **Choose Upstream Pipeline Mode & Run:**
   - **SeqAnalyst Fast-Track (`SalmonFlow-DSL2`):** `FastQC 0.12.1` → `fastp 1.3.6` → `Salmon 2.11.0` (selective alignment or `--sketch`, `--gcBias`, `--seqBias`, decoy-aware `sshash`) → `tximport` (size+mtime cached `tx2gene`, `_PAR_Y`-safe) → `MultiQC`. Smart Resource Planner enforces the FastQC 250 MB/file JVM heap floor and `fastp` 8-thread cap while streaming live CPU/RAM telemetry (`cpu_usage.csv`), 1-click **Resume (`-resume`)**, and safe **Cancel**.
   - **`nf-core/rnaseq` v3 Standard Mode:** Generates `nf-core/rnaseq` v3 `samplesheet.csv`, `params.json`, and `nextflow.config` (`-profile docker|podman|singularity|apptainer|conda`), parses `pipeline_info/execution_trace.txt`, and hands off merged counts, `quant.sf`, and the embedded MultiQC HTML report directly into Dataset Health & DESeq2.

---

## Headless Batch CLI (`seqanalyst batch`)

When installed via Python (`backend/.venv`) or using the frozen `seqanalyst-engine` binary (`resources/backend/seqanalyst-engine/seqanalyst-engine`), you can run the full offline analytics and figure pipeline headlessly:

```bash
seqanalyst batch \
  --counts backend/assets/demo/demo_counts.csv \
  --design backend/assets/demo/demo_metadata.csv \
  --contrast "Stimulated:Control" \
  --species human \
  --design-formula "~ batch + condition" \
  --fit-mode global \
  --collections human_hallmark human_reactome \
  --rank stat \
  --formats svg pdf png \
  --dpi 600 \
  --width-mm 120 \
  --height-mm 90 \
  --out ./batch_output
```

Key CLI subcommands and options:
- `seqanalyst serve --host 127.0.0.1 --port 8765 --token <TOKEN> --assets-dir <DIR>` — Launch the loopback FastAPI analytics server directly (`python -m seqanalyst_engine.cli serve ...` or `seqanalyst-engine [serve] ...`).
- `seqanalyst batch` inputs: `--counts` (+ `--design`) or `--de` (pre-computed DE table); `--contrast "Treatment:Control"` (or `--treatment` + `--control`).
- Model & GSEA flags: `--species {human,mouse,rat,zebrafish}`, `--design-formula`, `--fit-mode {global,pairwise}`, `--alpha`, `--lfc-cutoff`, `--collections` (Human/Mouse MSigDB IDs such as `human_hallmark`, `human_go_bp`, `human_reactome`, `mouse_hallmark`, or custom `.gmt` paths for Rat/Zebrafish), `--rank {stat,lfc,wald_stat,log2fc}`, `--seed`, `--engine {pydeseq2,bioconductor_r}`, `--r-runtime {auto,local,docker}`, `--r-docker-image`.
- Output flags: `--out <DIR>` (required), `--formats {svg,pdf,png}`, `--dpi {300,600,1200}`, `--width-mm`, `--height-mm`, `--assets-dir`. Outputs `figures/`, `tables/`, `Supplementary_Data_RNAseq.xlsx`, and `provenance.json`.

---

## Development, Testing & Building From Source

### Prerequisites
- **Node.js 20+** and `npm`
- **Python 3.12** (3.11+ supported) with a project virtualenv at `backend/.venv`:
  ```bash
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -e "backend[dev]"
  ```
  *(On Windows PowerShell: `py -3.12 -m venv backend\.venv` then `backend\.venv\Scripts\pip.exe install -e "backend[dev]"`.)*

### Common Commands
| Command | Purpose |
|---|---|
| `npm install` | Install Electron, React, Vite, Vitest, and Playwright dependencies |
| `npm run dev` | Start Electron + Vite development workbench with hot reload |
| `npm run typecheck` | Run TypeScript checks (`tsconfig.node.json` & `tsconfig.web.json`) |
| `npm run test:frontend` | Run frontend unit and SVG chart tests (`vitest run tests/frontend`) |
| `npm run test:backend` | Run backend pytest suite on POSIX (`backend/.venv/bin/pytest tests/backend`; on Windows: `backend\.venv\Scripts\pytest.exe tests\backend`) |
| `npm run test:e2e` | Run Playwright end-to-end tests (`playwright test tests/e2e`) |
| `npm run build:sidecar` | Freeze PyInstaller `--onedir` sidecar into `resources/backend/seqanalyst-engine/` on Linux/macOS |
| `.\scripts\build_sidecar.ps1` | Freeze PyInstaller `--onedir` sidecar on Windows PowerShell (or `node scripts/build-sidecar.mjs`) |
| `npm run build` | Build Electron main, preload, and renderer bundles (`electron-vite build`) |
| `npm run build:linux` | Build Linux `.AppImage`, `.deb`, and `linux-unpacked` into `release/` |
| `npm run build:win` | Build Windows NSIS `release/SeqAnalyst-Setup-1.0.0.exe` |
| `npm run build && npx electron-builder --mac dmg --config electron-builder.yml --arm64` | Build single-arch Apple Silicon macOS `.dmg` into `release/` (use `--x64` on Intel Macs; `npm run build:mac` omits `dmg` and builds both `x64` + `arm64` targets from `electron-builder.yml`) |

---

## License, Third-Party Attributions & Citations

- **License:** SeqAnalyst is licensed under the **MIT License** (`LICENSE`).
- **Third-Party Notices:** See `THIRD_PARTY_NOTICES.txt`, `backend/assets/genesets/NOTICE.txt` (MSigDB v2026.1, CC BY 4.0), `backend/assets/knowledge/CITATIONS.txt` (HGNC, NCBI Entrez, MGI, CollecTRI, PROGENy, CellMarker, PanglaoDB, decoupler), and `assets/fonts/LICENSE-OFL.txt` (Liberation Sans, SIL OFL 1.1).
- **External Tools Disclaimer:** `Nextflow`, `FastQC`, `fastp`, `Salmon`, `MultiQC`, and `R`/`Bioconductor` (`tximport`, `txdbmaker`, `DESeq2`, `apeglm`, `fgsea`) are **not bundled** inside SeqAnalyst's MIT source code or PyInstaller sidecar; they are optionally invoked at arm's length when users run Raw FASTQ Mode or the Optional Bioconductor R Bridge.

### Key Scientific Citations
If you publish analyses or figures produced with SeqAnalyst, please cite the relevant underlying methods:
- **PyDESeq2:** Muzellec et al., *Bioinformatics* (2023)
- **GSEApy / MSigDB:** Fang et al., *Bioinformatics* (2023); Subramanian et al., *PNAS* (2005); Liberzon et al., *Cell Systems* (2015)
- **decoupler / CollecTRI / PROGENy:** Badia-i-Mompel et al., *Bioinformatics Advances* (2022); Müller-Dott et al., *Nucleic Acids Research* (2023); Schubert et al., *Nature Communications* (2018)
- **Upstream Pipeline & R Bridge (when used):** `nf-core/rnaseq` (Ewels et al., *Nature Biotechnology* 2020), `Nextflow` (Di Tommaso et al., *Nature Biotechnology* 2017), `Salmon` (Patro et al., *Nature Methods* 2017), `fastp` (Chen et al., *Bioinformatics* 2018), `MultiQC` (Ewels et al., *Bioinformatics* 2016), `tximport` (Soneson et al., *F1000Research* 2015), `DESeq2` (Love et al., *Genome Biology* 2014), `apeglm` (Zhu et al., *Bioinformatics* 2019), `fgsea` (Korotkevich et al., *bioRxiv* 2021).
