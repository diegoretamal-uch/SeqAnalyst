import { _electron as electron, ElectronApplication, expect, Locator, Page, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '../..');
const PACKAGED_APP = path.join(REPO_ROOT, 'release', 'linux-unpacked', 'seqanalyst');
const DEV_MAIN_ENTRY = path.join(REPO_ROOT, 'out', 'main', 'index.js');

async function launchSeqAnalyst(): Promise<ElectronApplication> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    PATH: '/usr/bin:/bin',
    PLAYWRIGHT_TEST: '1',
  };
  delete env.ELECTRON_RENDERER_URL;
  delete env.SEQANALYST_SIDECAR_BIN;

  if (process.env.SEQANALYST_E2E_DEV === '1') {
    expect(fs.existsSync(DEV_MAIN_ENTRY)).toBe(true);
    return electron.launch({ args: [DEV_MAIN_ENTRY], env });
  }
  expect(fs.existsSync(PACKAGED_APP)).toBe(true);
  return electron.launch({ executablePath: PACKAGED_APP, env });
}

async function getMainWorkbenchWindow(electronApp: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    for (const win of electronApp.windows()) {
      try {
        const url = win.url();
        if (url.startsWith('data:')) continue;
        const count = await win.locator('[data-testid="load-demo-btn"]').count();
        if (count > 0) return win;
      } catch {
        // window may still be navigating
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for SeqAnalyst main workbench window.');
}

async function waitForBusyIdle(page: Page, timeoutMs = 90_000): Promise<void> {
  await expect(page.locator('[data-testid="busy-banner"]')).toHaveCount(0, {
    timeout: timeoutMs,
  });
}

async function stubDialogs(electronApp: ElectronApplication, targetDir: string): Promise<void> {
  await electronApp.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [dir],
    });
    dialog.showSaveDialog = async (_winOrOpts: unknown, maybeOpts?: unknown) => {
      const opts = (maybeOpts ?? _winOrOpts ?? {}) as { defaultPath?: string };
      const rawName = String(opts.defaultPath || 'seqanalyst_export.out');
      const fname = rawName.split(/[/\\]/).pop() || 'seqanalyst_export.out';
      const sep = dir.endsWith('/') ? '' : '/';
      return {
        canceled: false,
        filePath: `${dir}${sep}${fname}`,
      };
    };
  }, targetDir);
}

async function assertCrispSvg(svg: Locator, label: string): Promise<void> {
  await expect(svg).toBeVisible({ timeout: 25_000 });
  const box = await svg.boundingBox();
  expect(box, `${label}: SVG boundingBox must exist`).not.toBeNull();
  expect(box!.width, `${label}: SVG width must be > 80px`).toBeGreaterThan(80);
  expect(box!.height, `${label}: SVG height must be > 60px`).toBeGreaterThan(60);

  const textCount = await svg.evaluate((el) => {
    const nodes = Array.from(el.querySelectorAll('text'));
    return nodes.filter((n) => (n.textContent ?? '').trim().length > 0).length;
  });
  expect(textCount, `${label}: SVG must render visible <text> labels`).toBeGreaterThan(0);
}

