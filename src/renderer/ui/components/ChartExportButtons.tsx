import React from 'react';
import { Download } from 'lucide-react';
import { ChartStyleConfig } from '@shared/types';
import { serializeChartSvg } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface ChartExportButtonsProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  filePrefix: string;
  styleConfig: ChartStyleConfig;
  compact?: boolean;
}

export async function exportSvgElementToFile(
  svgEl: SVGSVGElement,
  filePrefix: string,
  format: 'svg' | 'pdf' | 'png' | 'tiff',
  styleConfig: ChartStyleConfig
): Promise<string | null> {
  const svgString = serializeChartSvg(svgEl, styleConfig);
  const ext = format;
  const defaultName = `${filePrefix}.${ext}`;

  if (typeof window !== 'undefined' && window.seqanalyst) {
    const outputPath = await window.seqanalyst.saveFileDialog({
      title: `Export Figure as ${format.toUpperCase()}`,
      defaultPath: defaultName,
      filters: [{ name: `${format.toUpperCase()} File`, extensions: [ext] }],
    });
    if (!outputPath) return null;

    if (format === 'svg') {
      const res = await window.seqanalyst.writeTextFile(outputPath, svgString);
      if (!res.ok) throw new Error(res.error || 'Failed to write SVG');
      return res.path;
    }
    if (format === 'pdf') {
      const res = await window.seqanalyst.exportVectorPdf(
        svgString,
        outputPath,
        styleConfig.width_mm,
        styleConfig.height_mm
      );
      if (!res.ok) throw new Error(res.error || 'Failed to export Vector PDF');
      return res.path;
    }
    const res = await window.seqanalyst.exportRasterImage(
      svgString,
      outputPath,
      format,
      styleConfig.width_mm,
      styleConfig.height_mm,
      styleConfig.dpi
    );
    if (!res.ok) {
      throw new Error(res.error || `Failed to export ${format.toUpperCase()}`);
    }
    return res.path;
  }

  // Fallback browser download (SVG only)
  if (format === 'svg') {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
    return defaultName;
  }
  throw new Error('Vector PDF / High-DPI Raster export requires Electron desktop shell.');
}

export const ChartExportButtons: React.FC<ChartExportButtonsProps> = ({
  svgRef,
  filePrefix,
  styleConfig,
  compact = false,
}) => {
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  const handleExport = async (format: 'svg' | 'pdf' | 'png' | 'tiff') => {
    if (!svgRef.current) {
      setErrorBanner('Chart is not rendered yet.');
      return;
    }
    try {
      const savedPath = await exportSvgElementToFile(
        svgRef.current,
        filePrefix,
        format,
        styleConfig
      );
      if (savedPath) {
        setToastMessage(`Exported ${format.toUpperCase()} → ${savedPath}`);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => void handleExport('svg')}
        title="Export editable Vector SVG"
      >
        <Download size={11} />
        SVG
      </button>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => void handleExport('pdf')}
        title="Export Vector PDF with embedded Liberation Sans"
      >
        PDF
      </button>
      {!compact && (
        <>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleExport('png')}
            title={`Export ${styleConfig.dpi} DPI PNG`}
          >
            PNG ({styleConfig.dpi})
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleExport('tiff')}
            title={`Export ${styleConfig.dpi} DPI TIFF`}
          >
            TIFF
          </button>
        </>
      )}
    </div>
  );
};
