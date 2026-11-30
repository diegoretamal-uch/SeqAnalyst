import React, { useState } from 'react';
import {
  Archive,
  BookOpenCheck,
  Code2,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ImageDown,
  ShieldCheck,
  Workflow,
} from 'lucide-react';
import {
  BatchExportResult,
  ChartTypeId,
  CodeExportResponse,
  ContainerProfile,
  GeoPackExportResult,
  ManuscriptTextResponse,
  NextflowBundleExportResponse,
  PipelineMode,
  SourceDataResponse,
  SupplementaryExportResult,
} from '@shared/types';
import { serializeChartSvg } from '@charts/index';
import { sidecarApi } from '@store/apiClient';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { exportSvgElementToFile } from '../components/ChartExportButtons';

interface PublishViewProps {
  chartRefs: React.MutableRefObject<Partial<Record<ChartTypeId, SVGSVGElement | null>>>;
}

const CHART_CHOICES: Array<{ id: ChartTypeId; label: string }> = [
  { id: 'pca', label: 'PCA + Scree' },
  { id: 'ma', label: 'MA-Plot' },
  { id: 'volcano', label: 'Volcano Plot' },
  { id: 'heatmap', label: 'Clustered DEG Heatmap' },
  { id: 'gsea_dotplot', label: 'GSEA Dotplot' },
  { id: 'gsea_mountain', label: 'GSEA Mountain Plot' },
  { id: 'beeswarm', label: 'Gene Expression Beeswarm' },
];

