import React, { useEffect, useRef, useState } from 'react';
import { Moon, Sun, Activity, HelpCircle, X } from 'lucide-react';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface MenuBarProps {
  onOpenWorkspace: () => Promise<void>;
  onSaveWorkspace: () => Promise<void>;
  onSaveWorkspaceAs: () => Promise<void>;
}

export const MenuBar: React.FC<MenuBarProps> = ({
  onOpenWorkspace,
  onSaveWorkspace,
  onSaveWorkspaceAs,
}) => {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const chromeTheme = useSeqAnalystStore((s) => s.chromeTheme);
  const toggleChromeTheme = useSeqAnalystStore((s) => s.toggleChromeTheme);
  const sidecarHealth = useSeqAnalystStore((s) => s.sidecarHealth);
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);
  const loadDemoDataset = useSeqAnalystStore((s) => s.loadDemoDataset);
  const resetWorkspace = useSeqAnalystStore((s) => s.resetWorkspace);
  const runExploratoryAnalysis = useSeqAnalystStore(
    (s) => s.runExploratoryAnalysis
  );
  const runDeseqAnalysis = useSeqAnalystStore((s) => s.runDeseqAnalysis);
  const runGseaAnalysis = useSeqAnalystStore((s) => s.runGseaAnalysis);
  const flipContrastOrientation = useSeqAnalystStore(
    (s) => s.flipContrastOrientation
  );

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const closeAnd = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const isHealthy = sidecarHealth?.status === 'ok';

  return (
    <>
      <div className="menu-bar" ref={menuRef}>
        <div className="menu-items">
          <span
            style={{
              fontWeight: 700,
              padding: '0 8px 0 2px',
              letterSpacing: '-0.01em',
            }}
          >
            SeqAnalyst
          </span>

          {/* File Menu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`menu-trigger ${openMenu === 'file' ? 'active' : ''}`}
              onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
            >
              File
            </button>
            {openMenu === 'file' && (
              <div className="menu-dropdown">
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => resetWorkspace())}
                >
                  <span>New / Project Hub</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => void loadDemoDataset('counts'))}
                >
                  <span>Load Bundled Demo Dataset</span>
                </button>
                <div className="menu-divider" />
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => void onOpenWorkspace())}
                >
                  <span>Open .seqanalyst Workspace...</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => void onSaveWorkspace())}
                >
                  <span>Save Workspace</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => void onSaveWorkspaceAs())}
                >
                  <span>Save Workspace As...</span>
                </button>
              </div>
            )}
          </div>

          {/* Analysis Menu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`menu-trigger ${openMenu === 'analysis' ? 'active' : ''}`}
              onClick={() =>
                setOpenMenu(openMenu === 'analysis' ? null : 'analysis')
              }
            >
              Analysis
            </button>
            {openMenu === 'analysis' && (
              <div className="menu-dropdown">
                <button
                  type="button"
                  className="menu-dropdown-item"
                  disabled={!datasetSummary}
                  onClick={() => closeAnd(() => void runExploratoryAnalysis())}
                >
                  <span>Run Exploratory PCA &amp; Clustering</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  disabled={!datasetSummary}
                  onClick={() => closeAnd(() => void runDeseqAnalysis())}
                >
                  <span>Run PyDESeq2</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  disabled={!deseqResult}
                  onClick={() => closeAnd(() => void runGseaAnalysis())}
                >
                  <span>Run Multilevel GSEA</span>
                </button>
                <div className="menu-divider" />
                <button
                  type="button"
                  className="menu-dropdown-item"
                  disabled={!datasetSummary}
                  onClick={() => closeAnd(() => flipContrastOrientation())}
                >
                  <span>Flip Contrast Orientation</span>
                </button>
              </div>
            )}
          </div>

          {/* View Menu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`menu-trigger ${openMenu === 'view' ? 'active' : ''}`}
              onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
            >
              View
            </button>
            {openMenu === 'view' && (
              <div className="menu-dropdown">
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => toggleChromeTheme())}
                >
                  <span>
                    Switch to {chromeTheme === 'light' ? 'Dark' : 'Light'} Chrome
                  </span>
                </button>
                <div className="menu-divider" />
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('upstream_pipeline'))}
                >
                  <span>Upstream FASTQ Pipeline</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('health_scorecard'))}
                >
                  <span>Dataset Health Scorecard</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('mechanisms'))}
                >
                  <span>TFs, Pathways &amp; Cell Types</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('multi_contrast'))}
                >
                  <span>Multi-Contrast (4-Quadrant / Venn)</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('validation'))}
                >
                  <span>Wet-Lab Shortlist &amp; Housekeeping</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('figure_studio'))}
                >
                  <span>Figure Studio</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('layout_studio'))}
                >
                  <span>Layout Studio (Multi-Panel)</span>
                </button>
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('publish'))}
                >
                  <span>1-Click Publish &amp; GEO</span>
                </button>
              </div>
            )}
          </div>

          {/* Export Menu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`menu-trigger ${openMenu === 'export' ? 'active' : ''}`}
              onClick={() => setOpenMenu(openMenu === 'export' ? null : 'export')}
            >
              Export
            </button>
            {openMenu === 'export' && (
              <div className="menu-dropdown">
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setActiveSection('publish'))}
                >
                  <span>Publication Figures, Source Data &amp; Scripts</span>
                </button>
              </div>
            )}
          </div>

          {/* Help Menu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`menu-trigger ${openMenu === 'help' ? 'active' : ''}`}
              onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
            >
              Help
            </button>
            {openMenu === 'help' && (
              <div className="menu-dropdown">
                <button
                  type="button"
                  className="menu-dropdown-item"
                  onClick={() => closeAnd(() => setAboutOpen(true))}
                >
                  <span>About &amp; Sidecar Diagnostics</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Sidecar Health + Chrome Light/Dark Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            className={`badge ${isHealthy ? 'badge-success' : 'badge-warning'}`}
            title={
              sidecarHealth
                ? `Python ${sidecarHealth.python_version} • Assets ${
                    sidecarHealth.bundled_assets_ok ? 'OK' : 'Missing'
                  }`
                : 'Connecting to analytics engine...'
            }
            data-testid="sidecar-health-badge"
          >
            <Activity size={10} />
            {isHealthy
              ? `Engine Ready (${sidecarHealth?.msigdb_collections.length ?? 0} MSigDB)`
              : 'Engine Connecting'}
          </span>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => toggleChromeTheme()}
            title="Toggle Light / Dark UI chrome (Figures remain pure white)"
            data-testid="chrome-theme-toggle"
          >
            {chromeTheme === 'light' ? <Moon size={11} /> : <Sun size={11} />}
            {chromeTheme === 'light' ? 'Dark' : 'Light'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setAboutOpen(true)}
            title="About SeqAnalyst & Package Versions"
          >
            <HelpCircle size={11} />
          </button>
        </div>
      </div>

      {/* Diagnostics Modal */}
      {aboutOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000,
          }}
        >
          <div className="panel" style={{ width: 460, maxWidth: '92vw' }}>
            <div className="panel-header">
              <span>SeqAnalyst v1.0.0 — Engine Diagnostics</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAboutOpen(false)}
              >
                <X size={12} />
              </button>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <strong>License:</strong> MIT Open-Source
              </div>
              <div className="mono" style={{ fontSize: 11 }}>
                Sidecar status: {sidecarHealth?.status ?? 'unknown'} • Python{' '}
                {sidecarHealth?.python_version || '—'} • Assets:{' '}
                {sidecarHealth?.bundled_assets_ok ? 'Verified' : 'Unavailable'}
              </div>
              {sidecarHealth && (
                <div
                  className="mono"
                  style={{
                    fontSize: 11,
                    background: 'var(--bg-surface-muted)',
                    border: '1px solid var(--border-subtle)',
                    padding: 6,
                    maxHeight: 160,
                    overflowY: 'auto',
                  }}
                >
                  {Object.entries(sidecarHealth.packages).map(([k, v]) => (
                    <div key={k}>
                      {k}: {v}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
