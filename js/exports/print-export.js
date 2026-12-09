/**
 * print-export.js — prints the pages with the browser's print engine.
 * Choosing "Save as PDF" in the print dialog gives a PDF with selectable text.
 */
export function printPages(pages) {
  let root = document.getElementById('print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  root.innerHTML = '';
  pages.forEach((p) => { const c = p.cloneNode(true); c.style.transform = 'none'; root.appendChild(c); });
  const size = pages[0]?.classList.contains('letter') ? 'letter' : 'A4';
  let style = document.getElementById('print-page-size');
  if (!style) { style = document.createElement('style'); style.id = 'print-page-size'; document.head.appendChild(style); }
  style.textContent = `@media print { @page { size: ${size}; margin: 0; } }`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}
