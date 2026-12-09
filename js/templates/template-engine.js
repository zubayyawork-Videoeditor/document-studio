/**
 * template-engine.js — lays a document out on fixed A4 (or Letter) pages.
 *
 * A template returns:
 *   { pageClass, style, header(first), footer(pageNo, total), blocks: [...] }
 * Block kinds:
 *   { kind: 'html',  html, keepWithPrev }      placed whole; moves to the next page if it does not fit
 *                                              (with keepWithPrev, the block before it moves too)
 *   { kind: 'table', tableClass, head, rows: [html], after }  rows flow across pages, heading repeated
 *   { kind: 'text',  title, paragraphs: [{ text, bullet }] }  paragraphs flow; long paragraphs split between words
 *
 * Pagination measures real rendered heights, so fonts, Bangla line heights
 * and long descriptions are always accounted for. Nothing is clipped.
 */
import { esc } from '../ui/dom.js';

const FONT_LOADS = [
  '400 12px "Inter"', '600 12px "Inter"', '700 12px "Inter"',
  '400 12px "Noto Sans Bengali"', '600 12px "Noto Sans Bengali"', '700 12px "Noto Sans Bengali"',
];

let fontsReady = null;
/** Waits until the document fonts are loaded, so measurements are final. */
export function ensureFonts() {
  if (!fontsReady) {
    fontsReady = (async () => {
      if (!document.fonts) return;
      try {
        await Promise.all(FONT_LOADS.map((f) => document.fonts.load(f, 'অআকক্ষ Aa1')));
        await document.fonts.ready;
      } catch (_) { /* fall back silently */ }
    })();
  }
  return fontsReady;
}

function el(tag, cls, htmlStr) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (htmlStr !== undefined) e.innerHTML = htmlStr;
  return e;
}

function newPage(tpl, first, host) {
  const page = el('div', `doc-page ${tpl.pageClass || ''}`);
  if (tpl.style) page.setAttribute('style', tpl.style);
  if (tpl.lang) page.setAttribute('lang', tpl.lang);
  const inner = el('div', 'doc-inner');
  const header = el('div', 'doc-header-slot', tpl.header(first));
  const body = el('div', 'doc-body');
  const footer = el('div', 'doc-footer-slot', tpl.footer(0, 0));
  inner.append(header, body, footer);
  page.appendChild(inner);
  host.appendChild(page);
  return { page, body, footer };
}

const overflows = (body) => body.scrollHeight > body.clientHeight + 0.5;

/** Splits one paragraph's words so the first part fits; returns [fitText, restText]. */
function splitParagraph(body, p, text) {
  const words = text.split(/(\s+)/);
  let lo = 0, hi = words.length, best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    p.textContent = words.slice(0, mid).join('');
    if (overflows(body)) hi = mid - 1; else { best = mid; lo = mid + 1; }
  }
  if (best === 0) return [null, text];
  return [words.slice(0, best).join('').trimEnd(), words.slice(best).join('').trimStart()];
}

/**
 * Renders the template into `host` as page elements and returns them.
 * `host` must be attached to the document (it can be off-screen).
 */
