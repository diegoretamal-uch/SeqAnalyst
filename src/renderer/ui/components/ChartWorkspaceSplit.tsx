import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface ChartWorkspaceSplitProps {
  /** Horizontal controls bar rendered above the split in Option B (default Side-by-Side) */
  topControls?: React.ReactNode;
  /** Vertical interactive controls rail rendered to the right of the chart in Option C (Focus mode) */
  focusControls?: React.ReactNode;
  /** Title shown in the collapsible right controls rail header (Option C) */
  focusControlsTitle?: string;
  /** Main chart panel (header + .figure-canvas-box) */
  chartPanel: React.ReactNode;
  /** Companion table / inspector panel */
  tablePanel: React.ReactNode;
  /** Title displayed on the collapsible bottom table drawer bar in Option C (Focus mode) */
  tableDrawerTitle: string;
  /** Default left-pane percentage in Option B (default 58) */
  defaultSplitPct?: number;
  /** Optional extra docked drawer (e.g. Click-Gene Beeswarm drawer) */
  sideDrawer?: React.ReactNode;
}

export const ChartWorkspaceSplit: React.FC<ChartWorkspaceSplitProps> = ({
  topControls,
  focusControls,
  focusControlsTitle = 'Plot Controls',
  chartPanel,
  tablePanel,
  tableDrawerTitle,
  defaultSplitPct = 58,
  sideDrawer,
}) => {
  const chartFocusMode = useSeqAnalystStore((s) => s.chartFocusMode);

  const [splitPct, setSplitPct] = useState(defaultSplitPct);
  const [dragging, setDragging] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const rowRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = useCallback((ev: MouseEvent) => {
    const el = rowRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nextPct = ((ev.clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(38, Math.min(74, Math.round(nextPct * 10) / 10)));
  }, []);

  const handleMouseUp = useCallback(() => {
    setDragging(false);
  }, []);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, handleMouseMove, handleMouseUp]);

  // OPTION C: 1-Click Focus Theater (Max figure + collapsible live right controls rail + collapsible bottom table drawer)
  if (chartFocusMode) {
    return (
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <div
          className="focus-workspace-shell"
          style={{ flex: 1, minWidth: 0 }}
          data-testid="workspace-focus-layout"
        >
          {!focusControls && topControls}

          <div className="focus-stage-row">
            <div className="focus-stage-main">{chartPanel}</div>

            {focusControls &&
              (controlsOpen ? (
                <div
                  className="panel focus-controls-rail"
                  data-testid="focus-controls-rail"
                >
                  <div className="panel-header" style={{ padding: '5px 8px' }}>
                    <span style={{ fontSize: 11.5 }}>{focusControlsTitle}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setControlsOpen(false)}
                      title="Collapse Plot Controls"
                      data-testid="focus-controls-collapse-btn"
                      style={{ padding: '0 4px' }}
                    >
                      <ChevronRight size={12} />
                    </button>
                  </div>
                  <div
                    className="panel-body"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 9,
                      flex: 1,
                    }}
                  >
                    {focusControls}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="focus-controls-rail-collapsed"
                  onClick={() => setControlsOpen(true)}
                  title={`Expand ${focusControlsTitle}`}
                  data-testid="focus-controls-expand-btn"
                >
                  <span
                    style={{
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <ChevronLeft size={12} />
                    {focusControlsTitle}
                  </span>
                </button>
              ))}
          </div>

          {/* Collapsible Bottom Table Drawer */}
          <div className="focus-table-drawer" data-testid="focus-table-drawer">
            <button
              type="button"
              className="focus-table-drawer-toggle"
              onClick={() => setDrawerOpen((v) => !v)}
              data-testid="focus-table-drawer-toggle"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {drawerOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                {tableDrawerTitle}
              </span>
              <span style={{ fontSize: 11, color: 'var(--accent-primary)' }}>
                {drawerOpen ? 'Collapse table' : 'Expand table'}
              </span>
            </button>
            {drawerOpen && (
              <div
                style={{
                  maxHeight: 300,
                  overflowY: 'auto',
                  marginTop: 6,
                }}
              >
                {tablePanel}
              </div>
            )}
          </div>
        </div>

        {sideDrawer}
      </div>
    );
  }

  // OPTION B (Default): Side-by-Side Resizable Split (Chart Left | Table Right)
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
        data-testid="workspace-split-layout"
      >
        {topControls}

        <div ref={rowRef} className="split-workspace-row">
          <div
            className="split-workspace-pane"
            style={{ width: `${splitPct}%` }}
          >
            {chartPanel}
          </div>

          <div
            className={`split-divider ${dragging ? 'dragging' : ''}`}
            onMouseDown={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDoubleClick={() => setSplitPct(defaultSplitPct)}
            title="Drag to resize Chart vs. Table (double-click to reset)"
            data-testid="workspace-split-divider"
          />

          <div
            className="split-workspace-pane"
            style={{ width: `calc(${100 - splitPct}% - 12px)`, overflowY: 'auto' }}
          >
            {tablePanel}
          </div>
        </div>
      </div>

      {sideDrawer}
    </div>
  );
};
