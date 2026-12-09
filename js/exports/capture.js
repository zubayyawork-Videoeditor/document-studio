/**
 * capture.js — turns a rendered page element into a high-resolution canvas
 * using html-to-image. The browser itself draws the text (so Bangla
 * conjuncts are shaped correctly); the document fonts are embedded from
 * fonts-data.js so nothing has to be fetched.
 */
import { FONT_FACE_CSS } from './fonts-data.js';

/** Export resolutions. "print" gives 2480 × 3508 pixels for an A4 page. */
export const QUALITY = {
  print: { dpi: 300, label: 'Print quality (300 dpi)' },
  standard: { dpi: 150, label: 'Standard (150 dpi, smaller files)' },
};
export const DEFAULT_QUALITY = 'print';

function lib() {
  if (!window.htmlToImage) throw new Error('The image library (html-to-image) did not load. Check that the vendor folder is next to index.html.');
  return window.htmlToImage;
}

/** Physical page size in millimetres. */
export function pageMM(pageEl) {
  return pageEl.classList.contains('letter') ? { w: 215.9, h: 279.4 } : { w: 210, h: 297 };
}

/** Target pixel size of a page at `dpi`. */
export function pixelSize(pageEl, dpi) {
  const mm = pageMM(pageEl);
  return { w: Math.round((mm.w / 25.4) * dpi), h: Math.round((mm.h / 25.4) * dpi) };
}

/** Captures one .doc-page element at `dpi`. Returns a canvas of exactly the page's size at that resolution. */
export async function capturePage(pageEl, dpi = QUALITY[DEFAULT_QUALITY].dpi) {
  const w = pageEl.offsetWidth;
  const h = pageEl.offsetHeight;
  const target = pixelSize(pageEl, dpi);
  const raw = await lib().toCanvas(pageEl, {
    width: w,
    height: h,
    canvasWidth: w,
    canvasHeight: h,
    pixelRatio: target.w / w,
    backgroundColor: '#ffffff',
    fontEmbedCSS: FONT_FACE_CSS,
    cacheBust: false,
    style: { transform: 'none', margin: '0', boxShadow: 'none' },
  });
  if (!raw || !raw.width) throw new Error('The page could not be drawn.');
  if (raw.width === target.w && raw.height === target.h) return raw;
  // Rounding can leave the canvas a pixel off; redraw onto the exact size with a white background.
  const canvas = document.createElement('canvas');
  canvas.width = target.w; canvas.height = target.h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, target.w, target.h);
  g.drawImage(raw, 0, 0, target.w, target.h);
  return canvas;
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.93) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be created.'))), type, quality));
}

/**
 * Writes the resolution into a JPG's JFIF header, so print and image programs
 * open it at its real paper size (for example A4 at 300 dpi) instead of 96 dpi.
 * Leaves the file unchanged if it has no standard JFIF header.
 */
export async function setJpegDpi(blob, dpi) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const isJfif = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF && buf[3] === 0xE0 &&
    buf[6] === 0x4A && buf[7] === 0x46 && buf[8] === 0x49 && buf[9] === 0x46 && buf[10] === 0x00;
  if (!isJfif) return blob;
  buf[13] = 1; // units: dots per inch
  buf[14] = dpi >> 8; buf[15] = dpi & 0xFF;
  buf[16] = dpi >> 8; buf[17] = dpi & 0xFF;
  return new Blob([buf], { type: 'image/jpeg' });
}
