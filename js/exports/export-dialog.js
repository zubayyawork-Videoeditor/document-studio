/**
 * export-dialog.js — preview before export, then Download PDF, Download JPG,
 * Export All Pages (ZIP), Print, Cancel. Success is reported only after the
 * file has actually been generated and handed to the browser.
 */
import { html, toNode, downloadBlob, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/feedback.js';
import { renderPages } from '../templates/index.js';
import { renderContext } from '../documents-data.js';
import { safeFileName } from '../validation.js';
import { buildPdf } from './pdf-export.js';
import { buildJpg, buildJpgZip } from './jpg-export.js';
import { QUALITY, DEFAULT_QUALITY, pixelSize } from './capture.js';
import { printPages } from './print-export.js';
import { logAudit } from '../database.js';

export function exportBaseName(doc) {
  // Latin letters only: Bangla names are replaced by the client ID, because some
  // browsers and Windows tools mishandle non-Latin download names.
  const name = (doc.snapshot?.client || doc.client || {}).name || '';
  const latin = name.replace(/[^\x20-\x7E]/g, '').trim();
  const client = latin.length >= 2 ? latin : (doc.clientId || '');
  return safeFileName(doc.number || 'DRAFT', client);
}

/** Off-screen, unscaled stage that export captures read from. */
function stage() {
  let s = document.getElementById('doc-export-stage');
  if (!s) { s = document.createElement('div'); s.id = 'doc-export-stage'; s.className = 'doc-export-stage'; document.body.appendChild(s); }
  return s;
}

export async function openExportDialog(doc) {
  const ctx = await renderContext(doc);
  const host = stage();
  const pages = await renderPages(doc, ctx, host);
  const base = exportBaseName(doc);
  const canPrint = !window.BDS_PREVIEW;
  let current = 0;
  let quality = localStorage.getItem('bds.exportQuality') in QUALITY ? localStorage.getItem('bds.exportQuality') : DEFAULT_QUALITY;

  const backdrop = toNode(html`<div class="modal-backdrop" role="presentation">
    <div class="modal modal-lg" role="dialog" aria-modal="true" aria-labelledby="exp-title" style="width:min(980px,100%)">
      <div class="modal-head"><h2 id="exp-title">Export ${doc.number || 'draft'}</h2>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="close" aria-label="Close">${icon('x')}</button></div>
      <div class="modal-body export-body">
        <div><div class="doc-preview" id="exp-pages" style="max-height:62vh;overflow:auto"></div></div>
        <div class="stack" style="gap:10px">
          <div class="small muted">${pages.length} page${pages.length > 1 ? 's' : ''} · ${pages[0].classList.contains('letter') ? 'Letter' : 'A4'} · file name <strong>${base}</strong></div>
          <label class="field"><span class="field-label">Resolution</span>
            <select class="input" name="exp-quality">${Object.entries(QUALITY).map(([k, q]) => html`<option value="${k}" ${k === quality ? raw('selected') : ''}>${q.label}</option>`)}</select>
            <span class="hint small muted" data-px></span></label>
          <button type="button" class="btn btn-primary" data-act="pdf">${icon('download')} Download PDF</button>
          <button type="button" class="btn" data-act="jpg">${icon('download')} Download JPG${pages.length > 1 ? html` (page <span data-cur>1</span>)` : ''}</button>
          ${pages.length > 1 ? html`<button type="button" class="btn" data-act="zip">${icon('download')} Export all pages (ZIP of JPGs)</button>` : ''}
          ${canPrint ? html`<button type="button" class="btn" data-act="print">${icon('file')} Print / Save as PDF (selectable text)</button>` : ''}
          <button type="button" class="btn btn-ghost" data-act="close">Cancel</button>
          <div class="small muted" id="exp-status" role="status" aria-live="polite" style="min-height:20px"></div>
          <div class="hint small muted">The PDF and JPGs are drawn on a white background with the document fonts built in, one image per page. Click a page to choose it for JPG.</div>
          ${canPrint ? '' : html`<div class="hint small muted">Printing is not available inside this preview window.</div>`}
        </div>
      </div>
    </div></div>`);
  document.body.appendChild(backdrop);

  // Thumbnails are clones; the originals stay unscaled on the stage for capture.
  const list = backdrop.querySelector('#exp-pages');
  const drawThumbs = () => {
    list.innerHTML = '';
    pages.forEach((p, i) => {
      const c = p.cloneNode(true);
      const w = 420, scale = w / p.offsetWidth;
      const holder = document.createElement('div');
      holder.className = 'page-holder';
      holder.style.cssText = `width:${w}px;height:${Math.round(p.offsetHeight * scale)}px;cursor:pointer;outline:${i === current ? '3px solid var(--c-primary)' : 'none'};outline-offset:3px`;
      c.style.transform = `scale(${scale})`;
      holder.appendChild(c);
      holder.title = `Page ${i + 1}`;
      holder.addEventListener('click', () => { current = i; const s = backdrop.querySelector('[data-cur]'); if (s) s.textContent = String(i + 1); drawThumbs(); });
      list.appendChild(holder);
    });
  };
  drawThumbs();

  const status = backdrop.querySelector('#exp-status');
  const qSel = backdrop.querySelector('[name=exp-quality]');
  const showPx = () => { const px = pixelSize(pages[0], QUALITY[quality].dpi); backdrop.querySelector('[data-px]').textContent = `Each page: ${px.w} × ${px.h} pixels`; };
  showPx();
  qSel.addEventListener('change', () => { quality = qSel.value; try { localStorage.setItem('bds.exportQuality', quality); } catch (_) { /* private mode */ } showPx(); });
  const buttons = () => backdrop.querySelectorAll('[data-act]:not([data-act=close])');
  const close = () => { backdrop.remove(); host.innerHTML = ''; document.removeEventListener('keydown', onKey, true); window.removeEventListener('hashchange', close); };
  window.addEventListener('hashchange', close);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey, true);

  async function run(label, fn) {
    buttons().forEach((b) => { b.disabled = true; });
    status.textContent = `${label}…`;
    try {
      const msg = await fn();
      status.textContent = msg || '';
    } catch (e) {
      console.error(e);
      status.textContent = '';
      toast(`Export failed: ${e.message}`, 'error');
    } finally {
      buttons().forEach((b) => { b.disabled = false; });
    }
  }

  backdrop.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) { if (e.target === backdrop) close(); return; }
    const act = b.dataset.act;
    if (act === 'close') close();
    if (act === 'pdf') {
      run('Creating PDF', async () => {
        const blob = await buildPdf(pages, {
          title: `${doc.number || ''} ${doc.projectTitle || ''}`.trim(),
          author: ctx.profile?.fullName || '',
          subject: `${doc.type[0].toUpperCase()}${doc.type.slice(1)} for ${(ctx.client || doc.client || {}).name || 'client'}`,
          keywords: [doc.number, doc.type, doc.currency].filter(Boolean).join(', '),
          lang: doc.language, quality, onProgress: (n, t) => { status.textContent = `Drawing page ${n} of ${t}…`; } });
        const ok = await downloadBlob(blob, `${base}.pdf`);
        if (!ok) return 'Download cancelled.';
        await logAudit('export.pdf', { label: `${doc.number} exported as PDF`, ref: doc.id });
        toast(`PDF ready: ${base}.pdf (${Math.round(blob.size / 1024)} KB)`);
        return `Saved ${base}.pdf`;
      });
    }
    if (act === 'jpg') {
      run('Creating JPG', async () => {
        const name = pages.length > 1 ? `${base}-page-${current + 1}.jpg` : `${base}.jpg`;
        const blob = await buildJpg(pages[current], { quality });
        const ok = await downloadBlob(blob, name);
        if (!ok) return 'Download cancelled.';
        await logAudit('export.jpg', { label: `${doc.number} exported as JPG`, ref: doc.id });
        toast(`JPG ready: ${name}`);
        return `Saved ${name}`;
      });
    }
    if (act === 'zip') {
      run('Creating images', async () => {
        const blob = await buildJpgZip(pages, base, { quality, onProgress: (n, t) => { status.textContent = `Drawing page ${n} of ${t}…`; } });
        const ok = await downloadBlob(blob, `${base}-pages.zip`);
        if (!ok) return 'Download cancelled.';
        toast(`ZIP ready: ${base}-pages.zip (${pages.length} JPGs)`);
        return `Saved ${base}-pages.zip`;
      });
    }
    if (act === 'print') printPages(pages);
  });
}
