import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { app, BrowserWindow } from 'electron';

interface FontFileSpec {
  file: string;
  weight: string;
  style: string;
}

const LIBERATION_FONTS: FontFileSpec[] = [
  { file: 'LiberationSans-Regular.ttf', weight: '400', style: 'normal' },
  { file: 'LiberationSans-Bold.ttf', weight: '700', style: 'normal' },
  { file: 'LiberationSans-Italic.ttf', weight: '400', style: 'italic' },
  { file: 'LiberationSans-BoldItalic.ttf', weight: '700', style: 'italic' },
];

async function findFontsDir(): Promise<string | null> {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'fonts') : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'assets', 'fonts') : '',
    path.join(app.getAppPath(), 'assets', 'fonts'),
    path.resolve(__dirname, '../../assets/fonts'),
    path.resolve(__dirname, '../../../assets/fonts'),
    path.resolve(process.cwd(), 'assets', 'fonts'),
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      const stat = await fs.stat(path.join(dir, 'LiberationSans-Regular.ttf'));
      if (stat.isFile()) return dir;
    } catch {
      // continue searching
    }
  }
  return null;
}

export async function buildEmbeddedFontCss(): Promise<string> {
  const fontsDir = await findFontsDir();
  if (!fontsDir) {
    return `
      * { font-family: "Liberation Sans", Arial, Helvetica, sans-serif; }
    `;
  }

  const rules: string[] = [];
  for (const spec of LIBERATION_FONTS) {
    try {
      const buf = await fs.readFile(path.join(fontsDir, spec.file));
      const b64 = buf.toString('base64');
      rules.push(`
@font-face {
  font-family: "Liberation Sans";
  src: url("data:font/ttf;base64,${b64}") format("truetype");
  font-weight: ${spec.weight};
  font-style: ${spec.style};
  font-display: block;
}`);
    } catch {
      // skip missing weight
    }
  }
  return rules.join('\n');
}

function injectSvgDimensionsAndFonts(
  svgContent: string,
  widthCss: string,
  heightCss: string,
  fontCss: string
): string {
  let svg = svgContent.trim();
  if (!svg.includes('xmlns="http://www.w3.org/2000/svg"')) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // Embed @font-face style inside SVG so standalone SVG rendering (<img src="data:image/svg+xml,...">) uses Liberation Sans
  const styleBlock = `<style type="text/css"><![CDATA[${fontCss}]]></style>`;
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
    const cleaned = attrs
      .replace(/\swidth="[^"]*"/gi, '')
      .replace(/\sheight="[^"]*"/gi, '');
    return `<svg${cleaned} width="${widthCss}" height="${heightCss}">${styleBlock}`;
  });
  return svg;
}

/**
 * Encode raw RGBA pixel buffer into a standard uncompressed Baseline TIFF v6.0
 * with physical DPI resolution tags (ResolutionUnit = 2 [inch]).
 */
export function encodeRgbaToTiff(
  rgba: Uint8Array,
  width: number,
  height: number,
  dpi: number
): Buffer {
  const pixelBytes = width * height * 4;
  // Layout:
  // [0..7]     Header (8 bytes): "II", 42, IFD offset (8)
  // [8..]      IFD: 2 + 13 * 12 + 4 = 162 bytes
  // [170..]    Extra tag payloads:
  //              BitsPerSample: 4 * uint16 = 8 bytes
  //              XResolution: 2 * uint32 = 8 bytes
  //              YResolution: 2 * uint32 = 8 bytes
  // [194..]    RGBA image data (strip)
  const numEntries = 13;
  const ifdOffset = 8;
  const ifdSize = 2 + numEntries * 12 + 4;
  const bitsOffset = ifdOffset + ifdSize; // 170
  const xResOffset = bitsOffset + 8; // 178
  const yResOffset = xResOffset + 8; // 186
  const stripOffset = yResOffset + 8; // 194

  const out = Buffer.allocUnsafe(stripOffset + pixelBytes);

  // TIFF Header (Little-Endian)
  out.write('II', 0, 'ascii');
  out.writeUInt16LE(42, 2);
  out.writeUInt32LE(ifdOffset, 4);

  let cursor = ifdOffset;
  out.writeUInt16LE(numEntries, cursor);
  cursor += 2;

  const writeIfdEntry = (
    tag: number,
    type: number,
    count: number,
    valueOrOffset: number
  ): void => {
    out.writeUInt16LE(tag, cursor);
    out.writeUInt16LE(type, cursor + 2);
    out.writeUInt32LE(count, cursor + 4);
    out.writeUInt32LE(valueOrOffset >>> 0, cursor + 8);
    cursor += 12;
  };

  const TYPE_SHORT = 3;
  const TYPE_LONG = 4;
  const TYPE_RATIONAL = 5;

  // Tags MUST be sorted in ascending tag-ID order per TIFF 6.0 spec
  writeIfdEntry(256, TYPE_LONG, 1, width); // ImageWidth
  writeIfdEntry(257, TYPE_LONG, 1, height); // ImageLength
  writeIfdEntry(258, TYPE_SHORT, 4, bitsOffset); // BitsPerSample
  writeIfdEntry(259, TYPE_SHORT, 1, 1); // Compression = 1 (None)
  writeIfdEntry(262, TYPE_SHORT, 1, 2); // PhotometricInterpretation = 2 (RGB)
  writeIfdEntry(273, TYPE_LONG, 1, stripOffset); // StripOffsets
  writeIfdEntry(277, TYPE_SHORT, 1, 4); // SamplesPerPixel = 4 (RGBA)
  writeIfdEntry(278, TYPE_LONG, 1, height); // RowsPerStrip
  writeIfdEntry(279, TYPE_LONG, 1, pixelBytes); // StripByteCounts
  writeIfdEntry(282, TYPE_RATIONAL, 1, xResOffset); // XResolution
  writeIfdEntry(283, TYPE_RATIONAL, 1, yResOffset); // YResolution
  writeIfdEntry(296, TYPE_SHORT, 1, 2); // ResolutionUnit = 2 (inches)
  writeIfdEntry(338, TYPE_SHORT, 1, 2); // ExtraSamples = 2 (unassociated alpha)

  // Next IFD offset = 0
  out.writeUInt32LE(0, cursor);

  // BitsPerSample: [8, 8, 8, 8]
  out.writeUInt16LE(8, bitsOffset);
  out.writeUInt16LE(8, bitsOffset + 2);
  out.writeUInt16LE(8, bitsOffset + 4);
  out.writeUInt16LE(8, bitsOffset + 6);

  // XResolution & YResolution: dpi / 1
  out.writeUInt32LE(dpi, xResOffset);
  out.writeUInt32LE(1, xResOffset + 4);
  out.writeUInt32LE(dpi, yResOffset);
  out.writeUInt32LE(1, yResOffset + 4);

  // Pixel data
  Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).copy(out, stripOffset);
  return out;
}

