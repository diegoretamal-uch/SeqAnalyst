import { _electron as electron, ElectronApplication, expect, Locator, Page, test } from '@playwright/test';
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

async function assertCrispSvg(svg: Locator, label: string): Promise<void> {
  await expect(svg).toBeVisible({ timeout: 25_000 });
  const box = await svg.boundingBox();
  expect(box, `${label}: SVG boundingBox must exist`).not.toBeNull();
  expect(box!.width, `${label}: SVG width must be > 80px`).toBeGreaterThan(80);
  expect(box!.height, `${label}: SVG height must be > 60px`).toBeGreaterThan(60);

  const textStats = await svg.evaluate((el) => {
    const nodes = Array.from(el.querySelectorAll('text'));
    const nonEmpty = nodes.filter((n) => (n.textContent ?? '').trim().length > 0);
    return {
      totalTexts: nodes.length,
      nonEmptyTexts: nonEmpty.length,
      htmlSample: el.outerHTML.slice(0, 600),
    };
  });
  expect(textStats.nonEmptyTexts, `${label}: SVG must render visible <text> labels`).toBeGreaterThan(0);
}

test.describe('SeqAnalyst Phase 2 Live Visual Audit & Packaged E2E', () => {
  test('exercises Health Scorecard, Mechanisms, Validation, Multi-Contrast, Multi-Panel 183mm Layout, Supplementary/GEO exports, and captures all 7 visual audit screenshots', async () => {
    test.setTimeout(240_000);
    expect(fs.existsSync(PACKAGED_APP)).toBe(true);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seqanalyst_p2_e2e_'));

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

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const page = await getMainWorkbenchWindow(electronApp);
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByText(/Engine Ready \(11 MSigDB\)/)).toBeVisible({
        timeout: 45_000,
      });

      // Stub native Electron dialogs in main process to direct exports into `exportDir`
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

      // 1. Load Demo Dataset -> run Global DESeq2 -> capture Plain-English Insight Cards
      await page.locator('[data-testid="load-demo-btn"]').click();
      await waitForBusyIdle(page, 90_000);
      await expect(page.locator('[data-testid="fit-mode-summary"]')).toContainText('Fitted', {
        timeout: 30_000,
      });

      await page.locator('[data-testid="nav-differential"]').click();
      const insightBanner = page.locator('[data-testid="insight-banner"]').first();
      await expect(insightBanner).toBeVisible({ timeout: 20_000 });
      await insightBanner.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_01_insight_cards.png'),
      });

      // 2. Dataset Health Scorecard (Sex Concordance, Contamination, Variance Partitioning, LOO)
      await page.locator('[data-testid="nav-health_scorecard"]').click();
      await waitForBusyIdle(page, 60_000);
      const healthBadge = page.locator('[data-testid="health-score-badge"]');
      if ((await healthBadge.count()) === 0) {
        const runHealthBtn = page.locator('[data-testid="run-health-scorecard-btn"]');
        await expect(runHealthBtn).toBeVisible({ timeout: 15_000 });
        await runHealthBtn.click();
        await waitForBusyIdle(page, 60_000);
      }
      await expect(healthBadge).toBeVisible({ timeout: 20_000 });

      // Overview shows Sex Concordance + Variance Partitioning + Summary cards
      await assertCrispSvg(page.locator('svg[data-chart-type="sex_concordance"]').first(), 'Sex Concordance (Overview)');
      await assertCrispSvg(page.locator('svg[data-chart-type="variance_partitioning"]').first(), 'Variance Partitioning (Overview)');
      await page.locator('[data-testid="health-scorecard-view"]').first().screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_02_health_scorecard.png'),
      });

      // Sub-tabs: Sex Concordance, Contamination, Variance Partitioning
      await page.locator('[data-testid="health-tab-sex"]').click();
      const sexTabSvg = page.locator('svg[data-chart-type="sex_concordance"]').first();
      await assertCrispSvg(sexTabSvg, 'Sex Concordance Tab');
      await sexTabSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_02a_sex_concordance.png'),
      });

      await page.locator('[data-testid="health-tab-contamination"]').click();
      const contamSvg = page.locator('svg[data-chart-type="contamination_bar"]').first();
      await assertCrispSvg(contamSvg, 'Contamination Bar');
      await contamSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_02b_contamination.png'),
      });

      await page.locator('[data-testid="health-tab-variance"]').click();
      const varPartSvg = page.locator('svg[data-chart-type="variance_partitioning"]').first();
      await assertCrispSvg(varPartSvg, 'Variance Partitioning Tab');
      await varPartSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_02c_variance_partitioning.png'),
      });

      // 3. Multi-Contrast 4-Quadrant Plot & Venn/UpSet
      await page.locator('[data-testid="nav-multi_contrast"]').click();
      const runCompareBtn = page.locator('[data-testid="run-quadrant-btn"]');
      await expect(runCompareBtn).toBeVisible({ timeout: 15_000 });
      await runCompareBtn.click();
      await waitForBusyIdle(page, 60_000);
      const quadSvg = page.locator('svg[data-chart-type="quadrant_scatter"]').first();
      await assertCrispSvg(quadSvg, '4-Quadrant Scatter');
      await quadSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_03_quadrant_scatter.png'),
      });

      await page.locator('[data-testid="tab-overlap"]').click();
      const runOverlapBtn = page.locator('[data-testid="run-overlap-btn"]');
      await expect(runOverlapBtn).toBeVisible({ timeout: 15_000 });
      await runOverlapBtn.click();
      await waitForBusyIdle(page, 60_000);
      const overlapSvg = page.locator('svg[data-chart-type="upset_venn"]').first();
      await assertCrispSvg(overlapSvg, 'Venn / UpSet Overlap');
      await overlapSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_03b_overlap_venn_upset.png'),
      });

      // 4. GSEA + Redundancy Collapse -> EnrichmentMap / cnetplot
      await page.locator('[data-testid="nav-gsea"]').click();
      await page.locator('[data-testid="run-gsea-btn"]').click();
      await waitForBusyIdle(page, 60_000);
      await expect(page.getByText('TNFα signaling via NF-κB').first()).toBeVisible({ timeout: 20_000 });

      await page.locator('[data-testid="gsea-collapse-toggle"]').click();
      await waitForBusyIdle(page, 45_000);
      await expect(page.locator('[data-testid="gsea-themes-panel"]')).toBeVisible({ timeout: 20_000 });

      await page.locator('[data-testid="tab-enrichment-map"]').click();
      await waitForBusyIdle(page, 45_000);
      const emSvg = page.locator('svg[data-chart-type="enrichment_map"]').first();
      await assertCrispSvg(emSvg, 'EnrichmentMap');
      await emSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_04_enrichment_map.png'),
      });

      await page.locator('[data-testid="tab-cnetplot"]').click();
      await waitForBusyIdle(page, 45_000);
      const cnetSvg = page.locator('svg[data-chart-type="cnetplot"]').first();
      await assertCrispSvg(cnetSvg, 'cnetplot');
      await cnetSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_04b_cnetplot.png'),
      });

      // 5. Upstream TF Lollipop + Volcano Regulon Overlay
      await page.locator('[data-testid="nav-mechanisms"]').click();
      await waitForBusyIdle(page, 60_000);
      const tfSvg = page.locator('svg[data-chart-type="tf_lollipop"]').first();
      if ((await tfSvg.count()) === 0) {
        await page.locator('[data-testid="run-mechanisms-btn"]').click();
        await waitForBusyIdle(page, 60_000);
      }
      await assertCrispSvg(tfSvg, 'TF Lollipop');
      await tfSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_05_tf_lollipop.png'),
      });

      // Switch to Differential -> activate TF Regulon Targets overlay on Volcano
      await page.locator('[data-testid="nav-differential"]').click();
      await page.locator('[data-testid="tab-volcano"]').click();
      const tfToggle = page.locator('[data-testid="volcano-tf-regulon-toggle"]');
      await expect(tfToggle).toBeVisible({ timeout: 15_000 });
      await tfToggle.click();
      await waitForBusyIdle(page, 45_000);
      await expect(page.locator('[data-testid="volcano-tf-selector"]')).toBeVisible({ timeout: 15_000 });
      const volcanoSvg = page.locator('svg[data-chart-type="volcano"]').first();
      await assertCrispSvg(volcanoSvg, 'Volcano Regulon Overlay');
      await volcanoSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_05b_volcano_regulon_overlay.png'),
      });

      // 6. Wet-Lab Shortlist & RT-qPCR Housekeeping Stability Plot
      await page.locator('[data-testid="nav-validation"]').click();
      await waitForBusyIdle(page, 45_000);
      await expect(page.locator('[data-testid="validation-shortlist-table"]')).toBeVisible({ timeout: 15_000 });
      await page.locator('[data-testid="tab-housekeeping"]').click();
      await waitForBusyIdle(page, 45_000);
      const hkSvg = page.locator('svg[data-chart-type="housekeeping_stability"]').first();
      if ((await hkSvg.count()) === 0) {
        await page.locator('[data-testid="run-housekeeping-btn"]').click();
        await waitForBusyIdle(page, 45_000);
      }
      await expect(page.getByText('GAPDH').first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('RPLP0').first()).toBeVisible({ timeout: 15_000 });
      await assertCrispSvg(hkSvg, 'Housekeeping Stability');
      await hkSvg.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_06_housekeeping_stability.png'),
      });

      // 7. 4-Panel Nature 183 mm Multi-Panel Layout Composer + SVG/PDF/600 DPI PNG Export
      await page.locator('[data-testid="nav-layout_studio"]').click();
      const layoutCanvas = page.locator('[data-testid="layout-composer-canvas"]').first();
      await expect(layoutCanvas).toBeVisible({ timeout: 20_000 });
      const layoutSvg = layoutCanvas.locator('svg.seqanalyst-composite-figure').first();
      await assertCrispSvg(layoutSvg, 'Multi-Panel Nature 183mm Layout');
      await expect(layoutSvg).toHaveAttribute('data-width-mm', '183');
      await layoutCanvas.screenshot({
        path: path.join(SCREENSHOT_DIR, 'p2_07_multipanel_nature_183mm.png'),
      });

      await page.locator('[data-testid="layout-export-svg-btn"]').click();
      await expect(page.getByText(/Exported Composite SVG/i).first()).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-testid="layout-export-pdf-btn"]').click();
      await expect(page.getByText(/Exported Composite Vector PDF/i).first()).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-testid="layout-export-png-btn"]').click();
      await expect(page.getByText(/Exported Composite 600 DPI PNG/i).first()).toBeVisible({ timeout: 30_000 });

      // 8. 1-Click Publish & GEO -> Supplementary_Data_RNAseq.xlsx, GEO Pack, Reviewer #2 Defense
      await page.locator('[data-testid="nav-publish"]').click();
      const suppBtn = page.locator('[data-testid="publish-supplementary-btn"]');
      await expect(suppBtn).toBeVisible({ timeout: 15_000 });
      await suppBtn.click();
      await expect(page.locator('[data-testid="publish-supplementary-panel"]')).toContainText('Saved:', {
        timeout: 45_000,
      });

      const geoBtn = page.locator('[data-testid="publish-geo-pack-btn"]');
      await expect(geoBtn).toBeVisible({ timeout: 15_000 });
      await geoBtn.click();
      await expect(page.locator('[data-testid="publish-geo-panel"]')).toContainText('Files:', {
        timeout: 45_000,
      });

      const revBtn = page.locator('[data-testid="generate-reviewer-defense-btn"]');
      await expect(revBtn).toBeVisible({ timeout: 15_000 });
      await revBtn.click();
      await expect(page.locator('[data-testid="reviewer-defense-panel"]')).toContainText('Data Availability Statement', {
        timeout: 30_000,
      });
      await expect(page.locator('[data-testid="reviewer-defense-panel"]')).toContainText('Code Availability Statement', {
        timeout: 15_000,
      });

      // Verify exported Phase 2 files on disk
      const allOut = fs.readdirSync(exportDir, { recursive: true }).map(String);
      expect(
        allOut.some((f) => f.endsWith('Supplementary_Data_RNAseq.xlsx') || f.includes('Supplementary')),
        `Expected Supplementary_Data_RNAseq.xlsx in ${exportDir}; got ${allOut.join(', ')}`
      ).toBe(true);
      expect(
        allOut.some((f) => f.toLowerCase().includes('md5') || f.toLowerCase().includes('geo')),
        `Expected GEO Submission Pack files in ${exportDir}; got ${allOut.join(', ')}`
      ).toBe(true);
      expect(
        allOut.some((f) => f.endsWith('.svg')) &&
          allOut.some((f) => f.endsWith('.pdf')) &&
          allOut.some((f) => f.endsWith('.png')),
        `Expected Multi-Panel SVG/PDF/PNG exports in ${exportDir}; got ${allOut.join(', ')}`
      ).toBe(true);

      // Verify PDF & PNG magic headers for any exported files
      for (const rel of allOut) {
        const full = path.join(exportDir, rel);
        if (!fs.statSync(full).isFile()) continue;
        if (rel.endsWith('.pdf')) {
          expect(fs.readFileSync(full).subarray(0, 5).toString('ascii')).toBe('%PDF-');
        } else if (rel.endsWith('.png')) {
          const buf = fs.readFileSync(full);
          expect(buf[0]).toBe(0x89);
          expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
        } else if (rel.endsWith('.zip')) {
          const zip = await JSZip.loadAsync(fs.readFileSync(full));
          expect(Object.keys(zip.files).length).toBeGreaterThan(0);
        }
      }

      // Zero uncaught page/console errors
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
