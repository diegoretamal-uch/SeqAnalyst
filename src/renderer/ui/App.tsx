import React, { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { ChartTypeId } from '@shared/types';
import { ensureDocumentFontsLoaded } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ContextualRibbon } from './components/ContextualRibbon';
import { GuidedStepBar } from './components/GuidedStepBar';
import { LeftNavigator } from './components/LeftNavigator';
import { MenuBar } from './components/MenuBar';
import { OffscreenChartStage } from './components/OffscreenChartStage';
import { CountsPcaView } from './views/CountsPcaView';
import { DifferentialView } from './views/DifferentialView';
import { FigureStudioView } from './views/FigureStudioView';
import { GseaView } from './views/GseaView';
import { HealthScorecardView } from './views/HealthScorecardView';
import { LayoutStudioView } from './views/LayoutStudioView';
import { MechanismsView } from './views/MechanismsView';
import { MultiContrastView } from './views/MultiContrastView';
import { PublishView } from './views/PublishView';
import { SamplesDesignView } from './views/SamplesDesignView';
import { UpstreamPipelineView } from './views/UpstreamPipelineView';
import { ValidationView } from './views/ValidationView';
import { WelcomeHub } from './views/WelcomeHub';

export const App: React.FC = () => {
  const activeSection = useSeqAnalystStore((s) => s.activeSection);
  const chromeTheme = useSeqAnalystStore((s) => s.chromeTheme);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);
  const errorBanner = useSeqAnalystStore((s) => s.errorBanner);
  const toastMessage = useSeqAnalystStore((s) => s.toastMessage);
  const currentWorkspacePath = useSeqAnalystStore((s) => s.currentWorkspacePath);
  const projectName = useSeqAnalystStore((s) => s.projectName);
  const sidecarHealth = useSeqAnalystStore((s) => s.sidecarHealth);

  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const refreshSidecarHealth = useSeqAnalystStore((s) => s.refreshSidecarHealth);
  const refreshRecentWorkspaces = useSeqAnalystStore(
    (s) => s.refreshRecentWorkspaces
  );
  const toWorkspaceFile = useSeqAnalystStore((s) => s.toWorkspaceFile);
  const applyLoadedWorkspace = useSeqAnalystStore((s) => s.applyLoadedWorkspace);
  const initPipelineEventListeners = useSeqAnalystStore(
    (s) => s.initPipelineEventListeners
  );

  const chartRefs = useRef<Partial<Record<ChartTypeId, SVGSVGElement | null>>>(
    {}
  );

  useEffect(() => {
    void ensureDocumentFontsLoaded();
    void refreshSidecarHealth();
    void refreshRecentWorkspaces();
    const unsubPipeline = initPipelineEventListeners();

    const timer = window.setInterval(() => {
      const health = useSeqAnalystStore.getState().sidecarHealth;
      if (!health || health.status !== 'ok') {
        void refreshSidecarHealth();
      }
    }, 3000);
    return () => {
      window.clearInterval(timer);
      unsubPipeline();
    };
  }, [refreshSidecarHealth, refreshRecentWorkspaces, initPipelineEventListeners]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 5000);
    return () => window.clearTimeout(t);
  }, [toastMessage, setToastMessage]);

  const handleOpenWorkspacePath = async (filePath: string) => {
    if (!window.seqanalyst) return;
    try {
      const ws = await window.seqanalyst.loadWorkspaceFile(filePath);
      await applyLoadedWorkspace(ws, filePath);
      await refreshRecentWorkspaces();
      setToastMessage(`Loaded workspace → ${filePath}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenWorkspaceDialog = async () => {
    if (!window.seqanalyst) return;
    const paths = await window.seqanalyst.openFileDialog({
      title: 'Open .seqanalyst Workspace',
      filters: [{ name: 'SeqAnalyst Workspace', extensions: ['seqanalyst'] }],
      multiSelect: false,
    });
    if (paths?.[0]) {
      await handleOpenWorkspacePath(paths[0]);
    }
  };

  const handleSaveWorkspaceAs = async () => {
    if (!window.seqanalyst) return;
    const appVer = await window.seqanalyst.getAppVersion().catch(() => '1.0.0');
    const safeName = (projectName || 'workspace').replace(/[^\w.-]+/g, '_');
    const outPath = await window.seqanalyst.saveFileDialog({
      title: 'Save .seqanalyst Workspace',
      defaultPath: `${safeName}.seqanalyst`,
      filters: [{ name: 'SeqAnalyst Workspace', extensions: ['seqanalyst'] }],
    });
    if (!outPath) return;
    const snapshot = toWorkspaceFile(appVer);
    const res = await window.seqanalyst.saveWorkspaceFile(outPath, snapshot);
    if (res.ok) {
      useSeqAnalystStore.setState({ currentWorkspacePath: res.path });
      await refreshRecentWorkspaces();
      setToastMessage(`Saved workspace → ${res.path}`);
    } else {
      setErrorBanner(res.error || 'Failed to save workspace');
    }
  };

  const handleSaveWorkspace = async () => {
    if (!window.seqanalyst) return;
    if (!currentWorkspacePath) {
      await handleSaveWorkspaceAs();
      return;
    }
    const appVer = await window.seqanalyst.getAppVersion().catch(() => '1.0.0');
    const snapshot = toWorkspaceFile(appVer);
    const res = await window.seqanalyst.saveWorkspaceFile(
      currentWorkspacePath,
      snapshot
    );
    if (res.ok) {
      await refreshRecentWorkspaces();
      setToastMessage(`Saved workspace → ${res.path}`);
    } else {
      setErrorBanner(res.error || 'Failed to save workspace');
    }
  };

  return (
    <div className="app-shell" data-chrome={chromeTheme}>
      <MenuBar
        onOpenWorkspace={handleOpenWorkspaceDialog}
        onSaveWorkspace={handleSaveWorkspace}
        onSaveWorkspaceAs={handleSaveWorkspaceAs}
      />
      <ContextualRibbon
        onOpenWorkspace={handleOpenWorkspaceDialog}
        onSaveWorkspace={handleSaveWorkspace}
      />
      <GuidedStepBar />

      <div className="workbench-body">
        <LeftNavigator />

        <main className="workspace-main">
          {busyTask && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '5px 12px',
                background: 'var(--badge-info-bg)',
                color: 'var(--badge-info-fg)',
                borderBottom: '1px solid var(--border-chrome)',
                fontWeight: 600,
              }}
              data-testid="busy-banner"
            >
              <Loader2 size={13} />
              <span>{busyTask}</span>
            </div>
          )}

          {errorBanner && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '5px 12px',
                background: 'var(--badge-alert-bg)',
                color: 'var(--badge-alert-fg)',
                borderBottom: '1px solid var(--border-chrome)',
              }}
              data-testid="error-banner"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <AlertCircle size={13} />
                {errorBanner}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setErrorBanner(null)}
              >
                <X size={11} />
              </button>
            </div>
          )}

          {toastMessage && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '5px 12px',
                background: 'var(--badge-ok-bg)',
                color: 'var(--badge-ok-fg)',
                borderBottom: '1px solid var(--border-chrome)',
              }}
              data-testid="toast-banner"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={13} />
                {toastMessage}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setToastMessage(null)}
              >
                <X size={11} />
              </button>
            </div>
          )}

          <div className="workspace-scroll">
            {activeSection === 'welcome' && (
              <WelcomeHub
                onOpenWorkspaceDialog={handleOpenWorkspaceDialog}
                onOpenWorkspacePath={handleOpenWorkspacePath}
              />
            )}
            {activeSection === 'upstream_pipeline' && <UpstreamPipelineView />}
            {activeSection === 'samples' && <SamplesDesignView />}
            {activeSection === 'counts_pca' && <CountsPcaView />}
            {activeSection === 'health_scorecard' && <HealthScorecardView />}
            {activeSection === 'differential' && <DifferentialView />}
            {activeSection === 'multi_contrast' && <MultiContrastView />}
            {activeSection === 'gsea' && <GseaView />}
            {activeSection === 'mechanisms' && <MechanismsView />}
            {activeSection === 'validation' && <ValidationView />}
            {activeSection === 'figure_studio' && <FigureStudioView />}
            {activeSection === 'layout_studio' && <LayoutStudioView />}
            {activeSection === 'publish' && <PublishView chartRefs={chartRefs} />}
          </div>
        </main>
      </div>

      <OffscreenChartStage chartRefs={chartRefs} />

      <footer className="status-bar">
        <span className="mono">
          SeqAnalyst v1.0.0 • MIT Open-Source • Offline Loopback Engine:{' '}
          {sidecarHealth?.status === 'ok' ? 'Connected' : 'Standby'}
        </span>
        <span className="mono">
          {currentWorkspacePath ? currentWorkspacePath : 'Unsaved workspace'}
        </span>
      </footer>
    </div>
  );
};
