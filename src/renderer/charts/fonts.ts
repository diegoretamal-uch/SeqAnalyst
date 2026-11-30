/**
 * Bundled Liberation Sans (SIL OFL 1.1) font helpers for Electron UI,
 * editable vector SVG exports, TrueType PDF export, and high-DPI Canvas rasterization.
 */

import regularTtfUrl from '../../../assets/fonts/LiberationSans-Regular.ttf?url';
import boldTtfUrl from '../../../assets/fonts/LiberationSans-Bold.ttf?url';
import italicTtfUrl from '../../../assets/fonts/LiberationSans-Italic.ttf?url';
import boldItalicTtfUrl from '../../../assets/fonts/LiberationSans-BoldItalic.ttf?url';

export const LIBERATION_SANS_FAMILY = 'Liberation Sans';
export const LIBERATION_SANS_FONT_STACK = "'Liberation Sans', Arial, Helvetica, sans-serif";

export interface FontFaceUrls {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
}

export const BUNDLED_FONT_URLS: FontFaceUrls = {
  regular: regularTtfUrl,
  bold: boldTtfUrl,
  italic: italicTtfUrl,
  boldItalic: boldItalicTtfUrl,
};

export function getFontFaceCss(urls: Partial<FontFaceUrls> = {}): string {
  const resolved: FontFaceUrls = {
    regular: urls.regular ?? BUNDLED_FONT_URLS.regular,
    bold: urls.bold ?? BUNDLED_FONT_URLS.bold,
    italic: urls.italic ?? BUNDLED_FONT_URLS.italic,
    boldItalic: urls.boldItalic ?? BUNDLED_FONT_URLS.boldItalic,
  };

  return [
    `@font-face { font-family: 'Liberation Sans'; font-style: normal; font-weight: 400; font-display: swap; src: url('${resolved.regular}') format('truetype'); }`,
    `@font-face { font-family: 'Liberation Sans'; font-style: normal; font-weight: 700; font-display: swap; src: url('${resolved.bold}') format('truetype'); }`,
    `@font-face { font-family: 'Liberation Sans'; font-style: italic; font-weight: 400; font-display: swap; src: url('${resolved.italic}') format('truetype'); }`,
    `@font-face { font-family: 'Liberation Sans'; font-style: italic; font-weight: 700; font-display: swap; src: url('${resolved.boldItalic}') format('truetype'); }`,
  ].join('\n');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

let cachedEmbeddedCss: string | null = null;

/**
 * Fetches bundled Liberation Sans .ttf files and embeds them as base64 data URIs
 * so standalone SVG and PDF exports carry authentic TrueType Liberation Sans glyphs.
 */
export async function buildEmbeddedFontFaceCss(): Promise<string> {
  if (cachedEmbeddedCss) return cachedEmbeddedCss;
  if (typeof fetch === 'undefined' || typeof btoa === 'undefined') {
    return getFontFaceCss();
  }

  try {
    const fetchDataUri = async (url: string): Promise<string> => {
      const resp = await fetch(url);
      if (!resp.ok) return url;
      const buf = await resp.arrayBuffer();
      return `data:font/ttf;base64,${arrayBufferToBase64(buf)}`;
    };

    const [regular, bold, italic, boldItalic] = await Promise.all([
      fetchDataUri(BUNDLED_FONT_URLS.regular),
      fetchDataUri(BUNDLED_FONT_URLS.bold),
      fetchDataUri(BUNDLED_FONT_URLS.italic),
      fetchDataUri(BUNDLED_FONT_URLS.boldItalic),
    ]);

    cachedEmbeddedCss = getFontFaceCss({ regular, bold, italic, boldItalic });
    return cachedEmbeddedCss;
  } catch {
    return getFontFaceCss();
  }
}

/**
 * Idempotently injects @font-face rules into document.head for renderer & Canvas use.
 */
export function ensureDocumentFontsLoaded(): void {
  if (typeof document === 'undefined') return;
  const styleId = 'seqanalyst-liberation-sans-fonts';
  if (document.getElementById(styleId)) return;
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = getFontFaceCss();
  document.head.appendChild(style);
}

export function getSvgChartCss(fontFaceCss?: string): string {
  return [
    fontFaceCss ?? getFontFaceCss(),
    `.seqanalyst-chart text { font-family: ${LIBERATION_SANS_FONT_STACK}; }`,
    `.seqanalyst-gene-italic { font-style: italic; }`,
  ].join('\n');
}
