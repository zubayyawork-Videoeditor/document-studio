/**
 * jpg-export.js — JPG of one page, or a ZIP with one numbered JPG per page.
 * Every image has the page's exact pixel size for the chosen resolution, a
 * white background, and the resolution written into the file.
 */
import { capturePage, canvasToBlob, setJpegDpi, QUALITY, DEFAULT_QUALITY } from './capture.js';

export async function buildJpg(pageEl, { quality = DEFAULT_QUALITY } = {}) {
  const dpi = QUALITY[quality].dpi;
  return setJpegDpi(await canvasToBlob(await capturePage(pageEl, dpi), 'image/jpeg', 0.95), dpi);
}

export async function buildJpgZip(pages, baseName, { onProgress, quality = DEFAULT_QUALITY } = {}) {
  if (!window.JSZip) throw new Error('The ZIP library did not load. Check that the vendor folder is next to index.html.');
  const zip = new window.JSZip();
  for (let i = 0; i < pages.length; i++) {
    if (onProgress) onProgress(i + 1, pages.length);
    const blob = await buildJpg(pages[i], { quality });
    zip.file(`${baseName}-page-${String(i + 1).padStart(2, '0')}.jpg`, blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
