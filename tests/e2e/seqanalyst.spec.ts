import { _electron as electron, ElectronApplication, expect, Page, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

const REPO_ROOT = path.resolve(__dirname, '../..');
const PACKAGED_APP = path.join(REPO_ROOT, 'release', 'linux-unpacked', 'seqanalyst');
const SCREENSHOT_DIR = path.join(__dirname, 'screenshots');

async function getMainWorkbenchWindow(electronApp: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    for (const win of electronApp.windows()) {
      try {
        const url = win.url();
        if (url.startsWith('data:')) continue; // skip splash screen
        const count = await win.locator('[data-testid="load-demo-btn"]').count();
        if (count > 0) return win;
      } catch {
        // window may have just closed/navigated
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for SeqAnalyst main workbench window.');
}

async function waitForBusyIdle(page: Page, timeoutMs = 60_000): Promise<void> {
  await expect(page.locator('[data-testid="busy-banner"]')).toHaveCount(0, {
    timeout: timeoutMs,
  });
}

test.describe('SeqAnalyst Packaged Electron E2E & Visual Audit', () => {
  test('walks Demo Dataset end-to-end with frozen sidecar, exports all deliverables, captures all 7 charts, and shuts down cleanly', async () => {
    test.setTimeout(180_000);
    expect(fs.existsSync(PACKAGED_APP)).toBe(true);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seqanalyst_e2e_exports_'));

    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      PATH: '/usr/bin:/bin',
    };
    delete env.ELECTRON_RENDERER_URL;
    delete env.SEQANALYST_SIDECAR_BIN;

    const electronApp = await electron.launch({
      executablePath: PACKAGED_APP,
      env,
    });

    try {
      const page = await getMainWorkbenchWindow(electronApp);
      await page.setViewportSize({ width: 1440, height: 900 });

      // Wait for frozen sidecar health badge
      await expect(page.getByText(/Engine Ready \(11 MSigDB\)/)).toBeVisible({
        timeout: 45_000,
      });

      // Stub native Electron dialogs in main process to use `exportDir`
      await electronApp.evaluate(({ dialog }, targetDir) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [targetDir],
        });
        dialog.showSaveDialog = async (_winOrOpts: unknown, maybeOpts?: unknown) => {
          const opts = (maybeOpts ?? _winOrOpts ?? {}) as { defaultPath?: string };
          const rawName = String(opts.defaultPath || 'seqanalyst_export.out');
          const fname = rawName.split(/[/\\]/).pop() || 'seqanalyst_export.out';
          const sep = targetDir.endsWith('/') ? '' : '/';
          return {
            canceled: false,
            filePath: `${targetDir}${sep}${fname}`,
          };
        };
      }, exportDir);

      // 1. Welcome Hub -> Load Bundled Demo RNA-seq Dataset
      await page.locator('[data-testid="load-demo-btn"]').click();
      await waitForBusyIdle(page, 90_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('Fitted', {
        timeout: 30_000,
      });
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('global');
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('Samples included: 12');

      // Verify Live Contrast Footer
      await expect(page.locator('[data-testid="contrast-orientation-text"]')).toContainText(
        'Positive log₂FC / NES = higher in [Stimulated] than in [Control]'
      );

      // 2. Test Pairwise Fit Mode -> run PyDESeq2 -> verify 8 samples -> restore Global Fit
      await page.locator('[data-testid="fit-mode-pairwise"]').click();
      await page.locator('[data-testid="run-deseq-btn"]').click();
      await waitForBusyIdle(page, 60_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('pairwise');
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('Samples included: 8');

      await page.locator('[data-testid="fit-mode-global"]').click();
      await page.locator('[data-testid="run-deseq-btn"]').click();
      await waitForBusyIdle(page, 60_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('global');
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('Samples included: 12');

      // 3. Counts & PCA -> capture Chart #1 (PCA + Scree & ANOVA) + check Sample Distance Heatmap
      await page.locator('[data-testid="nav-counts_pca"]').click();
      const pcaCanvas = page.locator('[data-testid="pca-figure-canvas"]');
      await expect(pcaCanvas.locator('svg[data-chart-type="pca"]')).toBeVisible();
      await pcaCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '01_pca_chart.png') });

      await page.getByRole('button', { name: 'Sample Distance Heatmap' }).click();
      await expect(pcaCanvas.locator('svg[data-chart-type="heatmap"]')).toBeVisible();

      // 4. Differential Expression -> Volcano, MA, Clustered DEG Heatmap, Click-Gene Beeswarm
      await page.locator('[data-testid="nav-differential"]').click();
      const deCanvas = page.locator('[data-testid="de-figure-canvas"]');

      await expect(deCanvas.locator('svg[data-chart-type="volcano"]')).toBeVisible();
      await expect(page.locator('[data-testid="deg-count-badges"]')).toContainText('Up:');
      await deCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '02_volcano_chart.png') });

      await page.locator('[data-testid="tab-ma"]').click();
      await expect(deCanvas.locator('svg[data-chart-type="ma"]')).toBeVisible();
      await deCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '03_ma_chart.png') });

      await page.locator('[data-testid="tab-deg-heatmap"]').click();
      await waitForBusyIdle(page, 30_000);
      await expect(deCanvas.locator('svg[data-chart-type="heatmap"]')).toBeVisible();
      await deCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '04_heatmap_chart.png') });

      // Search GAPDH in VirtualizedDeseqTable & click row -> Beeswarm drawer opens
      await page.locator('[data-testid="deseq-gene-search"]').fill('GAPDH');
      const gapdhRow = page.locator('[data-testid="deseq-table-panel"] tbody tr', { hasText: 'GAPDH' }).first();
      await expect(gapdhRow).toBeVisible();
      await gapdhRow.click();

      const beeswarmDrawer = page.locator('[data-testid="beeswarm-drawer"]');
      await expect(beeswarmDrawer).toBeVisible();
      await expect(beeswarmDrawer.locator('svg[data-chart-type="beeswarm"]')).toBeVisible({
        timeout: 15_000,
      });
      await beeswarmDrawer.locator('.figure-canvas-box > div').first().screenshot({
        path: path.join(SCREENSHOT_DIR, '05_beeswarm_chart.png'),
      });

      // 5. GSEA Explorer -> run GSEA (since we refitted DE) -> verify TNFa/NF-kB -> Dotplot + Mountain (Single & Multi)
      await page.locator('[data-testid="nav-gsea"]').click();
      await page.locator('[data-testid="run-gsea-btn"]').click();
      await waitForBusyIdle(page, 60_000);

      await expect(page.getByText('TNFα signaling via NF-κB').first()).toBeVisible({ timeout: 20_000 });
      const gseaCanvas = page.locator('[data-testid="gsea-figure-canvas"]');
      await expect(gseaCanvas.locator('svg[data-chart-type="gsea_dotplot"]')).toBeVisible();
      await gseaCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '06_gsea_dotplot_chart.png') });

      // Select TNFa pathway row to inspect Mountain Single-Pathway
      const tnfaRow = page.locator('table tbody tr', { hasText: 'TNFα signaling via NF-κB' }).first();
      await tnfaRow.click();
      await page.locator('[data-testid="tab-gsea-mountain"]').click();
      await expect(gseaCanvas.locator('svg[data-chart-type="gsea_mountain"]')).toBeVisible();
      await gseaCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '07_gsea_mountain_single.png') });

      // Toggle 2 pathways for Multi-Pathway overlay
      const checkboxes = page.locator('table tbody tr input[type="checkbox"]');
      const cbCount = await checkboxes.count();
      expect(cbCount).toBeGreaterThanOrEqual(2);
      await checkboxes.nth(0).check();
      await checkboxes.nth(1).check();
      await page.waitForTimeout(500);
      await gseaCanvas.locator('> div').first().screenshot({ path: path.join(SCREENSHOT_DIR, '07b_gsea_mountain_multi.png') });

      // 6. Figure Studio -> verify all 7 chart tabs, Theme, Palette, Journal Preset, CVD mode
      await page.locator('[data-testid="nav-figure_studio"]').click();
      for (const chartId of ['pca', 'ma', 'volcano', 'heatmap', 'gsea_dotplot', 'gsea_mountain', 'beeswarm']) {
        await page.locator(`[data-testid="studio-chart-${chartId}"]`).click();
        await expect(page.locator(`svg[data-chart-type="${chartId}"]`).first()).toBeVisible();
      }
      await page.locator('[data-testid="studio-journal-preset"]').selectOption('nature_2col');
      await page.locator('[data-testid="studio-palette-select"]').selectOption('okabe_ito');

      // 7. 1-Click Publish -> Export SVG, Vector PDF, 600 DPI PNG, Source Data .xlsx, Manuscript Text, R/Py Scripts, Batch .zip
      await page.locator('[data-testid="nav-publish"]').click();

      // Export Volcano as SVG, PDF, 600 DPI PNG
      const chartSelect = page.locator('select').nth(0);
      const formatSelect = page.locator('select').nth(1);
      const dpiSelect = page.locator('select').nth(2);

      await chartSelect.selectOption('volcano');
      await dpiSelect.selectOption('600');

      for (const fmt of ['svg', 'pdf', 'png'] as const) {
        await formatSelect.selectOption(fmt);
        await page.locator('[data-testid="publish-export-figure-btn"]').click();
        await expect(page.getByText(new RegExp(`Exported ${fmt.toUpperCase()}`))).toBeVisible({
          timeout: 20_000,
        });
      }

      // Source Data .xlsx
      await page.locator('[data-testid="publish-source-data-btn"]').click();
      await expect(page.getByText(/Saved:.*Source_Data_all\.xlsx/)).toBeVisible({ timeout: 20_000 });

      // Manuscript Text
      await page.locator('[data-testid="generate-manuscript-btn"]').click();
      await expect(page.locator('textarea').first()).toContainText('PyDESeq2', { timeout: 15_000 });

      // R & Python Scripts
      await page.locator('[data-testid="generate-scripts-btn"]').click();
      await expect(page.getByText(/reproduce_analysis\.R/)).toBeVisible({ timeout: 15_000 });

      // Batch Export All .zip
      await page.locator('[data-testid="publish-batch-zip-btn"]').click();
      await expect(page.getByText(/Archive:.*\.zip/)).toBeVisible({ timeout: 30_000 });

      // Validate all exported files on disk
      const files = fs.readdirSync(exportDir);
      const svgFile = files.find((f) => f.endsWith('_volcano.svg'));
      const pdfFile = files.find((f) => f.endsWith('_volcano.pdf'));
      const pngFile = files.find((f) => f.endsWith('_volcano.png'));
      const zipFile = files.find((f) => f.endsWith('.zip'));

      expect(svgFile).toBeTruthy();
      expect(pdfFile).toBeTruthy();
      expect(pngFile).toBeTruthy();
      expect(zipFile).toBeTruthy();
      expect(fs.existsSync(path.join(exportDir, 'Source_Data_all.xlsx'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'reproduce_analysis.R'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'reproduce_analysis.py'))).toBe(true);

      const svgText = fs.readFileSync(path.join(exportDir, svgFile!), 'utf8');
      expect(svgText).toContain('<svg');
      expect(svgText).toContain('<text');
      expect(svgText).toContain('Liberation Sans');

      const pdfBytes = fs.readFileSync(path.join(exportDir, pdfFile!));
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

      const pngBytes = fs.readFileSync(path.join(exportDir, pngFile!));
      expect(pngBytes[0]).toBe(0x89);
      expect(pngBytes.subarray(1, 4).toString('ascii')).toBe('PNG');

      const zipBytes = fs.readFileSync(path.join(exportDir, zipFile!));
      const zip = await JSZip.loadAsync(zipBytes);
      expect(zip.file('seqanalyst_provenance.json')).not.toBeNull();
      expect(zip.file('Source_Data.xlsx')).not.toBeNull();
      expect(zip.file('manuscript_text.txt')).not.toBeNull();
      expect(zip.file('reproduce_analysis.R')).not.toBeNull();
      expect(zip.file('reproduce_analysis.py')).not.toBeNull();
      expect(zip.file('deseq2_results.csv')).not.toBeNull();
      expect(zip.file('gsea_results.csv')).not.toBeNull();
      expect(zip.file('figures/volcano.svg')).not.toBeNull();
    } finally {
      await electronApp.close();
      // Give OS a brief moment to reap PGID children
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
