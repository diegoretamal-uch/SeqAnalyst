import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileArchive,
  FlaskConical,
  GitBranch,
  GitCompare,
  Home,
  LayoutGrid,
  Palette,
  ScatterChart,
  ShieldAlert,
  Sliders,
  TestTube2,
  Workflow,
} from 'lucide-react';
import {
  formatContrastOrientationLabel,
  useSeqAnalystStore,
  WorkspaceSectionId,
} from '@store/useSeqAnalystStore';

export const LeftNavigator: React.FC = () => {
  const activeSection = useSeqAnalystStore((s) => s.activeSection);
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const sampleMetadata = useSeqAnalystStore((s) => s.sampleMetadata);
  const activeContrast = useSeqAnalystStore((s) => s.activeContrast);
  const deseqParams = useSeqAnalystStore((s) => s.deseqParams);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const healthScorecard = useSeqAnalystStore((s) => s.healthScorecard);
  const mechanismsActivity = useSeqAnalystStore((s) => s.mechanismsActivity);
  const validationShortlist = useSeqAnalystStore((s) => s.validationShortlist);
  const fastqRows = useSeqAnalystStore((s) => s.fastqRows);
  const pipelineStatus = useSeqAnalystStore((s) => s.pipelineStatus);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const contrastFooterCollapsed = useSeqAnalystStore(
    (s) => s.contrastFooterCollapsed
  );
  const setContrastFooterCollapsed = useSeqAnalystStore(
    (s) => s.setContrastFooterCollapsed
  );
  const flipContrastOrientation = useSeqAnalystStore(
    (s) => s.flipContrastOrientation
  );

  const navGroups: Array<{
    group: string;
    items: Array<{
      id: WorkspaceSectionId;
      label: string;
      icon: React.ReactNode;
      badge?: string;
      stale?: boolean;
    }>;
  }> = [
    {
      group: 'Start',
      items: [
        { id: 'welcome', label: 'Project Hub & Import', icon: <Home size={13} /> },
        {
          id: 'upstream_pipeline',
          label: 'Upstream FASTQ',
          icon: <Workflow size={13} />,
          badge:
            pipelineStatus === 'running'
              ? 'Running'
              : pipelineStatus === 'completed'
              ? 'Done'
              : fastqRows.length > 0
              ? `${fastqRows.length}`
              : undefined,
        },
      ],
    },
    {
      group: '1. Data & Health',
      items: [
        {
          id: 'samples',
          label: 'Samples & Design',
          icon: <Sliders size={13} />,
          badge: datasetSummary ? `${sampleMetadata.filter((s) => !s.excluded).length}` : undefined,
        },
        {
          id: 'counts_pca',
          label: 'Counts & PCA',
          icon: <ScatterChart size={13} />,
          stale: staleFlags.exploratory,
        },
        {
          id: 'health_scorecard',
          label: 'Health Scorecard & QC',
          icon: healthScorecard?.overall_status === 'fail' ? <ShieldAlert size={13} /> : <Activity size={13} />,
          badge: healthScorecard ? `${Math.round(healthScorecard.health_score)}` : undefined,
        },
      ],
    },
    {
      group: '2. Differential Expression',
      items: [
        {
          id: 'differential',
          label: 'DE Table, Volcano & MA',
          icon: <FlaskConical size={13} />,
          badge: deseqResult ? `${deseqResult.n_up + deseqResult.n_down}` : undefined,
          stale: staleFlags.deseq,
        },
        {
          id: 'multi_contrast',
          label: 'Multi-Contrast (4Q / Venn)',
          icon: <GitCompare size={13} />,
        },
      ],
    },
    {
      group: '3. Pathways & Mechanisms',
      items: [
        {
          id: 'gsea',
          label: 'GSEA, Themes & ORA',
          icon: <GitBranch size={13} />,
          badge: gseaResult ? `${gseaResult.n_significant}` : undefined,
          stale: staleFlags.gsea,
        },
        {
          id: 'mechanisms',
          label: 'TFs, Pathways & Cell Types',
          icon: <Cpu size={13} />,
          badge: mechanismsActivity ? `${mechanismsActivity.tf_activities.length}` : undefined,
        },
        {
          id: 'validation',
          label: 'Wet-Lab Shortlist & HK',
          icon: <TestTube2 size={13} />,
          badge: validationShortlist ? `${validationShortlist.candidates.length}` : undefined,
        },
      ],
    },
    {
      group: '4. Figures & Submission',
      items: [
        {
          id: 'figure_studio',
          label: 'Figure Studio (8 Charts)',
          icon: <Palette size={13} />,
        },
        {
          id: 'layout_studio',
          label: 'Layout Studio (Multi-Panel)',
          icon: <LayoutGrid size={13} />,
        },
        {
          id: 'publish',
          label: '1-Click Publish & GEO',
          icon: <FileArchive size={13} />,
        },
      ],
    },
  ];

  const activeWarnings: string[] = [];
  if (datasetSummary?.warnings?.length) {
    activeWarnings.push(...datasetSummary.warnings);
  }
  if (healthScorecard?.design_guardrails?.warnings?.length) {
    activeWarnings.push(...healthScorecard.design_guardrails.warnings);
  }
  const excludedCount = sampleMetadata.filter((s) => s.excluded).length;
  if (excludedCount > 0) {
    activeWarnings.push(`${excludedCount} sample(s) excluded from model.`);
  }
  if (staleFlags.deseq && datasetSummary) {
    activeWarnings.push('Design/samples changed — PyDESeq2 re-run pending.');
  }
  if (staleFlags.gsea && deseqResult) {
    activeWarnings.push('GSEA results out of sync — re-run GSEA.');
  }

  return (
    <aside className="left-navigator" data-testid="left-navigator">
      <nav className="nav-tree">
        {navGroups.map((grp) => (
          <div key={grp.group}>
            <div className="nav-group-label">{grp.group}</div>
            {grp.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeSection === item.id ? 'active' : ''}`}
                onClick={() => setActiveSection(item.id)}
                data-testid={`nav-${item.id}`}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {item.stale && (
                    <span
                      title="Recompute pending"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: '#d97706',
                        display: 'inline-block',
                      }}
                    />
                  )}
                  {item.badge !== undefined && (
                    <span className="badge badge-neutral mono">{item.badge}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      {/* Collapsible Live Contrast & Guardrail Footer */}
      <div className="contrast-footer" data-testid="live-contrast-footer">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 11,
          }}
          onClick={() => setContrastFooterCollapsed(!contrastFooterCollapsed)}
        >
          <span>Live Contrast &amp; Guardrails</span>
          {contrastFooterCollapsed ? (
            <ChevronUp size={13} />
          ) : (
            <ChevronDown size={13} />
          )}
        </div>

        {!contrastFooterCollapsed && (
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              style={{
                padding: '5px 6px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-chrome)',
                fontSize: 11,
              }}
              data-testid="contrast-orientation-text"
            >
              {formatContrastOrientationLabel(activeContrast)}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
              <span className="badge badge-neutral mono">
                {deseqParams.fit_mode === 'global' ? 'Global Fit' : 'Pairwise Fit'}
              </span>
              {activeContrast && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => flipContrastOrientation()}
                >
                  <ArrowLeftRight size={10} />
                  Flip Sign
                </button>
              )}
            </div>

            {activeWarnings.length > 0 && (
              <div
                style={{
                  padding: '4px 6px',
                  background: 'var(--badge-warn-bg)',
                  color: 'var(--badge-warn-fg)',
                  fontSize: 10.5,
                  borderRadius: 2,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                  <AlertTriangle size={11} />
                  Guardrails ({activeWarnings.length})
                </div>
                {activeWarnings.slice(0, 3).map((w, idx) => (
                  <div key={idx}>• {w}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
