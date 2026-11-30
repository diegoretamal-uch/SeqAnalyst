import React from 'react';
import { FolderOpen, Play, Save, Sparkles } from 'lucide-react';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface ContextualRibbonProps {
  onOpenWorkspace: () => Promise<void>;
  onSaveWorkspace: () => Promise<void>;
}

export const ContextualRibbon: React.FC<ContextualRibbonProps> = ({
  onOpenWorkspace,
  onSaveWorkspace,
}) => {
  const activeSection = useSeqAnalystStore((s) => s.activeSection);
  const projectName = useSeqAnalystStore((s) => s.projectName);
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const loadDemoDataset = useSeqAnalystStore((s) => s.loadDemoDataset);
  const runExploratoryAnalysis = useSeqAnalystStore(
    (s) => s.runExploratoryAnalysis
  );
  const runDeseqAnalysis = useSeqAnalystStore((s) => s.runDeseqAnalysis);
  const runGseaAnalysis = useSeqAnalystStore((s) => s.runGseaAnalysis);
  const runHealthScorecard = useSeqAnalystStore((s) => s.runHealthScorecard);
  const runMechanismsActivity = useSeqAnalystStore((s) => s.runMechanismsActivity);
  const runValidationShortlist = useSeqAnalystStore((s) => s.runValidationShortlist);
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  const anyStale =
    staleFlags.exploratory ||
    staleFlags.deseq ||
    staleFlags.heatmap ||
    staleFlags.gsea;

  const handlePrimaryRun = () => {
    if (!datasetSummary) {
      void loadDemoDataset('counts');
      return;
    }
    if (activeSection === 'upstream_pipeline') {
      setActiveSection('upstream_pipeline');
    } else if (activeSection === 'counts_pca') {
      void runExploratoryAnalysis();
    } else if (activeSection === 'health_scorecard') {
      void runHealthScorecard(true);
    } else if (activeSection === 'gsea') {
      void runGseaAnalysis();
    } else if (activeSection === 'mechanisms') {
      void runMechanismsActivity();
    } else if (activeSection === 'validation') {
      void runValidationShortlist();
    } else {
      void runDeseqAnalysis();
    }
  };

  return (
    <div className="ribbon-bar">
      {/* Left: Project + Dataset Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontWeight: 700, fontSize: 12.5 }}>
            {projectName}
          </div>
          <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            {datasetSummary
              ? `${datasetSummary.species.toUpperCase()} • ${
                  datasetSummary.samples.length
                } samples • ${datasetSummary.n_genes_after_hygiene.toLocaleString()} genes`
              : 'No dataset loaded — select an Entry Point or Load Demo'}
          </div>
        </div>

        {deseqResult && (
          <span className="badge badge-neutral mono">
            DEGs: ↑{deseqResult.n_up} / ↓{deseqResult.n_down} (FDR ≤{' '}
            {deseqResult.alpha})
          </span>
        )}
        {gseaResult && (
          <span className="badge badge-neutral mono">
            GSEA: {gseaResult.n_significant} sig ({gseaResult.collection_id})
          </span>
        )}
      </div>

      {/* Right: Contextual Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          className="btn"
          onClick={() => void onOpenWorkspace()}
        >
          <FolderOpen size={12} />
          Open
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => void onSaveWorkspace()}
          data-testid="ribbon-save-btn"
        >
          <Save size={12} />
          Save .seqanalyst
        </button>

        {!datasetSummary ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(busyTask)}
            onClick={() => void loadDemoDataset('counts')}
          >
            <Sparkles size={12} />
            Load Demo Dataset
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`btn ${anyStale ? 'btn-primary' : ''}`}
              disabled={Boolean(busyTask)}
              onClick={handlePrimaryRun}
            >
              <Play size={12} />
              {activeSection === 'upstream_pipeline'
                ? 'Upstream Pipeline'
                : activeSection === 'counts_pca'
                ? 'Run PCA & QC'
                : activeSection === 'health_scorecard'
                ? 'Run Health Check'
                : activeSection === 'gsea'
                ? 'Run GSEA'
                : activeSection === 'mechanisms'
                ? 'Run Mechanisms'
                : activeSection === 'validation'
                ? 'Rank Shortlist'
                : 'Run PyDESeq2'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setActiveSection('publish')}
            >
              Publish...
            </button>
          </>
        )}
      </div>
    </div>
  );
};