export async function renderSvgToVectorPdf(
  svgContent: string,
  outputPath: string,
  widthMm: number,
  heightMm: number
): Promise<void> {
  const fontCss = await buildEmbeddedFontCss();
  const safeSvg = injectSvgDimensionsAndFonts(
    svgContent,
    `${widthMm}mm`,
    `${heightMm}mm`,
    fontCss
  ).replace(/^\s*<\?xml[^?]*\?>\s*/i, '');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
${fontCss}
@page {
  size: ${widthMm}mm ${heightMm}mm;
  margin: 0;
}
html, body {
  margin: 0;
  padding: 0;
  width: ${widthMm}mm;
  height: ${heightMm}mm;
  background: #ffffff;
  overflow: hidden;
}
svg {
  display: block;
  width: ${widthMm}mm;
  height: ${heightMm}mm;
}
</style>
</head>
<body>${safeSvg}</body>
</html>`;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'seqanalyst-pdf-'));
  const tmpHtml = path.join(tmpDir, 'figure.html');
  await fs.writeFile(tmpHtml, html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    width: Math.max(200, Math.round((widthMm / 25.4) * 96)),
    height: Math.max(200, Math.round((heightMm / 25.4) * 96)),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
    },
  });

  try {
    await win.loadFile(tmpHtml);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: {
        width: widthMm / 25.4,
        height: heightMm / 25.4,
      },
      margins: { marginType: 'none' },
      preferCSSPageSize: true,
    });
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, pdfBuffer);
  } finally {
    if (!win.isDestroyed()) {
      win.close();
    }
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function renderSvgToRasterImage(
  svgContent: string,
  outputPath: string,
  format: 'png' | 'tiff',
  widthMm: number,
  heightMm: number,
  dpi: 300 | 600 | 1200
): Promise<void> {
  const targetWidth = Math.max(1, Math.round((widthMm / 25.4) * dpi));
  const targetHeight = Math.max(1, Math.round((heightMm / 25.4) * dpi));
  const fontCss = await buildEmbeddedFontCss();
  const safeSvg = injectSvgDimensionsAndFonts(
    svgContent,
    `${targetWidth}px`,
    `${targetHeight}px`,
    fontCss
  );

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
${fontCss}
html, body { margin: 0; padding: 0; background: #ffffff; }
</style>
</head>
<body>
<script id="svg-payload" type="application/json">${JSON.stringify(safeSvg)}</script>
<script>
window.__renderFigure = async (w, h, mode) => {
  await document.fonts.ready;
  const svgText = JSON.parse(document.getElementById('svg-payload').textContent);
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.width = w;
    img.height = h;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Failed to load SVG into Image for rasterization'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    if (mode === 'png') {
      const dataUrl = canvas.toDataURL('image/png');
      return dataUrl.slice(dataUrl.indexOf(',') + 1);
    }
    const imgData = ctx.getImageData(0, 0, w, h).data;
    const bytes = new Uint8Array(imgData.buffer, imgData.byteOffset, imgData.byteLength);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(binary);
  } finally {
    URL.revokeObjectURL(url);
  }
};
</script>
</body>
</html>`;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'seqanalyst-raster-'));
  const tmpHtml = path.join(tmpDir, 'raster.html');
  await fs.writeFile(tmpHtml, html, 'utf8');

  const win = new BrowserWindow({
    show: false,
    width: 600,
    height: 400,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
    },
  });

  try {
    await win.loadFile(tmpHtml);
    const b64: string = await win.webContents.executeJavaScript(
      `window.__renderFigure(${targetWidth}, ${targetHeight}, ${JSON.stringify(format)})`
    );
    const rawBuf = Buffer.from(b64, 'base64');
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    if (format === 'png') {
      await fs.writeFile(outputPath, rawBuf);
    } else {
      const tiffBuf = encodeRgbaToTiff(rawBuf, targetWidth, targetHeight, dpi);
      await fs.writeFile(outputPath, tiffBuf);
    }
  } finally {
    if (!win.isDestroyed()) {
      win.close();
    }
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
