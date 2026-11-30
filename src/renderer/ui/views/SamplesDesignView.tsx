import React, { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { DeseqEngine, DeseqFitMode, RRuntimeMode } from '@shared/types';
import {
  formatContrastOrientationLabel,
  useSeqAnalystStore,
} from '@store/useSeqAnalystStore';
import { InsightBanner } from '../components/InsightBanner';

export const SamplesDesignView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const sampleMetadata = useSeqAnalystStore((s) => s.sampleMetadata);
  const activeContrast = useSeqAnalystStore((s) => s.activeContrast);
  const deseqParams = useSeqAnalystStore((s) => s.deseqParams);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const rBridgeStatus = useSeqAnalystStore((s) => s.rBridgeStatus);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const toggleSampleExcluded = useSeqAnalystStore((s) => s.toggleSampleExcluded);
  const updateSampleField = useSeqAnalystStore((s) => s.updateSampleField);
  const setActiveContrast = useSeqAnalystStore((s) => s.setActiveContrast);
  const flipContrastOrientation = useSeqAnalystStore(
    (s) => s.flipContrastOrientation
  );
  const updateDeseqParams = useSeqAnalystStore((s) => s.updateDeseqParams);
  const addBatchToFormula = useSeqAnalystStore((s) => s.addBatchToFormula);
  const runDeseqAnalysis = useSeqAnalystStore((s) => s.runDeseqAnalysis);
  const runExploratoryAnalysis = useSeqAnalystStore(
    (s) => s.runExploratoryAnalysis
  );
  const refreshRBridgeStatus = useSeqAnalystStore(
    (s) => s.refreshRBridgeStatus
  );

  useEffect(() => {
    if (rBridgeStatus === null) {
      void refreshRBridgeStatus();
    }
  }, [rBridgeStatus, refreshRBridgeStatus]);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          No dataset loaded yet. Use the Project Hub to load the Demo RNA-seq
          Dataset or import your files.
        </div>
      </div>
    );
  }

  const verification =
    deseqResult?.contrast_verification ?? datasetSummary.contrast_verification;
  const activeSamples = sampleMetadata.filter((s) => !s.excluded);
  const excludedSamples = sampleMetadata.filter((s) => s.excluded);
  const fitSummary = deseqResult?.fit_summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <InsightBanner cards={datasetSummary.insight_cards} />

      {/* Contrast Direction Verifier Banner */}
      {verification && (
        <div
          className="panel"
          data-testid="contrast-verifier-banner"
          style={{
            borderColor: verification.is_flipped ? '#d97706' : '#16a34a',
          }}
        >
          <div
            className="panel-body"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {verification.is_flipped ? (
                <AlertTriangle size={16} color="#d97706" />
              ) : (
                <ShieldCheck size={16} color="#16a34a" />
              )}
              <div>
                <div style={{ fontWeight: 700 }}>
                  Contrast Direction Verifier ({verification.confidence} confidence • r
                  = {verification.pearson_r.toFixed(3)}, ρ ={' '}
                  {verification.spearman_rho.toFixed(3)})
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {verification.message}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={`btn ${verification.is_flipped ? 'btn-primary' : ''}`}
              onClick={() => flipContrastOrientation()}
              data-testid="flip-contrast-btn"
            >
              <ArrowLeftRight size={12} />
              Flip Contrast Sign
            </button>
          </div>
        </div>
      )}

      {/* Hygiene & Ingestion Summary Strip */}
      <div
        className="panel"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>
            <strong>Dataset:</strong> {datasetSummary.name}
          </span>
          <span className="mono">
            Source: <strong>{datasetSummary.source_type}</strong>
          </span>
          <span className="mono">
            Genes: {datasetSummary.n_genes_raw.toLocaleString()} →{' '}
            <strong>{datasetSummary.n_genes_after_hygiene.toLocaleString()}</strong>
          </span>
          {datasetSummary.duplicates_collapsed > 0 && (
            <span className="badge badge-info">
              {datasetSummary.duplicates_collapsed} Ensembl duplicates summed
            </span>
          )}
          {datasetSummary.par_y_genes_preserved.length > 0 && (
            <span className="badge badge-success">
              {datasetSummary.par_y_genes_preserved.length} _PAR_Y preserved
            </span>
          )}
        </div>
        {staleFlags.exploratory && datasetSummary.source_type !== 'idep_deseq2' && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={Boolean(busyTask)}
            onClick={() => void runExploratoryAnalysis()}
          >
            Refresh PCA &amp; QC
          </button>
        )}
      </div>

      {/* Main 2-column layout: Sample Metadata Table + Design/Fit Builder */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(420px, 1.35fr) minmax(340px, 1fr)',
          gap: 10,
          alignItems: 'start',
        }}
      >
        {/* Editable Sample Metadata Table */}
        <div className="panel">
          <div className="panel-header">
            <span>
              Sample Metadata ({activeSamples.length} active /{' '}
              {excludedSamples.length} excluded)
            </span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Inline editable
            </span>
          </div>
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sample ID</th>
                  <th>Condition</th>
                  <th>Batch</th>
                  <th>Sex</th>
                  <th>Rep</th>
                  <th style={{ textAlign: 'center' }}>Exclude</th>
                </tr>
              </thead>
              <tbody>
                {sampleMetadata.map((row) => (
                  <tr
                    key={row.sample_id}
                    style={{ opacity: row.excluded ? 0.52 : 1 }}
                    data-testid={`sample-row-${row.sample_id}`}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {row.sample_id}
                    </td>
                    <td>
                      <input
                        className="input"
                        style={{ width: '100%', minWidth: 95 }}
                        value={row.condition}
                        onChange={(e) =>
                          updateSampleField(row.sample_id, {
                            condition: e.target.value,
                          })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        style={{ width: 65 }}
                        value={row.batch ?? ''}
                        placeholder="—"
                        onChange={(e) =>
                          updateSampleField(row.sample_id, {
                            batch: e.target.value || null,
                          })
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="select"
                        value={row.sex ?? 'Unknown'}
                        onChange={(e) =>
                          updateSampleField(row.sample_id, {
                            sex: e.target.value as 'M' | 'F' | 'Unknown',
                          })
                        }
                      >
                        <option value="M">M</option>
                        <option value="F">F</option>
                        <option value="Unknown">Unknown</option>
                      </select>
                    </td>
                    <td className="mono">{row.replicate ?? '—'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={row.excluded}
                        onChange={() => toggleSampleExcluded(row.sample_id)}
                        aria-label={`Exclude ${row.sample_id}`}
                        data-testid={`exclude-sample-${row.sample_id}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Design Formula, Fit Mode & Live Fit Mode Summary */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="panel">
            <div className="panel-header">
              <span>DESeq2 Model &amp; Contrast Configuration</span>
              {staleFlags.deseq && (
                <span className="badge badge-warning">Re-run needed</span>
              )}
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {/* Contrast Selector */}
              <div>
                <div style={{ fontWeight: 600, marginBottom: 3 }}>
                  Active Contrast (Treatment vs Control)
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    className="select"
                    style={{ flex: 1 }}
                    value={activeContrast?.id ?? ''}
                    onChange={(e) => {
                      const found = datasetSummary.available_contrasts.find(
                        (c) => c.id === e.target.value
                      );
                      if (found) setActiveContrast(found);
                    }}
                    data-testid="contrast-selector"
                  >
                    {datasetSummary.available_contrasts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.treatment} vs {c.control} ({c.factor})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => flipContrastOrientation()}
                    title="Swap Treatment and Control orientation"
                  >
                    <ArrowLeftRight size={12} />
                    Swap
                  </button>
                </div>
                <div
                  className="mono"
                  style={{
                    marginTop: 4,
                    padding: '4px 6px',
                    background: 'var(--bg-surface-muted)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 11,
                  }}
                >
                  {formatContrastOrientationLabel(activeContrast)}
                </div>
              </div>

              {/* Statistical Engine Toggle (PyDESeq2 vs Bioconductor R) */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 4,
                  }}
                >
                  <span style={{ fontWeight: 600 }}>Differential Expression Engine</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void refreshRBridgeStatus()}
                    title="Re-check local R / Bioconductor Docker bridge"
                  >
                    <RefreshCw size={10} />
                    Re-check R
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {(
                    [
                      {
                        engine: 'pydeseq2' as DeseqEngine,
                        title: 'PyDESeq2 (Offline)',
                        desc: 'Zero external deps; Global & Pairwise Wald + apeglm-style MAP.',
                        disabled: false,
                        tooltip: 'Always available offline Python DESeq2 engine',
                      },
                      {
                        engine: 'bioconductor_r' as DeseqEngine,
                        title: 'Bioconductor DESeq2 (R / Container)',
                        desc: rBridgeStatus?.available
                          ? `${rBridgeStatus.mode === 'docker_r' ? 'Docker' : 'Local R'} ${
                              rBridgeStatus.r_version ?? ''
                            } • exact apeglm + fgsea`
                          : 'Requires local R (DESeq2/apeglm/fgsea) or seqanalyst-pipeline Docker.',
                        disabled:
                          rBridgeStatus?.available !== true ||
                          datasetSummary.source_type === 'idep_deseq2',
                        tooltip:
                          rBridgeStatus?.available === true
                            ? 'Run exact Bioconductor DESeq2 + apeglm + fgsea'
                            : rBridgeStatus?.message ||
                              'Bioconductor R bridge unavailable: install local R (DESeq2, apeglm, fgsea) or pull seqanalyst-pipeline Docker container.',
                      },
                    ] as const
                  ).map((item) => {
                    const active = (deseqParams.engine ?? 'pydeseq2') === item.engine;
                    return (
                      <button
                        key={item.engine}
                        type="button"
                        disabled={item.disabled}
                        title={item.tooltip}
                        onClick={() => updateDeseqParams({ engine: item.engine })}
                        data-testid={`deseq-engine-${item.engine}`}
                        style={{
                          textAlign: 'left',
                          padding: 7,
                          border: active
                            ? '1px solid var(--accent-primary)'
                            : '1px solid var(--border-chrome)',
                          background: active
                            ? 'var(--bg-selected)'
                            : 'var(--bg-surface)',
                          opacity: item.disabled ? 0.55 : 1,
                          borderRadius: 2,
                          cursor: item.disabled ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 11.5 }}>
                          {item.title}
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: 'var(--text-secondary)',
                            marginTop: 2,
                          }}
                        >
                          {item.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {rBridgeStatus?.available !== true && (
                  <div
                    style={{
                      fontSize: 10.5,
                      color: 'var(--text-muted)',
                      marginTop: 3,
                    }}
                  >
                    {rBridgeStatus?.message ||
                      'Bioconductor R unavailable: install R with DESeq2/apeglm/fgsea or pull seqanalyst-pipeline Docker container.'}
                  </div>
                )}
                {(deseqParams.engine ?? 'pydeseq2') === 'bioconductor_r' &&
                  rBridgeStatus?.available === true && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginTop: 5,
                      }}
                    >
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 11 }}>R Runtime:</span>
                        <select
                          className="select"
                          value={deseqParams.r_runtime ?? 'auto'}
                          onChange={(e) => {
                            const nextRt = e.target.value as RRuntimeMode;
                            updateDeseqParams({ r_runtime: nextRt });
                            void refreshRBridgeStatus(nextRt);
                          }}
                        >
                          <option value="auto">Auto (Local R -&gt; Docker)</option>
                          <option value="local">Local Rscript</option>
                          <option value="docker">Docker Container</option>
                        </select>
                      </label>
                      <span className="badge badge-info mono">
                        {rBridgeStatus.mode}
                        {rBridgeStatus.r_version ? ` • ${rBridgeStatus.r_version}` : ''}
                      </span>
                    </div>
                  )}
              </div>

              {/* Global vs Pairwise Fit Mode Selector */}
              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  PyDESeq2 Fit Mode
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {(
                    [
                      {
                        mode: 'global' as DeseqFitMode,
                        title: 'Global Fit',
                        desc: 'Shared dispersion across all active samples; supports + batch & interactions.',
                      },
                      {
                        mode: 'pairwise' as DeseqFitMode,
                        title: 'Pairwise Fit',
                        desc: 'Independent model per contrast; isolates two groups from unrelated variance.',
                      },
                    ] as const
                  ).map((item) => {
                    const active = deseqParams.fit_mode === item.mode;
                    return (
                      <button
                        key={item.mode}
                        type="button"
                        onClick={() => updateDeseqParams({ fit_mode: item.mode })}
                        data-testid={`fit-mode-${item.mode}`}
                        style={{
                          textAlign: 'left',
                          padding: 7,
                          border: active
                            ? '1px solid var(--accent-primary)'
                            : '1px solid var(--border-chrome)',
                          background: active
                            ? 'var(--bg-selected)'
                            : 'var(--bg-surface)',
                          borderRadius: 2,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 11.5 }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {item.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Design Formula */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 3,
                  }}
                >
                  <span style={{ fontWeight: 600 }}>Design Formula</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        updateDeseqParams({ design_formula: '~ condition' })
                      }
                    >
                      ~ condition
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => addBatchToFormula()}
                    >
                      + batch
                    </button>
                  </div>
                </div>
                <input
                  className="input mono"
                  style={{ width: '100%' }}
                  value={deseqParams.design_formula}
                  onChange={(e) =>
                    updateDeseqParams({ design_formula: e.target.value })
                  }
                  data-testid="design-formula-input"
                />
              </div>

              {/* Thresholds & Statistical Toggles */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr',
                  gap: 6,
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 11 }}>FDR (alpha)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.0001"
                    max="0.5"
                    className="input mono"
                    value={deseqParams.alpha}
                    onChange={(e) =>
                      updateDeseqParams({
                        alpha: Math.max(1e-6, Number(e.target.value) || 0.05),
                      })
                    }
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 11 }}>Display |log₂FC|</span>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    className="input mono"
                    value={deseqParams.display_lfc_cutoff}
                    onChange={(e) =>
                      updateDeseqParams({
                        display_lfc_cutoff: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 11 }}>Wald lfcThreshold</span>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    className="input mono"
                    value={deseqParams.lfc_threshold}
                    onChange={(e) =>
                      updateDeseqParams({
                        lfc_threshold: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>
              </div>

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={deseqParams.independent_filtering}
                    onChange={(e) =>
                      updateDeseqParams({ independent_filtering: e.target.checked })
                    }
                  />
                  Independent Filtering
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={deseqParams.cooks_filter}
                    onChange={(e) =>
                      updateDeseqParams({ cooks_filter: e.target.checked })
                    }
                  />
                  Cook&apos;s Outlier Filter
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={deseqParams.compute_shrinkage}
                    onChange={(e) =>
                      updateDeseqParams({ compute_shrinkage: e.target.checked })
                    }
                  />
                  LFC Shrinkage
                </label>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                disabled={!activeContrast || Boolean(busyTask)}
                onClick={() => void runDeseqAnalysis()}
                data-testid="run-deseq-btn"
              >
                <Play size={12} />
                Run{' '}
                {(deseqParams.engine ?? 'pydeseq2') === 'bioconductor_r'
                  ? 'Bioconductor DESeq2'
                  : 'PyDESeq2'}{' '}
                ({deseqParams.fit_mode === 'global' ? 'Global' : 'Pairwise'})
              </button>
            </div>
          </div>

          {/* Live Fit Mode Summary */}
          <div className="panel" data-testid="fit-mode-summary">
            <div className="panel-header">
              <span>Live Fit Mode Summary</span>
              {fitSummary ? (
                <span className="badge badge-success">
                  <CheckCircle2 size={11} />
                  Fitted
                </span>
              ) : (
                <span className="badge badge-neutral">Pending</span>
              )}
            </div>
            <div className="panel-body mono" style={{ fontSize: 11, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <div>
                Mode: <strong>{fitSummary?.fit_mode ?? deseqParams.fit_mode}</strong>
              </div>
              <div>
                Formula: <strong>{fitSummary?.design_formula ?? deseqParams.design_formula}</strong>
              </div>
              <div>
                Samples included:{' '}
                <strong>
                  {fitSummary
                    ? fitSummary.samples_included.length
                    : deseqParams.fit_mode === 'pairwise' && activeContrast
                    ? activeSamples.filter(
                        (s) =>
                          s.condition === activeContrast.treatment ||
                          s.condition === activeContrast.control
                      ).length
                    : activeSamples.length}
                </strong>
              </div>
              <div>
                Genes tested:{' '}
                <strong>
                  {fitSummary ? fitSummary.n_genes_tested.toLocaleString() : '—'}
                </strong>
              </div>
              <div>
                Treatment / Control n:{' '}
                <strong>
                  {fitSummary
                    ? `${fitSummary.n_treatment} vs ${fitSummary.n_control}`
                    : activeContrast
                    ? `${activeSamples.filter((s) => s.condition === activeContrast.treatment).length} vs ${activeSamples.filter((s) => s.condition === activeContrast.control).length}`
                    : '—'}
                </strong>
              </div>
              <div>
                Shrinkage:{' '}
                <strong>{fitSummary?.shrinkage_method ?? (deseqParams.compute_shrinkage ? 'apeglm/normal' : 'none')}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
