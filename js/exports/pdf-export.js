/**
 * pdf-export.js — A4 (or Letter) PDF with one high-resolution image per page.
 * The browser draws every page with the embedded document fonts, and jsPDF
 * only places the pictures, so Bangla can never break. For a PDF with
 * selectable text, use Print → Save as PDF.
 */
import { capturePage, pageMM, QUALITY, DEFAULT_QUALITY } from './capture.js';

export async function buildPdf(pages, { title = '', author = '', subject = '', keywords = '', lang = 'en', quality = DEFAULT_QUALITY, onProgress } = {}) {
  if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('The PDF library (jsPDF) did not load. Check that the vendor folder is next to index.html.');
  const { jsPDF } = window.jspdf;
  const { w: mmW, h: mmH } = pageMM(pages[0]);
  const dpi = QUALITY[quality].dpi;
  const pdf = new jsPDF({ unit: 'mm', format: [mmW, mmH], orientation: 'portrait', compress: true });
  pdf.setProperties({ title, author, subject, keywords, creator: 'Business Document Studio' });
  if (pdf.setLanguage) pdf.setLanguage(lang === 'bn' ? 'bn-BD' : 'en-US');
  for (let i = 0; i < pages.length; i++) {
    if (onProgress) onProgress(i + 1, pages.length);
    const canvas = await capturePage(pages[i], dpi);
    const data = canvas.toDataURL('image/jpeg', 0.92);
    if (i > 0) pdf.addPage([mmW, mmH], 'portrait');
    pdf.addImage(data, 'JPEG', 0, 0, mmW, mmH, `page-${i + 1}`, 'NONE');
  }
  const blob = pdf.output('blob');
  if (!blob || blob.size < 1000) throw new Error('The PDF file came out empty.');
  return blob;
}