export const PublishView: React.FC<PublishViewProps> = ({ chartRefs }) => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const degHeatmapResult = useSeqAnalystStore((s) => s.degHeatmapResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const gseaMountainCurves = useSeqAnalystStore((s) => s.gseaMountainCurves);
  const beeswarmExpression = useSeqAnalystStore((s) => s.beeswarmExpression);
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const selectedGenes = useSeqAnalystStore((s) => s.selectedGenes);
  const contrastAnalyses = useSeqAnalystStore((s) => s.contrastAnalyses);
  const reviewerDefense = useSeqAnalystStore((s) => s.reviewerDefense);
  const fetchReviewerDefense = useSeqAnalystStore((s) => s.fetchReviewerDefense);
  const fastqRows = useSeqAnalystStore((s) => s.fastqRows);
  const rawFastqPathsStore = useSeqAnalystStore((s) => s.rawFastqPaths);
  const fastqMd5sStore = useSeqAnalystStore((s) => s.fastqMd5s);
  const pipelineConfig = useSeqAnalystStore((s) => s.pipelineConfig);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  const hasChartData = (id: ChartTypeId): boolean => {
    switch (id) {
      case 'pca':
        return Boolean(exploratoryResult);
      case 'ma':
      case 'volcano':
        return Boolean(deseqResult);
      case 'heatmap':
        return Boolean(degHeatmapResult || exploratoryResult);
      case 'gsea_dotplot':
        return Boolean(gseaResult);
      case 'gsea_mountain':
        return Boolean(gseaResult && Object.keys(gseaMountainCurves).length > 0);
      case 'beeswarm':
        return Boolean(beeswarmExpression && beeswarmExpression.genes.length > 0);
    }
  };

  const [figChart, setFigChart] = useState<ChartTypeId>('volcano');
  const [figFormat, setFigFormat] = useState<'svg' | 'pdf' | 'png' | 'tiff'>('pdf');
  const [figDpi, setFigDpi] = useState<300 | 600 | 1200>(600);

  const [sourceChart, setSourceChart] = useState<ChartTypeId | 'all'>('all');
  const [sourceDataRes, setSourceDataRes] = useState<SourceDataResponse | null>(
    null
  );

  const [manuscriptRes, setManuscriptRes] =
    useState<ManuscriptTextResponse | null>(null);
  const [codeRes, setCodeRes] = useState<CodeExportResponse | null>(null);
  const [codeTab, setCodeTab] = useState<'r' | 'python'>('r');

  const [batchFormats, setBatchFormats] = useState<Array<'svg' | 'pdf' | 'png'>>([
    'svg',
    'pdf',
    'png',
  ]);
  const [batchDpi, setBatchDpi] = useState<300 | 600 | 1200>(600);
  const [batchRes, setBatchRes] = useState<BatchExportResult | null>(null);
  const [suppRes, setSuppRes] = useState<SupplementaryExportResult | null>(null);
  const [geoRes, setGeoRes] = useState<GeoPackExportResult | null>(null);
  const [repoAccession, setRepoAccession] = useState('');
  const [nfMode, setNfMode] = useState<PipelineMode>(pipelineConfig.mode);
  const [nfProfile, setNfProfile] = useState<ContainerProfile>(
    pipelineConfig.profile
  );
  const [nfBundleRes, setNfBundleRes] =
    useState<NextflowBundleExportResponse | null>(null);
  const [nfFileTab, setNfFileTab] = useState<
    'samplesheet' | 'params' | 'config'
  >('samplesheet');
  const [exporting, setExporting] = useState(false);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a dataset and run analysis first to export publication figures,
          Source Data, Manuscript text, and reproducible scripts.
        </div>
      </div>
    );
  }

  const pickOutputDirectory = async (): Promise<string | null> => {
    if (window.seqanalyst) {
      return window.seqanalyst.openDirectoryDialog('Select Export Output Folder');
    }
    return '/tmp/seqanalyst_export';
  };

  const handleExportSingleFigure = async () => {
    const svgEl = chartRefs.current[figChart];
    if (!svgEl || !hasChartData(figChart)) {
      setErrorBanner(`Chart "${figChart}" has no rendered data yet.`);
      return;
    }
    setExporting(true);
    try {
      const style = { ...chartStyles[figChart], dpi: figDpi };
      const out = await exportSvgElementToFile(
        svgEl,
        `${datasetSummary.name.replace(/\s+/g, '_')}_${figChart}`,
        figFormat,
        style
      );
      if (out) {
        setToastMessage(`Exported ${figFormat.toUpperCase()} → ${out}`);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleExportSourceData = async () => {
    const outDir = await pickOutputDirectory();
    if (!outDir) return;
    setExporting(true);
    try {
      const res = await sidecarApi.exportSourceData({
        dataset_id: datasetSummary.dataset_id,
        analysis_id: deseqResult?.analysis_id ?? null,
        gsea_id: gseaResult?.gsea_id ?? null,
        chart_type: sourceChart === 'all' ? null : sourceChart,
        output_dir: outDir,
        custom_genes: selectedGenes.length > 0 ? selectedGenes : null,
      });
      setSourceDataRes(res);
      setToastMessage(`Exported Source Data → ${res.xlsx_path}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateManuscript = async () => {
    setExporting(true);
    try {
      const res = await sidecarApi.exportManuscriptText({
        dataset_id: datasetSummary.dataset_id,
        analysis_id: deseqResult?.analysis_id ?? null,
        gsea_id: gseaResult?.gsea_id ?? null,
        chart_type: figChart,
        output_dir: '/tmp',
        style: chartStyles[figChart],
        custom_genes: selectedGenes.length > 0 ? selectedGenes : null,
      });
      setManuscriptRes(res);
      setToastMessage('Generated deterministic Methods, Results & Figure Legends.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateScripts = async () => {
    setExporting(true);
    try {
      const outDir = await pickOutputDirectory();
      const res = await sidecarApi.exportScripts({
        dataset_id: datasetSummary.dataset_id,
        analysis_id: deseqResult?.analysis_id ?? null,
        gsea_id: gseaResult?.gsea_id ?? null,
        output_dir: outDir || '/tmp/seqanalyst_scripts',
        style: chartStyles.volcano,
        custom_genes: selectedGenes.length > 0 ? selectedGenes : null,
      });
      setCodeRes(res);
      setToastMessage('Generated executable R and Python scripts.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleBatchZip = async () => {
    let zipPath: string | null = null;
    if (window.seqanalyst) {
      zipPath = await window.seqanalyst.saveFileDialog({
        title: 'Save Batch Publication Package (.zip)',
        defaultPath: `${datasetSummary.name.replace(/\s+/g, '_')}_publication_bundle.zip`,
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
      });
    } else {
      zipPath = `/tmp/${datasetSummary.name.replace(/\s+/g, '_')}_bundle.zip`;
    }
    if (!zipPath) return;

    setExporting(true);
    try {
      const chartSvgs: Record<string, string> = {};
      for (const item of CHART_CHOICES) {
        if (!hasChartData(item.id)) continue;
        const el = chartRefs.current[item.id];
        if (el) {
          chartSvgs[item.id] = serializeChartSvg(el, chartStyles[item.id]);
        }
      }
      const res = await sidecarApi.exportBatchZip({
        dataset_id: datasetSummary.dataset_id,
        analysis_id: deseqResult?.analysis_id ?? null,
        gsea_id: gseaResult?.gsea_id ?? null,
        output_zip_path: zipPath,
        chart_svgs: chartSvgs,
        export_formats: batchFormats.length > 0 ? batchFormats : ['svg'],
        dpi: batchDpi,
      });
      setBatchRes(res);
      setToastMessage(`Batch Export ZIP saved → ${res.zip_path}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const copyText = async (label: string, text: string) => {
    try {
      if (window.seqanalyst?.copyToClipboard) {
        await window.seqanalyst.copyToClipboard(text);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setToastMessage(`Copied ${label} to clipboard.`);
    } catch {
      await navigator.clipboard.writeText(text);
      setToastMessage(`Copied ${label} to clipboard.`);
    }
  };

  const openLocalPath = async (targetPath: string) => {
    if (window.seqanalyst?.openPath) {
      const res = await window.seqanalyst.openPath(targetPath);
      if (!res.ok && res.error) setErrorBanner(res.error);
    }
  };

  const handleExportSupplementary = async () => {
    let outPath = `/tmp/Supplementary_Data_RNAseq.xlsx`;
    if (window.seqanalyst) {
      const picked = await window.seqanalyst.saveFileDialog({
        title: 'Save Supplementary_Data_RNAseq.xlsx',
        defaultPath: 'Supplementary_Data_RNAseq.xlsx',
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
      });
      if (!picked) return;
      outPath = picked;
    }
    setExporting(true);
    try {
      const analysisIds = Array.from(
        new Set([
          ...(deseqResult ? [deseqResult.analysis_id] : []),
          ...Object.values(contrastAnalyses).map((r) => r.analysis_id),
        ])
      );
      const res = await sidecarApi.exportSupplementary({
        dataset_id: datasetSummary.dataset_id,
        analysis_ids: analysisIds,
        gsea_id: gseaResult?.gsea_id ?? null,
        output_path: outPath,
        include_health_qc: true,
        include_mechanisms: true,
        include_validation: true,
      });
      setSuppRes(res);
      setToastMessage(`Exported Supplementary Workbook → ${res.xlsx_path}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const attachedFastqPaths =
    datasetSummary.raw_fastq_paths && datasetSummary.raw_fastq_paths.length > 0
      ? datasetSummary.raw_fastq_paths
      : rawFastqPathsStore.length > 0
      ? rawFastqPathsStore
      : Array.from(
          new Set(
            fastqRows.flatMap((r) => [r.fastq_1, r.fastq_2].filter(Boolean))
          )
        );

  const attachedFastqMd5s =
    datasetSummary.fastq_md5s &&
    Object.keys(datasetSummary.fastq_md5s).length > 0
      ? datasetSummary.fastq_md5s
      : fastqMd5sStore;

  const handleExportGeoPack = async () => {
    const outDir = await pickOutputDirectory();
    if (!outDir) return;
    setExporting(true);
    try {
      const res = await sidecarApi.exportGeoPack({
        dataset_id: datasetSummary.dataset_id,
        output_dir: outDir,
        series_title: datasetSummary.name,
        organism: datasetSummary.species,
        raw_fastq_paths: attachedFastqPaths,
      });
      setGeoRes(res);
      setToastMessage(`Exported NCBI GEO Submission Pack → ${res.output_dir}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleExportNextflowBundle = async (writeToDisk: boolean) => {
    let outDir: string | null = null;
    if (writeToDisk) {
      outDir = await pickOutputDirectory();
      if (!outDir) return;
    }
    setExporting(true);
    try {
      const res = await sidecarApi.exportNextflowBundle({
        dataset_id: datasetSummary.dataset_id,
        output_dir: outDir,
        mode: nfMode,
        profile: nfProfile,
        pipeline_config: pipelineConfig,
      });
      setNfBundleRes(res);
      setToastMessage(
        outDir
          ? `Exported Nextflow reproducibility bundle → ${outDir}`
          : 'Generated Nextflow reproducibility bundle preview.'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const saveText = async (defaultName: string, content: string, ext: string) => {
    if (!window.seqanalyst) return;
    const p = await window.seqanalyst.saveFileDialog({
      title: `Save ${defaultName}`,
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (!p) return;
    const res = await window.seqanalyst.writeTextFile(p, content);
    if (res.ok) setToastMessage(`Saved → ${res.path}`);
    else setErrorBanner(res.error || 'Failed to save file');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Row 1: Export Figure + Source Data + Batch ZIP */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 10,
        }}
      >
        {/* Export Single Figure */}
        <div className="panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ImageDown size={13} />
              Export Publication Figure
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <select
              className="select"
              value={figChart}
              onChange={(e) => setFigChart(e.target.value as ChartTypeId)}
            >
              {CHART_CHOICES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                className="select"
                style={{ flex: 1 }}
                value={figFormat}
                onChange={(e) =>
                  setFigFormat(e.target.value as 'svg' | 'pdf' | 'png' | 'tiff')
                }
              >
                <option value="svg">Vector SVG (Editable Text)</option>
                <option value="pdf">Vector PDF (Liberation Sans)</option>
                <option value="png">Raster PNG</option>
                <option value="tiff">Publication TIFF</option>
              </select>
              <select
                className="select"
                value={figDpi}
                onChange={(e) =>
                  setFigDpi(Number(e.target.value) as 300 | 600 | 1200)
                }
              >
                <option value={300}>300 DPI</option>
                <option value={600}>600 DPI</option>
                <option value={1200}>1200 DPI</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={exporting}
              onClick={() => void handleExportSingleFigure()}
              data-testid="publish-export-figure-btn"
            >
              Export Figure...
            </button>
          </div>
        </div>

        {/* Source Data .xlsx */}
        <div className="panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FileSpreadsheet size={13} />
              Nature / Cell Source Data (.xlsx)
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <select
              className="select"
              value={sourceChart}
              onChange={(e) =>
                setSourceChart(e.target.value as ChartTypeId | 'all')
              }
            >
              <option value="all">All Charts &amp; Tables (Multi-Sheet Workbook)</option>
              {CHART_CHOICES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} Source Data
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={exporting}
              onClick={() => void handleExportSourceData()}
              data-testid="publish-source-data-btn"
            >
              Export Source Data .xlsx...
            </button>
            {sourceDataRes && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Saved: {sourceDataRes.xlsx_path}
                <br />
                Sheets: {sourceDataRes.sheet_names.join(', ')}
              </div>
            )}
          </div>
        </div>

        {/* Batch Export All (.zip) */}
        <div className="panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Archive size={13} />
              Batch Export All (.zip + Provenance)
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {(['svg', 'pdf', 'png'] as const).map((fmt) => (
                <label
                  key={fmt}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <input
                    type="checkbox"
                    checked={batchFormats.includes(fmt)}
                    onChange={(e) => {
                      setBatchFormats((prev) =>
                        e.target.checked
                          ? [...prev, fmt]
                          : prev.filter((x) => x !== fmt)
                      );
                    }}
                  />
                  {fmt.toUpperCase()}
                </label>
              ))}
              <select
                className="select"
                value={batchDpi}
                onChange={(e) =>
                  setBatchDpi(Number(e.target.value) as 300 | 600 | 1200)
                }
              >
                <option value={300}>300 DPI</option>
                <option value={600}>600 DPI</option>
                <option value={1200}>1200 DPI</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={exporting}
              onClick={() => void handleBatchZip()}
              data-testid="publish-batch-zip-btn"
            >
              Batch Export All (.zip)...
            </button>
            {batchRes && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Archive: {batchRes.zip_path} ({batchRes.included_files.length} files,
                includes seqanalyst_provenance.json)
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Deterministic Manuscript Text */}
      <div className="panel">
        <div className="panel-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <FileText size={13} />
            Deterministic Manuscript Methods, Results &amp; Figure Legend
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={exporting}
            onClick={() => void handleGenerateManuscript()}
            data-testid="generate-manuscript-btn"
          >
            Generate Manuscript Text
          </button>
        </div>
        <div className="panel-body">
          {!manuscriptRes ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Click &quot;Generate Manuscript Text&quot; to produce deterministic
              Methods, Results, and Figure Legends populated with your exact sample
              counts, fit mode, thresholds, DEG counts, and GSEA parameters.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              {(
                [
                  ['Methods', manuscriptRes.methods_text, 'methods.txt'],
                  ['Results', manuscriptRes.results_text, 'results.txt'],
                  ['Figure Legend', manuscriptRes.figure_legend_text, 'legend.txt'],
                ] as const
              ).map(([title, body, fname]) => (
                <div
                  key={title}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    padding: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{title}</strong>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void copyText(title, body)}
                      >
                        <Copy size={11} />
                        Copy
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void saveText(fname, body, 'txt')}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                  <textarea
                    className="input selectable"
                    readOnly
                    value={body}
                    style={{
                      height: 150,
                      padding: 6,
                      resize: 'vertical',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Executable R & Python Scripts */}
      <div className="panel">
        <div className="panel-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Code2 size={13} />
            Executable Reproducibility Scripts (R + Python)
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${codeTab === 'r' ? 'btn-primary' : ''}`}
              onClick={() => setCodeTab('r')}
            >
              R (tximport + DESeq2 + fgsea + ggplot2)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${codeTab === 'python' ? 'btn-primary' : ''}`}
              onClick={() => setCodeTab('python')}
            >
              Python (PyDESeq2 + gseapy)
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={exporting}
              onClick={() => void handleGenerateScripts()}
              data-testid="generate-scripts-btn"
            >
              Generate &amp; Export Scripts...
            </button>
          </div>
        </div>
        <div className="panel-body">
          {!codeRes ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Click &quot;Generate &amp; Export Scripts...&quot; to create standalone
              executable R and Python scripts matching your current analysis.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {codeTab === 'r'
                    ? codeRes.r_script_path || 'seqanalyst_analysis.R'
                    : codeRes.python_script_path || 'seqanalyst_analysis.py'}
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      void copyText(
                        codeTab === 'r' ? 'R Script' : 'Python Script',
                        codeTab === 'r' ? codeRes.r_script : codeRes.python_script
                      )
                    }
                  >
                    <Copy size={11} />
                    Copy
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      void saveText(
                        codeTab === 'r'
                          ? 'seqanalyst_analysis.R'
                          : 'seqanalyst_analysis.py',
                        codeTab === 'r' ? codeRes.r_script : codeRes.python_script,
                        codeTab === 'r' ? 'R' : 'py'
                      )
                    }
                  >
                    Save .{codeTab === 'r' ? 'R' : 'py'}
                  </button>
                </div>
              </div>
              <textarea
                className="input mono selectable"
                readOnly
                value={codeTab === 'r' ? codeRes.r_script : codeRes.python_script}
                style={{ height: 210, padding: 8, resize: 'vertical' }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Phase 2 Deliverables: Supplementary Workbook + NCBI GEO Submission Pack */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 10,
        }}
      >
        <div className="panel" data-testid="publish-supplementary-panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FileSpreadsheet size={13} />
              Supplementary_Data_RNAseq.xlsx (Publication Workbook)
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
              Multi-tab journal-ready Excel workbook bundling Methods parameters,
              Sample QC &amp; Health, Full DESeq2 results, GSEA Pathways &amp; Themes,
              TF/Pathway activities, and Validation Shortlist &amp; Housekeeping audit.
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting}
                onClick={() => void handleExportSupplementary()}
                data-testid="publish-supplementary-btn"
              >
                Export Supplementary_Data_RNAseq.xlsx...
              </button>
              {suppRes && window.seqanalyst?.openPath && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void openLocalPath(suppRes.xlsx_path)}
                >
                  <ExternalLink size={12} />
                  Open Workbook
                </button>
              )}
            </div>
            {suppRes && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Saved: {suppRes.xlsx_path}
                <br />
                Sheets ({suppRes.sheet_names.length}): {suppRes.sheet_names.join(', ')}
              </div>
            )}
          </div>
        </div>

        <div className="panel" data-testid="publish-geo-panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Database size={13} />
              NCBI GEO Submission Prep Pack
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
              Generates processed counts matrix, MD5 checksum table scaffold, and
              pre-filled NCBI GEO Series/Sample metadata workbook ready for upload.
            </div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Attached FASTQs: {attachedFastqPaths.length} • Precomputed MD5s:{' '}
              {Object.keys(attachedFastqMd5s).length}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting}
                onClick={() => void handleExportGeoPack()}
                data-testid="publish-geo-pack-btn"
              >
                Export NCBI GEO Submission Pack...
              </button>
              {geoRes && window.seqanalyst?.openPath && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void openLocalPath(geoRes.output_dir)}
                >
                  <ExternalLink size={12} />
                  Open Folder
                </button>
              )}
            </div>
            {geoRes && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Folder: {geoRes.output_dir}
                <br />
                Files: {geoRes.included_files.join(', ')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Phase 3 Deliverable: Nextflow Reproducibility Bundle */}
      <div className="panel" data-testid="publish-nextflow-bundle-panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Workflow size={13} />
            Nextflow Reproducibility Bundle (samplesheet.csv, params.json, nextflow.config)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              className="select"
              value={nfMode}
              onChange={(e) => setNfMode(e.target.value as PipelineMode)}
              data-testid="nextflow-bundle-mode-select"
            >
              <option value="salmonflow_dsl2">Mode 1: SalmonFlow-DSL2</option>
              <option value="nfcore_rnaseq">Mode 2: nf-core/rnaseq v3</option>
            </select>
            <select
              className="select"
              value={nfProfile}
              onChange={(e) => setNfProfile(e.target.value as ContainerProfile)}
              data-testid="nextflow-bundle-profile-select"
            >
              <option value="docker">docker</option>
              <option value="podman">podman</option>
              <option value="singularity">singularity</option>
              <option value="apptainer">apptainer</option>
              <option value="conda">conda</option>
              <option value="direct_docker">direct_docker</option>
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={exporting}
              onClick={() => void handleExportNextflowBundle(false)}
              data-testid="preview-nextflow-bundle-btn"
            >
              Preview Bundle
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={exporting}
              onClick={() => void handleExportNextflowBundle(true)}
              data-testid="publish-nextflow-bundle-btn"
            >
              Export Nextflow Bundle...
            </button>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {!nfBundleRes ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Generate or export a reproducible Nextflow bundle containing{' '}
              <span className="mono">samplesheet.csv</span>,{' '}
              <span className="mono">params.json</span>,{' '}
              <span className="mono">nextflow.config</span>, and exact CLI launch
              command.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontWeight: 600, fontSize: 11 }}>Launch Command:</span>
                <input
                  readOnly
                  className="input mono selectable"
                  style={{ flex: 1 }}
                  value={nfBundleRes.launch_command}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    void copyText('Nextflow Launch Command', nfBundleRes.launch_command)
                  }
                >
                  <Copy size={11} />
                  Copy
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {(
                    [
                      ['samplesheet', 'samplesheet.csv'],
                      ['params', 'params.json'],
                      ['config', 'nextflow.config'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`btn btn-sm ${nfFileTab === id ? 'btn-primary' : ''}`}
                      onClick={() => setNfFileTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const content =
                        nfFileTab === 'samplesheet'
                          ? nfBundleRes.samplesheet_csv
                          : nfFileTab === 'params'
                          ? nfBundleRes.params_json
                          : nfBundleRes.nextflow_config;
                      void copyText(nfFileTab, content);
                    }}
                  >
                    <Copy size={11} />
                    Copy File
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const [fname, ext, content] =
                        nfFileTab === 'samplesheet'
                          ? ['samplesheet.csv', 'csv', nfBundleRes.samplesheet_csv]
                          : nfFileTab === 'params'
                          ? ['params.json', 'json', nfBundleRes.params_json]
                          : ['nextflow.config', 'config', nfBundleRes.nextflow_config];
                      void saveText(fname, content, ext);
                    }}
                  >
                    Save File
                  </button>
                </div>
              </div>

              <pre
                className="mono selectable"
                style={{
                  margin: 0,
                  padding: 8,
                  maxHeight: 190,
                  overflow: 'auto',
                  background: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-chrome)',
                  fontSize: 11,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {nfFileTab === 'samplesheet'
                  ? nfBundleRes.samplesheet_csv
                  : nfFileTab === 'params'
                  ? nfBundleRes.params_json
                  : nfBundleRes.nextflow_config}
              </pre>

              {nfBundleRes.written_files.length > 0 && (
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                  Written: {nfBundleRes.written_files.join(', ')}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Reviewer #2 Defense Card & Data/Code Availability */}
      <div className="panel" data-testid="reviewer-defense-panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <BookOpenCheck size={13} />
            Reviewer #2 Defense Card &amp; Availability Statements
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              className="input mono"
              style={{ width: 170 }}
              placeholder="Optional Accession (e.g. GSE...)"
              value={repoAccession}
              onChange={(e) => setRepoAccession(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={exporting}
              onClick={() => void fetchReviewerDefense(repoAccession.trim() || null)}
              data-testid="generate-reviewer-defense-btn"
            >
              <ShieldCheck size={11} />
              Generate Defense Card
            </button>
            {reviewerDefense && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  void saveText(
                    'reviewer_defense_card.md',
                    reviewerDefense.combined_markdown,
                    'md'
                  )
                }
              >
                Save .md
              </button>
            )}
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!reviewerDefense ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Click &quot;Generate Defense Card&quot; to produce quantitative
              rebuttal Q&amp;As (sample power, batch correction, outlier fragility,
              housekeeping controls, multiple-testing rigor) plus ready-to-paste Data
              and Code Availability statements.
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                  gap: 8,
                }}
              >
                {reviewerDefense.defense_points.map((pt, idx) => (
                  <div
                    key={idx}
                    style={{
                      border: '1px solid var(--border-chrome)',
                      padding: 8,
                      background: 'var(--bg-surface-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <strong>{pt.topic}</strong>
                      <span
                        className={`badge ${
                          pt.status === 'strong'
                            ? 'badge-success'
                            : pt.status === 'caution'
                            ? 'badge-warning'
                            : 'badge-alert'
                        }`}
                      >
                        {pt.status.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      Concern: {pt.reviewer_concern}
                    </div>
                    <div className="selectable" style={{ fontSize: 11.5 }}>
                      {pt.response_text}
                    </div>
                    {Object.keys(pt.evidence_metrics).length > 0 && (
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {Object.entries(pt.evidence_metrics)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(' • ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {(
                  [
                    ['Data Availability Statement', reviewerDefense.data_availability_text],
                    ['Code Availability Statement', reviewerDefense.code_availability_text],
                  ] as const
                ).map(([label, text]) => (
                  <div
                    key={label}
                    style={{
                      border: '1px solid var(--border-subtle)',
                      padding: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{label}</strong>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void copyText(label, text)}
                        data-testid={`copy-${label.toLowerCase().replace(/\s+/g, '-')}`}
                      >
                        <Copy size={11} />
                        Copy
                      </button>
                    </div>
                    <textarea
                      className="input selectable"
                      readOnly
                      value={text}
                      style={{ height: 95, padding: 6, resize: 'vertical', fontFamily: 'inherit' }}
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
