import React from 'react';
import { Columns2, Maximize2 } from 'lucide-react';
import { ChartStyleConfig } from '@shared/types';
import { resolveChartDimensionsPt, resolveStyleConfig } from '@charts/index';
import {
  ChartPreviewZoomMode,
  useSeqAnalystStore,
} from '@store/useSeqAnalystStore';

interface ChartZoomFocusControlsProps {
  showFocusToggle?: boolean;
}

export const ChartZoomFocusControls: React.FC<ChartZoomFocusControlsProps> = ({
  showFocusToggle = false,
}) => {
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const setChartPreviewZoom = useSeqAnalystStore((s) => s.setChartPreviewZoom);
  const chartFocusMode = useSeqAnalystStore((s) => s.chartFocusMode);
  const toggleChartFocusMode = useSeqAnalystStore((s) => s.toggleChartFocusMode);

  const modes: Array<{ id: ChartPreviewZoomMode; label: string; title: string }> = [
    { id: 'fit', label: 'Fit', title: 'Auto-fit figure to available screen canvas (export stays exact mm)' },
    { id: 'print', label: '1:1 Print', title: 'Preview at literal physical print size (mm)' },
    { id: '175', label: '175%', title: 'Preview at 175% of physical print size' },
  ];

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <div className="chart-zoom-group" role="group" aria-label="Figure preview zoom">
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`chart-zoom-btn ${chartPreviewZoom === m.id ? 'active' : ''}`}
            onClick={() => setChartPreviewZoom(m.id)}
            title={m.title}
            data-testid={`chart-zoom-${m.id}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {showFocusToggle && (
        <button
          type="button"
          className={`btn btn-sm ${chartFocusMode ? 'btn-primary' : ''}`}
          onClick={toggleChartFocusMode}
          title={
            chartFocusMode
              ? 'Return to Side-by-Side Split (Chart | Table)'
              : '1-Click Focus Mode: Maximize figure + live side controls + collapsible table drawer'
          }
          data-testid="chart-focus-toggle"
        >
          {chartFocusMode ? (
            <>
              <Columns2 size={11} />
              Split
            </>
          ) : (
            <>
              <Maximize2 size={11} />
              Focus
            </>
          )}
        </button>
      )}
    </div>
  );
};

interface FigureCanvasBadgeProps {
  styleConfig?: Partial<ChartStyleConfig>;
  widthMm?: number;
  heightMm?: number;
}

/**
 * Unobtrusive corner tag showing exact journal print dimensions and active screen zoom mode.
 * Rendered as a <span> (never a <div>) so `.figure-canvas-box > div:first-of-type` always targets ChartFrame.
 */
export const FigureCanvasBadge: React.FC<FigureCanvasBadgeProps> = ({
  styleConfig,
  widthMm,
  heightMm,
}) => {
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const dims =
    widthMm && heightMm
      ? { widthMm, heightMm }
      : resolveChartDimensionsPt(resolveStyleConfig(styleConfig));
  const zoomLabel =
    chartPreviewZoom === 'fit'
      ? 'Auto-Fit'
      : chartPreviewZoom === 'print'
      ? '1:1 Print'
      : '175%';

  return (
    <span className="figure-canvas-badge mono">
      {Math.round(dims.widthMm)} × {Math.round(dims.heightMm)} mm • {zoomLabel}
    </span>
  );
};