function createSyntheticCompletedMode1Run(runDir: string): string {
  const demoQuantRoot = path.join(REPO_ROOT, 'backend', 'assets', 'demo', 'quant_sf');
  const gtfSrc = path.join(demoQuantRoot, 'demo.gtf');
  const gtfDst = path.join(runDir, 'demo.gtf');
  fs.mkdirSync(runDir, { recursive: true });
  fs.copyFileSync(gtfSrc, gtfDst);

  const sampleConfigs = [
    { sid: 'Ctrl_1', pct: 86.4, processed: 12_000_000, mapped: 10_368_000, raw: 12_400_000, trimmed: 12_000_000 },
    { sid: 'Ctrl_2', pct: 82.1, processed: 11_000_000, mapped: 9_031_000, raw: 11_300_000, trimmed: 11_000_000 },
    { sid: 'Stim_1', pct: 64.5, processed: 10_000_000, mapped: 6_450_000, raw: 10_500_000, trimmed: 10_000_000 },
    { sid: 'Stim_2', pct: 88.2, processed: 13_000_000, mapped: 11_466_000, raw: 13_300_000, trimmed: 13_000_000 },
  ];

  fs.mkdirSync(path.join(runDir, 'fastp'), { recursive: true });
  for (const s of sampleConfigs) {
    const qOut = path.join(runDir, 'salmon', s.sid);
    fs.mkdirSync(path.join(qOut, 'aux_info'), { recursive: true });
    fs.copyFileSync(path.join(demoQuantRoot, s.sid, 'quant.sf'), path.join(qOut, 'quant.sf'));
    fs.writeFileSync(
      path.join(qOut, 'aux_info', 'meta_info.json'),
      JSON.stringify({
        salmon_version: '2.11.0',
        num_processed: s.processed,
        num_mapped: s.mapped,
        percent_mapped: s.pct,
        num_decoy_fragments: 125_000,
        library_types: ['ISR'],
        gc_bias_correct: true,
        seq_bias_correct: true,
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(runDir, 'fastp', `${s.sid}.fastp.json`),
      JSON.stringify({
        fastp_version: '1.3.6',
        summary: {
          fastp_version: '1.3.6',
          before_filtering: { total_reads: s.raw },
          after_filtering: { total_reads: s.trimmed },
        },
      }),
      'utf8'
    );
  }

  fs.mkdirSync(path.join(runDir, 'pipeline_info'), { recursive: true });
  fs.writeFileSync(
    path.join(runDir, 'pipeline_info', 'execution_trace.txt'),
    [
      'task_id\thash\tnative_id\tname\tstatus\texit\tsubmit\tduration\trealtime\t%cpu\tpeak_rss\tpeak_vmem',
      '1\taa/111111\t101\tSALMON_QUANT (Ctrl_1)\tCOMPLETED\t0\t2026-11-25 00:00:00\t45s\t44s\t380%\t1.8 GB\t2.4 GB',
      '2\tbb/222222\t102\tMULTIQC\tCOMPLETED\t0\t2026-11-25 00:01:00\t8s\t7s\t100%\t256 MB\t512 MB',
    ].join('\n') + '\n',
    'utf8'
  );

  fs.mkdirSync(path.join(runDir, 'multiqc'), { recursive: true });
  fs.writeFileSync(
    path.join(runDir, 'multiqc', 'multiqc_report.html'),
    '<!doctype html><html><head><title>MultiQC Report</title></head><body><h1>MultiQC</h1><p>FastQC, fastp, and Salmon 2.11.0 summary</p></body></html>',
    'utf8'
  );

  return gtfDst;
}

test.describe('SeqAnalyst Phase 3 Release End-to-End Verification', () => {
  test('Test 1: Entry Point A, FASTQ Auto-Pairer & MD5s, Config & Env Doctor, Dry-Run Simulation, Synthetic Run Import -> QC/Scorecard/Bundle/GEO', async () => {
    test.setTimeout(240_000);
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'seqanalyst_p3_t1_'));
    const fastqDir = path.join(tmpRoot, 'fastqs');
    const dryRunOutDir = path.join(tmpRoot, 'dryrun_out');
    const completedRunDir = path.join(tmpRoot, 'completed_run');
    const exportDir = path.join(tmpRoot, 'exports');
    fs.mkdirSync(fastqDir, { recursive: true });
    fs.mkdirSync(exportDir, { recursive: true });

    const fastqNames = [
      'Ctrl_1_R1.fastq.gz',
      'Ctrl_1_R2.fastq.gz',
      'Stim_1_R1.fastq.gz',
      'Stim_1_R2.fastq.gz',
    ];
    const fastqPaths = fastqNames.map((name) => {
      const fp = path.join(fastqDir, name);
      fs.writeFileSync(fp, `@SEQ_ID\nACGTACGT\n+\nIIIIIIII\n`, 'utf8');
      return fp;
    });

    const gtfPath = createSyntheticCompletedMode1Run(completedRunDir);

    const electronApp = await launchSeqAnalyst();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const page = await getMainWorkbenchWindow(electronApp);
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.locator('[data-testid="sidecar-health-badge"]')).toContainText(
        /Engine Ready \(11 MSigDB\)/,
        { timeout: 45_000 }
      );
      await stubDialogs(electronApp, exportDir);

      // 1. Welcome Hub Entry Point A & Environment Doctor pill
      await expect(page.locator('[data-testid="entry-point-a-card"]')).toBeVisible();
      const envPill = page.locator('[data-testid="env-doctor-pill"]');
      await expect(envPill).toBeVisible();
      await expect(envPill).not.toHaveText('Checking Runners...', { timeout: 20_000 });
      await expect(envPill).toContainText(/Ready|No Runner Detected/);

      await page.locator('[data-testid="launch-upstream-pipeline-btn"]').click();
      await expect(page.locator('[data-testid="upstream-pipeline-view"]')).toBeVisible();

      // 2. Tab 1: FASTQ Auto-Pairer & MD5s
      await page.locator('[data-testid="fastq-toggle-paste-btn"]').click();
      await page.locator('[data-testid="fastq-paste-textarea"]').fill(fastqPaths.join('\n'));
      await page.locator('[data-testid="fastq-scan-pasted-btn"]').click();
      await waitForBusyIdle(page, 30_000);

      await expect(page.locator('[data-testid="fastq-read-type-badge"]')).toContainText(
        'PE • 2 sample(s)'
      );
      await expect(page.locator('[data-testid="fastq-pairs-table"]')).toBeVisible();
      await expect(page.locator('[data-testid="fastq-row-Ctrl_1"]')).toBeVisible();
      await expect(page.locator('[data-testid="fastq-row-Stim_1"]')).toBeVisible();

      await page.locator('[data-testid="compute-fastq-md5-btn"]').click();
      await waitForBusyIdle(page, 30_000);
      await expect(page.locator('[data-testid="compute-fastq-md5-btn"]')).toContainText('(4/4)');
      await expect(
        page.locator('[data-testid="fastq-row-Ctrl_1"] .badge-success')
      ).toHaveText(/^[0-9a-f]{8}…$/);

      // 3. Tab 2: Config, Env Doctor, Reference Manager, tx2gene cache, Salmon Advanced, Mode 1/2
      await page.locator('[data-testid="upstream-tab-config"]').click();
      await expect(page.locator('[data-testid="env-doctor-panel"]')).toBeVisible();
      await page.locator('[data-testid="run-env-doctor-btn"]').click();
      await expect(page.locator('[data-testid="env-doctor-panel"]')).toContainText(/nextflow/i, {
        timeout: 20_000,
      });

      const refSelect = page.locator('[data-testid="ref-bundle-select"]');
      await expect(refSelect).toBeVisible();
      await expect(refSelect).toContainText(/GRCh38|GRCm39/, { timeout: 15_000 });

      const gtfInput = page.locator('input[placeholder="Gene Annotation GTF (.gtf / .gtf.gz)"]');
      await gtfInput.fill(gtfPath);
      await expect(page.locator('[data-testid="tx2gene-cache-badge"]')).toBeVisible({
        timeout: 15_000,
      });

      await page.locator('[data-testid="toggle-salmon-advanced"]').click();
      await expect(page.locator('[data-testid="salmon-advanced-panel"]')).toBeVisible();
      await expect(page.locator('[data-testid="salmon-advanced-panel"]')).toContainText('k-mer Size');

      await page.locator('[data-testid="pipeline-mode-nfcore_rnaseq"]').click();
      await expect(page.getByText('nf-core/rnaseq Release')).toBeVisible();
      await page.locator('[data-testid="pipeline-mode-salmonflow_dsl2"]').click();

      await page.locator('[data-testid="pipeline-outdir-input"]').fill(dryRunOutDir);

      // 4. Tab 3: Resource Planner & Dry-Run Simulation
      await page.locator('[data-testid="upstream-tab-monitor"]').click();
      const planner = page.locator('[data-testid="resource-planner-panel"]');
      await expect(planner).toBeVisible();
      await expect(planner).toContainText('≥250 MB/file');
      await expect(planner).toContainText('≤8');

      await page.locator('[data-testid="pipeline-dryrun-btn"]').click();
      await expect(page.locator('[data-testid="pipeline-status-badge"]')).toHaveText('COMPLETED', {
        timeout: 30_000,
      });
      await expect(page.locator('[data-testid="pipeline-stage-pills"]')).toContainText('Ctrl_1');
      await expect(page.locator('[data-testid="pipeline-stage-pills"]')).toContainText('Stim_1');
      await expect(page.locator('[data-testid="pipeline-log-stream"]')).toContainText(
        '[dry-run] MultiQC report aggregation'
      );

      expect(fs.existsSync(path.join(dryRunOutDir, 'samplesheet.csv'))).toBe(true);
      expect(fs.existsSync(path.join(dryRunOutDir, 'params.json'))).toBe(true);
      expect(fs.existsSync(path.join(dryRunOutDir, 'pipeline_info', 'cpu_usage.csv'))).toBe(true);
      expect(fs.existsSync(path.join(dryRunOutDir, 'pipeline_info', 'run_summary.log'))).toBe(true);

      // 5. Synthetic Completed Mode 1 Run Import -> Health Scorecard -> Upstream QC -> Figure Studio -> Publish
      const importOutdirInput = page.locator(
        'input[placeholder="Completed pipeline output directory (for explicit import)..."]'
      );
      await importOutdirInput.fill(completedRunDir);
      await page.locator('[data-testid="pipeline-import-run-btn"]').click();
      await waitForBusyIdle(page, 90_000);

      await expect(page.locator('[data-testid="health-scorecard-view"]')).toBeVisible({
        timeout: 30_000,
      });
      await page.locator('[data-testid="health-tab-upstream_qc"]').click();
      await assertCrispSvg(
        page.locator('[data-testid="salmon-mapping-canvas"] svg[data-chart-type="salmon_mapping_qc"]'),
        'Health Scorecard Salmon Mapping QC'
      );
      await expect(page.locator('[data-testid="salmon-mapping-table-panel"]')).toContainText('Stim_1');
      await expect(page.locator('[data-testid="salmon-mapping-table-panel"]')).toContainText('64.5%');

      // Upstream Tab 4: SalmonMappingChart + MultiQC iframe
      await page.locator('[data-testid="nav-upstream_pipeline"]').click();
      await page.locator('[data-testid="upstream-tab-qc"]').click();
      await assertCrispSvg(
        page.locator('[data-testid="upstream-salmon-mapping-canvas"] svg[data-chart-type="salmon_mapping_qc"]'),
        'Upstream QC Tab Salmon Mapping QC'
      );
      const multiqcFrame = page.locator('[data-testid="multiqc-iframe"]');
      await expect(multiqcFrame).toBeVisible({ timeout: 20_000 });
      const srcDoc = await multiqcFrame.getAttribute('srcdoc');
      expect(srcDoc).toContain('MultiQC');

      // Figure Studio 8th chart tab
      await page.locator('[data-testid="nav-figure_studio"]').click();
      await page.locator('[data-testid="studio-chart-salmon_mapping_qc"]').click();
      await assertCrispSvg(
        page.locator('[data-testid="figure-studio-canvas"] svg[data-chart-type="salmon_mapping_qc"]'),
        'Figure Studio Salmon Mapping QC'
      );

      // PublishView: GEO FASTQ/MD5 summary + Nextflow Reproducibility Bundle preview & disk export
      await page.locator('[data-testid="nav-publish"]').click();
      await expect(page.locator('[data-testid="publish-geo-panel"]')).toContainText(
        'Attached FASTQs: 4 • Precomputed MD5s: 4'
      );

      await page.locator('[data-testid="preview-nextflow-bundle-btn"]').click();
      const nfPanel = page.locator('[data-testid="publish-nextflow-bundle-panel"]');
      await expect(nfPanel).toContainText('Launch Command:', { timeout: 20_000 });
      await expect(nfPanel).toContainText('sample,fastq_1,fastq_2,strandedness');

      await page.locator('[data-testid="publish-nextflow-bundle-btn"]').click();
      await expect(nfPanel).toContainText('Written:', { timeout: 20_000 });
      expect(fs.existsSync(path.join(exportDir, 'samplesheet.csv'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'params.json'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'nextflow.config'))).toBe(true);

      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    } finally {
      await electronApp.close();
      await new Promise((r) => setTimeout(r, 800));
      const lingering = execSync(
        'pgrep -af "[s]eqanalyst-engine|[L]okyProcess" || true',
        { encoding: 'utf8' }
      ).trim();
      expect(lingering).toBe('');
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('Test 2: Full Demo Dataset Release Verification (Global/Pairwise, R-bridge check, Scorecard, Mechanisms, Validation, 183mm Layout, All Exports)', async () => {
    test.setTimeout(240_000);
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seqanalyst_p3_t2_'));
    const electronApp = await launchSeqAnalyst();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const page = await getMainWorkbenchWindow(electronApp);
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.locator('[data-testid="sidecar-health-badge"]')).toContainText(
        /Engine Ready \(11 MSigDB\)/,
        { timeout: 45_000 }
      );
      await stubDialogs(electronApp, exportDir);

      // 1. Load Demo Dataset -> Global Fit (12 samples) + R-bridge status graceful check
      await page.locator('[data-testid="load-demo-btn"]').click();
      await waitForBusyIdle(page, 90_000);

      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('global', {
        timeout: 30_000,
      });
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText(
        'Samples included: 12'
      );
      await expect(page.locator('[data-testid="deseq-engine-pydeseq2"]')).toBeEnabled();
      const rBtn = page.locator('[data-testid="deseq-engine-bioconductor_r"]');
      await expect(rBtn).toBeVisible();
      const rTitle = await rBtn.getAttribute('title');
      expect((rTitle ?? '').length).toBeGreaterThan(0);

      // Pairwise (8 samples) -> restore Global (12 samples)
      await page.locator('[data-testid="fit-mode-pairwise"]').click();
      await page.locator('[data-testid="run-deseq-btn"]').click();
      await waitForBusyIdle(page, 60_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('pairwise');
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText(
        'Samples included: 8'
      );

      await page.locator('[data-testid="fit-mode-global"]').click();
      await page.locator('[data-testid="run-deseq-btn"]').click();
      await waitForBusyIdle(page, 60_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('global');
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText(
        'Samples included: 12'
      );

      // 2. Health Scorecard (Overview, Sex, Contamination, Variance)
      await page.locator('[data-testid="nav-health_scorecard"]').click();
      await waitForBusyIdle(page, 60_000);
      const healthBadge = page.locator('[data-testid="health-score-badge"]');
      if ((await healthBadge.count()) === 0) {
        await page.locator('[data-testid="run-health-scorecard-btn"]').click();
        await waitForBusyIdle(page, 60_000);
      }
      await expect(healthBadge).toBeVisible({ timeout: 20_000 });
      await assertCrispSvg(
        page.locator('svg[data-chart-type="sex_concordance"]').first(),
        'Scorecard Overview Sex'
      );
      await assertCrispSvg(
        page.locator('svg[data-chart-type="variance_partitioning"]').first(),
        'Scorecard Overview Variance'
      );

      await page.locator('[data-testid="health-tab-sex"]').click();
      await assertCrispSvg(
        page.locator('svg[data-chart-type="sex_concordance"]').first(),
        'Scorecard Sex Tab'
      );
      await page.locator('[data-testid="health-tab-contamination"]').click();
      await assertCrispSvg(
        page.locator('svg[data-chart-type="contamination_bar"]').first(),
        'Scorecard Contamination Tab'
      );
      await page.locator('[data-testid="health-tab-variance"]').click();
      await assertCrispSvg(
        page.locator('svg[data-chart-type="variance_partitioning"]').first(),
        'Scorecard Variance Tab'
      );

      // 3. Mechanisms (TF Lollipop)
      await page.locator('[data-testid="nav-mechanisms"]').click();
      await waitForBusyIdle(page, 60_000);
      const tfSvg = page.locator('svg[data-chart-type="tf_lollipop"]').first();
      if ((await tfSvg.count()) === 0) {
        await page.locator('[data-testid="run-mechanisms-btn"]').click();
        await waitForBusyIdle(page, 60_000);
      }
      await assertCrispSvg(tfSvg, 'Mechanisms TF Lollipop');

      // 4. Validation (Housekeeping Stability: GAPDH & RPLP0)
      await page.locator('[data-testid="nav-validation"]').click();
      await waitForBusyIdle(page, 45_000);
      await page.locator('[data-testid="tab-housekeeping"]').click();
      await waitForBusyIdle(page, 45_000);
      const hkSvg = page.locator('svg[data-chart-type="housekeeping_stability"]').first();
      if ((await hkSvg.count()) === 0) {
        await page.locator('[data-testid="run-housekeeping-btn"]').click();
        await waitForBusyIdle(page, 45_000);
      }
      await expect(page.getByText('GAPDH').first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('RPLP0').first()).toBeVisible({ timeout: 15_000 });
      await assertCrispSvg(hkSvg, 'Validation Housekeeping Stability');

      // 5. Layout Studio (183 mm composite SVG + SVG/PDF/600 DPI PNG)
      await page.locator('[data-testid="nav-layout_studio"]').click();
      const layoutSvg = page
        .locator('[data-testid="layout-composer-canvas"] svg.seqanalyst-composite-figure')
        .first();
      await assertCrispSvg(layoutSvg, 'Composite 183mm Layout');
      await expect(layoutSvg).toHaveAttribute('data-width-mm', '183');

      await page.locator('[data-testid="layout-export-svg-btn"]').click();
      await expect(page.getByText(/Exported Composite SVG/i).first()).toBeVisible({
        timeout: 30_000,
      });
      await page.locator('[data-testid="layout-export-pdf-btn"]').click();
      await expect(page.getByText(/Exported Composite Vector PDF/i).first()).toBeVisible({
        timeout: 30_000,
      });
      await page.locator('[data-testid="layout-export-png-btn"]').click();
      await expect(page.getByText(/Exported Composite 600 DPI PNG/i).first()).toBeVisible({
        timeout: 30_000,
      });

      // 6. PublishView All Exports
      await page.locator('[data-testid="nav-publish"]').click();
      await page.locator('select').nth(0).selectOption('volcano');
      await page.locator('select').nth(2).selectOption('600');
      for (const fmt of ['svg', 'pdf', 'png'] as const) {
        await page.locator('select').nth(1).selectOption(fmt);
        await page.locator('[data-testid="publish-export-figure-btn"]').click();
        await expect(page.getByText(new RegExp(`Exported ${fmt.toUpperCase()}`))).toBeVisible({
          timeout: 20_000,
        });
      }

      await page.locator('[data-testid="publish-source-data-btn"]').click();
      await expect(page.getByText(/Saved:.*Source_Data_all\.xlsx/)).toBeVisible({
        timeout: 20_000,
      });

      await page.locator('[data-testid="publish-supplementary-btn"]').click();
      await expect(page.locator('[data-testid="publish-supplementary-panel"]')).toContainText(
        'Saved:',
        { timeout: 45_000 }
      );

      await page.locator('[data-testid="publish-geo-pack-btn"]').click();
      await expect(page.locator('[data-testid="publish-geo-panel"]')).toContainText('Files:', {
        timeout: 45_000,
      });

      await page.locator('[data-testid="generate-manuscript-btn"]').click();
      await expect(page.locator('textarea').first()).toContainText('PyDESeq2', {
        timeout: 15_000,
      });

      await page.locator('[data-testid="generate-reviewer-defense-btn"]').click();
      await expect(page.locator('[data-testid="reviewer-defense-panel"]')).toContainText(
        'Data Availability Statement',
        { timeout: 30_000 }
      );

      await page.locator('[data-testid="generate-scripts-btn"]').click();
      await expect(page.getByText(/reproduce_analysis\.R/)).toBeVisible({ timeout: 15_000 });

      await page.locator('[data-testid="publish-nextflow-bundle-btn"]').click();
      await expect(page.locator('[data-testid="publish-nextflow-bundle-panel"]')).toContainText(
        'Written:',
        { timeout: 20_000 }
      );

      // Verify artifacts & binary magic headers on disk
      const allOut = fs.readdirSync(exportDir, { recursive: true }).map(String);
      const volcanoSvg = allOut.find((f) => f.endsWith('_volcano.svg'));
      const volcanoPdf = allOut.find((f) => f.endsWith('_volcano.pdf'));
      const volcanoPng = allOut.find((f) => f.endsWith('_volcano.png'));
      expect(volcanoSvg).toBeTruthy();
      expect(volcanoPdf).toBeTruthy();
      expect(volcanoPng).toBeTruthy();
      expect(fs.existsSync(path.join(exportDir, 'Source_Data_all.xlsx'))).toBe(true);
      expect(
        allOut.some((f) => f.endsWith('Supplementary_Data_RNAseq.xlsx'))
      ).toBe(true);
      expect(
        allOut.some((f) => f.toLowerCase().includes('md5') || f.toLowerCase().includes('geo'))
      ).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'reproduce_analysis.R'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'reproduce_analysis.py'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'samplesheet.csv'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'params.json'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'nextflow.config'))).toBe(true);

      const svgText = fs.readFileSync(path.join(exportDir, volcanoSvg!), 'utf8');
      expect(svgText).toContain('<svg');
      expect(svgText).toContain('<text');
      expect(svgText).toContain('Liberation Sans');

      for (const rel of allOut) {
        const full = path.join(exportDir, rel);
        if (!fs.statSync(full).isFile()) continue;
        if (rel.endsWith('.pdf')) {
          expect(fs.readFileSync(full).subarray(0, 5).toString('ascii')).toBe('%PDF-');
        } else if (rel.endsWith('.png')) {
          const buf = fs.readFileSync(full);
          expect(buf[0]).toBe(0x89);
          expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
        }
      }

      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    } finally {
      await electronApp.close();
      await new Promise((r) => setTimeout(r, 800));
      const lingering = execSync(
        'pgrep -af "[s]eqanalyst-engine|[L]okyProcess" || true',
        { encoding: 'utf8' }
      ).trim();
      expect(lingering).toBe('');
      fs.rmSync(exportDir, { recursive: true, force: true });
    }
  });
});
