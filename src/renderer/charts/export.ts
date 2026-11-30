/**
 * Publication export helpers:
 * - Editable Vector SVG serialization (preserving <text> elements & Liberation Sans metadata,
 *   compositing any high-FPS Canvas background layer seamlessly as <image>)
 * - Vector PDF HTML wrapper (for Electron printToPDF with embedded TrueType fonts)
 * - 300 / 600 / 1200 DPI PNG rasterizer
 * - Pure TypeScript baseline TIFF encoder (Uncompressed & PackBits, zero native C++ deps)
 */

import { ChartStyleConfig } from '@shared/types';
import { getFontFaceCss, getSvgChartCss } from './fonts';
import { mmToPxAtDpi, resolveStyleConfig } from './theme';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Serializes a rendered chart SVG DOM node into a standalone publication SVG document.
 * Preserves editable <text> elements, embeds @font-face CSS, sets exact physical mm dimensions,
 * and composites any paired Canvas background layer (e.g., MA-plot >15k NS points).
 */
export function serializeChartSvg(
  svgElement: SVGSVGElement,
  partialStyle?: Partial<ChartStyleConfig>,
  embeddedFontCss?: string
): string {
  const style = resolveStyleConfig(partialStyle);
  const clone = svgElement.cloneNode(true) as SVGSVGElement;

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', `${style.width_mm}mm`);
  clone.setAttribute('height', `${style.height_mm}mm`);
  clone.removeAttribute('class');

  // Composite paired Canvas background layer if present inside the same chart wrapper
  const parent = svgElement.parentElement;
  if (parent) {
    const bgCanvas = parent.querySelector<HTMLCanvasElement>('canvas[data-chart-bg="true"]');
    if (bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
      try {
        const dataUrl = bgCanvas.toDataURL('image/png');
        const plotX = bgCanvas.dataset.plotX ?? '0';
        const plotY = bgCanvas.dataset.plotY ?? '0';
        const plotW = bgCanvas.dataset.plotWidth ?? String(bgCanvas.width);
        const plotH = bgCanvas.dataset.plotHeight ?? String(bgCanvas.height);

        const imgEl = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        imgEl.setAttribute('href', dataUrl);
        imgEl.setAttribute('x', plotX);
        imgEl.setAttribute('y', plotY);
        imgEl.setAttribute('width', plotW);
        imgEl.setAttribute('height', plotH);
        imgEl.setAttribute('preserveAspectRatio', 'none');

        const bgRect = clone.querySelector('[data-bg-rect="true"]');
        if (bgRect && bgRect.getAttribute('fill') === 'none') {
          bgRect.setAttribute('fill', '#FFFFFF');
        }

        const bgTarget = clone.querySelector('[data-canvas-slot="true"]');
        if (bgTarget) {
          bgTarget.appendChild(imgEl);
        } else {
          clone.insertBefore(imgEl, clone.firstChild);
        }
      } catch {
        // Ignore tainted canvas errors in restricted test runners
      }
    }
  }

  // Ensure <defs><style> embeds Liberation Sans CSS
  let defs = clone.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    clone.insertBefore(defs, clone.firstChild);
  }
  const existingFontStyle = defs.querySelector('style[data-seqanalyst-fonts="true"]');
  if (existingFontStyle) existingFontStyle.remove();

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.setAttribute('type', 'text/css');
  styleEl.setAttribute('data-seqanalyst-fonts', 'true');
  styleEl.textContent = getSvgChartCss(embeddedFontCss);
  defs.insertBefore(styleEl, defs.firstChild);

  const serializer = new XMLSerializer();
  const svgMarkup = serializer.serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svgMarkup}`;
}

/**
 * Generates an exact-sized print HTML document for Electron webContents.printToPDF
 * so TrueType Liberation Sans fonts and vector SVG paths/text embed cleanly into PDF.
 */
export function buildPrintablePdfHtml(
  svgContent: string,
  widthMm: number,
  heightMm: number,
  embeddedFontCss?: string
): string {
  const css = embeddedFontCss ?? getFontFaceCss();
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>SeqAnalyst Vector Export (${escapeXml(String(widthMm))}mm x ${escapeXml(String(heightMm))}mm)</title>
  <style>
    ${css}
    @page {
      size: ${widthMm}mm ${heightMm}mm;
      margin: 0;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      overflow: hidden;
      background: #ffffff;
    }
    svg {
      display: block;
      width: ${widthMm}mm;
      height: ${heightMm}mm;
    }
  </style>
</head>
<body>${svgContent}</body>
</html>`;
}

/**
 * Rasterizes a standalone SVG string onto an HTML5 Canvas at exact physical DPI (300/600/1200)
 * returning RGBA pixel buffer and exact pixel dimensions.
 */
export async function rasterizeSvgToRgba(
  svgContent: string,
  widthMm: number,
  heightMm: number,
  dpi: 300 | 600 | 1200
): Promise<{ rgba: Uint8Array; width: number; height: number; canvas: HTMLCanvasElement }> {
  const width = mmToPxAtDpi(widthMm, dpi);
  const height = mmToPxAtDpi(heightMm, dpi);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for raster export.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to decode SVG for high-DPI raster export.'));
      image.src = url;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  return {
    rgba: new Uint8Array(imageData.data.buffer),
    width,
    height,
    canvas,
  };
}