export async function paginate(tpl, host) {
  await ensureFonts();
  host.innerHTML = '';
  const pages = [];
  let cur = newPage(tpl, true, host);
  pages.push(cur);
  const isEmpty = () => cur.body.childElementCount === 0;
  const next = () => { cur = newPage(tpl, false, host); pages.push(cur); return cur; };

  for (const block of tpl.blocks) {
    if (!block) continue;
    if (block.kind === 'html') {
      const node = el('div', `doc-block ${block.cls || ''}`.trim(), block.html);
      cur.body.appendChild(node);
      if (overflows(cur.body) && cur.body.childElementCount > 1) {
        node.remove();
        // keepWithPrev (the signature): take the last section along, so it never stands alone on a page.
        const prev = block.keepWithPrev && cur.body.childElementCount > 1 ? cur.body.lastElementChild : null;
        if (prev && (prev.classList.contains('doc-section') || prev.classList.contains('doc-block'))) {
          prev.remove();
          next().body.append(prev, node);
        } else next().body.appendChild(node);
      }
    } else if (block.kind === 'table') {
      let tablesMade = 0;
      const makeTable = () => {
        const t = el('table', block.tableClass || 'doc-table');
        if (block.colgroup) t.innerHTML = block.colgroup;
        const thead = el('thead', '', block.head);
        const tbody = el('tbody');
        t.append(thead, tbody);
        if (block.title) {
          // Optional heading above the table; repeated with "(continued)" on later pages.
          const wrap = el('div', 'doc-section doc-table-block');
          wrap.appendChild(el('div', 'doc-section-title', esc(tablesMade ? `${block.title} (${block.contWord || 'continued'})` : block.title)));
          wrap.appendChild(t);
          cur.body.appendChild(wrap);
        } else cur.body.appendChild(t);
        tablesMade++;
        return tbody;
      };
      const tableBox = (tbody) => (block.title ? tbody.parentElement.parentElement : tbody.parentElement);
      let tbody = makeTable();
      let onThisPage = 0;
      for (const rowHtml of block.rows) {
        const holder = el('tbody', '', rowHtml);
        const row = holder.firstElementChild;
        tbody.appendChild(row);
        if (overflows(cur.body)) {
          row.remove();
          if (onThisPage === 0) {
            tableBox(tbody).remove();
            tablesMade--;
            if (!isEmpty()) next();
            tbody = makeTable();
            tbody.appendChild(row);
            onThisPage = 1;
            continue;
          }
          const carry = [row];
          if (block.contLabel) {
            // The "continued" note must fit too: move rows down until it does.
            const label = el('div', 'doc-table-cont', esc(block.contLabel));
            cur.body.appendChild(label);
            while (overflows(cur.body) && tbody.rows.length > 1) carry.unshift(tbody.lastElementChild), tbody.lastElementChild.remove();
            if (overflows(cur.body)) label.remove();
          }
          next();
          tbody = makeTable();
          carry.forEach((r) => tbody.appendChild(r));
          onThisPage = carry.length;
        } else onThisPage++;
      }
    } else if (block.kind === 'text') {
      const queue = (block.paragraphs || []).slice();
      if (!queue.length) continue;
      const cont = `${block.title} (${block.contWord || 'continued'})`;
      let anyPlaced = false;
      const openSection = () => {
        const sec = el('div', 'doc-section');
        if (block.title) sec.appendChild(el('div', 'doc-section-title', esc(anyPlaced ? cont : block.title)));
        cur.body.appendChild(sec);
        return sec;
      };
      let section = openSection();
      let placedHere = 0;
      while (queue.length) {
        const para = queue.shift();
        const p = el('p', 'doc-para' + (para.bullet ? ' bullet' : ''));
        p.textContent = para.text;
        section.appendChild(p);
        if (!overflows(cur.body)) { placedHere++; anyPlaced = true; continue; }
        const [fit, rest] = splitParagraph(cur.body, p, para.text);
        if (fit) {
          p.textContent = fit;
          placedHere++; anyPlaced = true;
          if (rest) queue.unshift({ text: rest, bullet: false });
        } else if (placedHere === 0 && cur.body.childElementCount === 1) {
          // Nothing fits even on an empty page (e.g. one enormous word): place it anyway.
          p.textContent = para.text;
          placedHere++; anyPlaced = true;
          continue;
        } else {
          p.remove();
          if (placedHere === 0) section.remove(); // never leave a title alone at the bottom
          queue.unshift(para);
        }
        if (!queue.length) break;
        next();
        section = openSection();
        placedHere = 0;
      }
    }
  }

  const total = pages.length;
  pages.forEach((p, i) => { p.footer.innerHTML = tpl.footer(i + 1, total); });
  return pages.map((p) => p.page);
}

/** Converts multi-line text into paragraphs; "- " or "• " lines become bullets. */
export function toParagraphs(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .map((l) => {
      const m = /^\s*([-•*])\s+(.*)$/.exec(l);
      return m ? { text: m[2], bullet: true } : { text: l.trim(), bullet: false };
    });
}

/**
 * Shows rendered pages scaled to `width` px inside `container` (live preview).
 * Pages are moved, not copied.
 */
export function showScaled(container, pages, width) {
  container.innerHTML = '';
  pages.forEach((page, i) => {
    const w = page.offsetWidth || 794;
    const h = page.offsetHeight || 1123;
    const scale = width / w;
    const holder = el('div', 'page-holder');
    holder.style.width = `${Math.round(w * scale)}px`;
    holder.style.height = `${Math.round(h * scale)}px`;
    page.style.transform = `scale(${scale})`;
    holder.appendChild(page);
    holder.setAttribute('aria-label', `Page ${i + 1} of ${pages.length}`);
    container.appendChild(holder);
  });
}