export async function exportChartToPngBytes(
  svgContent: string,
  widthMm: number,
  heightMm: number,
  dpi: 300 | 600 | 1200
): Promise<Uint8Array> {
  const { canvas } = await rasterizeSvgToRgba(svgContent, widthMm, heightMm, dpi);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Canvas PNG encoding returned null blob.'));
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * PackBits RLE compression (TIFF Compression tag = 32773) per TIFF 6.0 §9.
 */
function packBitsCompress(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    // Check run of identical bytes (min length 3)
    let runLen = 1;
    while (i + runLen < n && runLen < 128 && input[i + runLen] === input[i]) {
      runLen++;
    }
    if (runLen >= 3) {
      out.push((257 - runLen) & 0xff);
      out.push(input[i]);
      i += runLen;
      continue;
    }

    // Literal run
    const start = i;
    let litLen = 0;
    while (i < n && litLen < 128) {
      let nextRun = 1;
      while (i + nextRun < n && nextRun < 3 && input[i + nextRun] === input[i]) {
        nextRun++;
      }
      if (nextRun >= 3 && litLen > 0) break;
      i++;
      litLen++;
    }
    out.push((litLen - 1) & 0xff);
    for (let k = 0; k < litLen; k++) {
      out.push(input[start + k]);
    }
  }

  return new Uint8Array(out);
}

/**
 * Pure TypeScript Baseline TIFF 6.0 Encoder (Little-Endian RGBA, Uncompressed or PackBits).
 * Embeds exact XResolution & YResolution tags in DPI (inches) with zero native dependencies.
 */
export function encodeRgbaToTiff(
  rgba: Uint8Array,
  width: number,
  height: number,
  dpi: number,
  compression: 'none' | 'packbits' = 'packbits'
): Uint8Array {
  if (width <= 0 || height <= 0) {
    throw new Error('TIFF width and height must be positive integers.');
  }
  const expectedLen = width * height * 4;
  if (rgba.length !== expectedLen) {
    throw new Error(`Expected RGBA buffer length ${expectedLen}, got ${rgba.length}.`);
  }

  const pixelPayload = compression === 'packbits' ? packBitsCompress(rgba) : rgba;
  const compressionTag = compression === 'packbits' ? 32773 : 1;

  // Layout (all offsets little-endian):
  // [0..7]     TIFF Header (II, 42, IFD offset = 8)
  // [8..]      IFD (13 entries * 12 bytes + 2 byte count + 4 byte nextIFD=0 = 162 bytes)
  // [170..177] BitsPerSample (4 x uint16 = 8 bytes)
  // [178..185] XResolution (2 x uint32 rational = 8 bytes)
  // [186..193] YResolution (2 x uint32 rational = 8 bytes)
  // [194..]    Strip pixel data
  const numEntries = 13;
  const ifdOffset = 8;
  const ifdSize = 2 + numEntries * 12 + 4; // 162
  const bitsOffset = ifdOffset + ifdSize; // 170
  const xResOffset = bitsOffset + 8; // 178
  const yResOffset = xResOffset + 8; // 186
  const dataOffset = yResOffset + 8; // 194

  const totalSize = dataOffset + pixelPayload.length;
  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // Header
  view.setUint8(0, 0x49); // 'I'
  view.setUint8(1, 0x49); // 'I'
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  // IFD Entry count
  view.setUint16(ifdOffset, numEntries, true);
  let cursor = ifdOffset + 2;

  const writeEntry = (
    tag: number,
    type: number,
    count: number,
    valueOrOffset: number
  ): void => {
    view.setUint16(cursor, tag, true);
    view.setUint16(cursor + 2, type, true);
    view.setUint32(cursor + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(cursor + 8, valueOrOffset, true);
      view.setUint16(cursor + 10, 0, true);
    } else {
      view.setUint32(cursor + 8, valueOrOffset, true);
    }
    cursor += 12;
  };

  // Tags MUST be sorted in strictly ascending order per TIFF 6.0 spec:
  writeEntry(256, 4, 1, width); // ImageWidth (LONG)
  writeEntry(257, 4, 1, height); // ImageLength (LONG)
  writeEntry(258, 3, 4, bitsOffset); // BitsPerSample (SHORT x4)
  writeEntry(259, 3, 1, compressionTag); // Compression (SHORT)
  writeEntry(262, 3, 1, 2); // PhotometricInterpretation = 2 (RGB)
  writeEntry(273, 4, 1, dataOffset); // StripOffsets (LONG)
  writeEntry(277, 3, 1, 4); // SamplesPerPixel = 4 (RGBA)
  writeEntry(278, 4, 1, height); // RowsPerStrip = height (single strip)
  writeEntry(279, 4, 1, pixelPayload.length); // StripByteCounts (LONG)
  writeEntry(282, 5, 1, xResOffset); // XResolution (RATIONAL)
  writeEntry(283, 5, 1, yResOffset); // YResolution (RATIONAL)
  writeEntry(296, 3, 1, 2); // ResolutionUnit = 2 (Inch)
  writeEntry(338, 3, 1, 2); // ExtraSamples = 2 (Unassociated alpha)

  // Next IFD = 0
  view.setUint32(cursor, 0, true);

  // BitsPerSample [8, 8, 8, 8]
  view.setUint16(bitsOffset, 8, true);
  view.setUint16(bitsOffset + 2, 8, true);
  view.setUint16(bitsOffset + 4, 8, true);
  view.setUint16(bitsOffset + 6, 8, true);

  // XResolution & YResolution (dpi / 1)
  const cleanDpi = Math.max(72, Math.round(dpi));
  view.setUint32(xResOffset, cleanDpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, cleanDpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  bytes.set(pixelPayload, dataOffset);
  return bytes;
}

export async function exportChartToTiffBytes(
  svgContent: string,
  widthMm: number,
  heightMm: number,
  dpi: 300 | 600 | 1200,
  compression: 'none' | 'packbits' = 'packbits'
): Promise<Uint8Array> {
  const { rgba, width, height } = await rasterizeSvgToRgba(svgContent, widthMm, heightMm, dpi);
  return encodeRgbaToTiff(rgba, width, height, dpi, compression);
}
