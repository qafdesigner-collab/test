'use client';
import { palette, type Branding } from '@/lib/branding';
import { showPrintPreview } from '@/lib/print-preview';

/**
 * Sales → Book guide: a complete introduction of a book as landscape slides. The same slides are shown full screen
 * ("Present") and as a PDF (Download PDF in the print preview). Without the AI's introduction the slides are made from
 * the book facts alone.
 */

export const PART_ICON: Record<string, string> = {
  STUDENT_BOOK: '📘', HOMEWORK_BOOK: '📝', WORKBOOK: '✏️', TEACHER_GUIDE: '🧑‍🏫', FLASHCARDS: '🃏', TEACHER_CARDS: '🗂️',
  DANGLERS: '🎏', POSTERS: '🖼️', CD: '💿', MOBILE_APP: '📱', OTHER: '📦',
};

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const chunk = <T,>(a: T[], n: number) => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export interface GuideData { facts: any; intro: any | null; pages?: { img: string; w: number; h: number; part: string; page: number; label: string }[] }

function slides(d: GuideData, brand: Branding) {
  const f = d.facts; const b = f.book; const i = d.intro; const p = palette(brand.primaryColor);
  const origin = typeof location !== 'undefined' ? location.origin : '';
  const S: string[] = [];
  const brandTag = brand.logoUrl ? `<img class="logo" src="${esc(origin + brand.logoUrl)}" alt="">` : `<b>${esc(brand.name)}</b>`;
  const foot = (n: number) => `<div class="foot"><span>${brandTag}</span><span>${esc(b.title)}</span><span>${n}</span></div>`;
  const page = (title: string, body: string, kicker = '') => S.push(`<section class="sheet"><div class="in">${kicker ? `<div class="kick">${esc(kicker)}</div>` : ''}<h2>${esc(title)}</h2>${body}</div>${foot(S.length + 1)}</section>`);
  const meta = [b.grade, b.subject, b.curriculum].filter(Boolean).map(esc).join(' · ');

  // 1 — cover
  const tagline = i?.tagline || (b.description ? String(b.description).split(/(?<=[.!?])\s/)[0] : '') || `${b.subject} for ${b.grade}`;
  S.push(`<section class="sheet cover"><div class="cv-l"><div class="cv-brand">${brandTag}</div><div class="cv-meta">${meta}</div><h1>${esc(b.title)}</h1>
    <p class="cv-tag">${esc(tagline)}</p>${f.edition ? `<div class="cv-ed">${esc(f.edition.label)} · ${esc(f.edition.year)}</div>` : ''}
    <div class="cv-stats">${[[f.totals.parts, 'parts'], [f.totals.units, 'units'], [f.totals.lessons, 'lessons'], [f.totals.pages, 'pages']].filter(([n]) => Number(n) > 0).map(([n, w]) => `<div><b>${n}</b><span>${w}</span></div>`).join('')}</div></div>
    <div class="cv-r">${b.coverUrl ? `<img src="${esc(origin + b.coverUrl)}" alt="">` : `<div class="cv-ph">📚</div>`}</div></section>`);

  // 2 — about the book
  const facts: [string, string | null][] = [['Author', i?.author ?? null], ['Series', i?.series ?? null], ['Grade', b.grade], ['Subject', b.subject], ['Curriculum', b.curriculum], ['Edition', f.edition ? `${f.edition.label} (${f.edition.year})` : null], ['For', i?.audience || null], ['Language', f.language && f.language.code !== 'en' ? `${f.language.name} (${f.language.native})` : null], ['Level', i?.level || null]];
  page('About the book', `<div class="two"><div class="lead">${esc(i?.overview || b.description || `${b.title} is a complete ${b.subject} course for ${b.grade}, with print books and the full package on the ${brand.name} platform.`)}
    ${i?.approach ? `<h3>Teaching approach</h3><p>${esc(i.approach)}</p>` : ''}
    ${i?.native?.overview && f.language ? `<h3>In ${esc(f.language.name)}</h3><p dir="${f.language.rtl ? 'rtl' : 'ltr'}" lang="${esc(f.language.code)}">${esc(i.native.overview)}</p>` : ''}</div>
    <div class="card facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></div>`, 'Introduction');

  // 3 — what is in the package
  const tiles = f.parts.map((x: any) => {
    const st = [x.pages ? plural(x.pages, 'page') : '', x.units ? plural(x.units, 'unit') : '', x.lessons ? plural(x.lessons, 'lesson') : '', x.cdUnits ? plural(x.cdUnits, 'interactive unit') : ''].filter(Boolean).join(' · ');
    return `<div class="tile"><div class="ic">${PART_ICON[x.type] ?? '📦'}</div><div><div class="tl">${esc(x.label)}</div><div class="tt">${esc(x.title)}</div>${st ? `<div class="ts">${st}</div>` : ''}${x.visibleTo === 'TEACHER' ? '<div class="badge">For teachers</div>' : ''}</div></div>`;
  }).join('');
  const extra = [...f.resources.map((r: any) => plural(r.n, String(r.type).toLowerCase().replace(/_/g, ' '))), f.games ? plural(f.games, 'learning game') : ''].filter(Boolean);
  page('What is in the package', `<div class="tiles${f.parts.length > 6 ? ' many' : ''}">${tiles || '<p>No parts added yet.</p>'}</div>
    ${extra.length ? `<div class="strip"><b>Also included:</b> ${extra.map(esc).join(' · ')} · everything on the ${esc(brand.name)} platform</div>` : `<div class="strip">Everything is also on the ${esc(brand.name)} platform: digital books, homework, assessments and reports.</div>`}`, 'Package');

  // 3b — inside the book: real pages, three to a slide (two when they are wide)
  if (d.pages?.length) {
    const wide = d.pages.filter((x) => x.w > x.h * 1.1).length > d.pages.length / 2;
    const groups = chunk(d.pages, wide ? 2 : 3);
    groups.forEach((g, k) => page(k ? 'Inside the book (continued)' : 'Inside the book',
      `<div class="pgs${wide ? ' wide' : ''}">${g.map((x) => `<figure><img src="${x.img}" alt="${esc(`${x.part}, page ${x.page}`)}"><figcaption><b>${esc(x.label)}</b><span>${esc(x.part)} · page ${x.page}</span></figcaption></figure>`).join('')}</div>`, 'A look at the pages'));
  }

  // 4 — scope and sequence (one slide per 8 units)
  for (const s of f.scope) {
    const parts = chunk(s.units as any[], 6);
    parts.forEach((us, k) => page(`Scope and sequence${parts.length > 1 ? ` (${k + 1}/${parts.length})` : ''}`,
      `<table><thead><tr><th style="width:24%">Unit</th><th>Lessons</th></tr></thead><tbody>${us.map((u: any) => `<tr><td><b>Unit ${esc(u.number)}</b><br>${esc(u.title)}</td>
        <td>${u.lessons.length ? u.lessons.slice(0, 10).map((l: any) => esc(l.title)).join(' · ') + (u.lessons.length > 10 ? ` · +${u.lessons.length - 10} more` : '') : `<span class="mut">${esc(u.description || '—')}</span>`}</td></tr>`).join('')}</tbody></table>`, s.part));
  }

  if (i) {
    // 5 — unit highlights
    for (const [k, us] of chunk(i.unitHighlights as any[], 8).entries()) {
      page('What children learn', `<div class="hl">${us.map((u: any) => `<div class="card"><b>${esc(u.unit)}</b><p>${esc(u.summary)}</p></div>`).join('')}</div>`, k ? 'Unit highlights (continued)' : 'Unit highlights');
    }
    // 6 — standards and skills
    if (i.standards.length || i.skills.length) {
      page('Standards and skills', `<div class="two"><div>${i.standards.length ? `<h3>Standards and frameworks</h3>${i.standards.map((s: any) => `<div class="std"><b>${esc(s.name)}</b> <span class="badge ${s.fromBook ? 'ok' : 'sug'}">${s.fromBook ? 'From the book' : 'Suggested — please confirm'}</span>${s.detail ? `<p>${esc(s.detail)}</p>` : ''}</div>`).join('')}` : ''}</div>
        <div>${i.skills.length ? `<h3>Skills children build</h3><div class="chips">${i.skills.map((x: string) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}</div></div>`, 'Learning');
    }
    // 7 — features
    if (i.features.length) page('Key features', `<ul class="ticks">${i.features.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul>`, 'Why it works');
    // 8 — support
    const sup = [['🧑‍🏫', 'Teacher support', i.teacherSupport], ['✅', 'Assessment', i.assessment], ['💻', 'Digital learning', i.digital]].filter(([, , t]) => t);
    if (sup.length) page('Support for schools', `<div class="three">${sup.map(([ic, t, x]) => `<div class="card"><div class="ic">${ic}</div><h3>${t}</h3><p>${esc(x)}</p></div>`).join('')}</div>`, 'Teachers · Assessment · Digital');
  }

  // last — why choose
  const why: string[] = i?.whyChoose?.length ? i.whyChoose : ['A complete package: books, teacher support and digital learning together', `Every part on the ${brand.name} platform — read, practise and track progress`, 'Homework, assessments and reports ready for teachers'];
  S.push(`<section class="sheet end"><div class="in"><div class="kick">${esc(b.title)}</div><h2>Why schools choose it</h2><ul class="ticks big">${why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <div class="end-brand">${brandTag}<span>${esc(brand.tagline || '')}</span></div></div></section>`);

  const css = `
    :root{--b:${p[600]};--b7:${p[700]};--b5:${p[500]};--b1:${p[100]};--b05:${p[50]}}
    .sheet{width:297mm;height:210mm;background:#fff;position:relative;overflow:hidden;color:#0f172a}
    .in{position:absolute;inset:16mm 18mm 20mm}
    .kick{font:700 15px system-ui;letter-spacing:.14em;text-transform:uppercase;color:var(--b)}
    h2{font:800 40px/1.15 system-ui;margin:6px 0 22px;color:#0f172a} h3{font:700 21px system-ui;margin:18px 0 8px;color:var(--b7)}
    p{margin:0 0 10px;font:19px/1.55 system-ui;color:#334155} .mut{color:#94a3b8}
    .foot{position:absolute;left:18mm;right:18mm;bottom:7mm;display:flex;justify-content:space-between;align-items:center;font:12px system-ui;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:6px}
    .logo{height:22px;max-width:140px;object-fit:contain;vertical-align:middle}
    .cover{display:flex;background:linear-gradient(135deg,var(--b7),var(--b) 55%,var(--b5))}
    .cv-l{flex:1.15;padding:18mm 14mm 16mm 18mm;color:#fff;display:flex;flex-direction:column}
    .cv-brand{background:#fff;border-radius:10px;padding:6px 10px;align-self:flex-start;color:var(--b7);font:700 14px system-ui}
    .cv-meta{margin-top:auto;font:600 14px system-ui;opacity:.85;letter-spacing:.04em}
    .cover h1{font:900 46px/1.05 system-ui;margin:8px 0 10px} .cv-tag{color:#fff;opacity:.92;font:500 19px/1.4 system-ui}
    .cv-ed{font:13px system-ui;opacity:.8;margin-top:4px}
    .cv-stats{display:flex;gap:12px;margin-top:18px}.cv-stats div{background:rgba(255,255,255,.14);border-radius:12px;padding:8px 14px;text-align:center}
    .cv-stats b{display:block;font:800 24px system-ui}.cv-stats span{font:12px system-ui;opacity:.85}
    .cv-r{flex:1;display:flex;align-items:center;justify-content:center;padding:14mm}
    .cv-r img{max-width:100%;max-height:100%;border-radius:10px;box-shadow:0 20px 50px rgba(0,0,0,.35);transform:rotate(2deg);background:#fff}
    .cv-ph{font-size:120px}
    .two{display:grid;grid-template-columns:1.5fr 1fr;gap:26px}.lead{font:21px/1.6 system-ui;color:#334155}
    .card{background:var(--b05);border:1px solid var(--b1);border-radius:16px;padding:16px 18px}
    .facts div{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px dashed var(--b1);font:17px system-ui}.facts div:last-child{border:0}
    .facts span{color:#64748b}.facts b{text-align:right}
    .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.tiles.many{grid-template-columns:repeat(4,1fr)}
    .tile{display:flex;gap:12px;background:var(--b05);border:1px solid var(--b1);border-radius:16px;padding:14px}
    .tile .ic{font-size:36px;line-height:1}.tl{font:700 13px system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--b)}
    .tt{font:700 18px/1.25 system-ui;margin:3px 0}.ts{font:14px system-ui;color:#475569}
    .badge{display:inline-block;margin-top:4px;font:700 12px system-ui;padding:2px 7px;border-radius:99px;background:#fef3c7;color:#92400e}
    .badge.ok{background:#dcfce7;color:#166534}.badge.sug{background:#fef3c7;color:#92400e}
    .strip{margin-top:16px;background:#0f172a;color:#fff;border-radius:14px;padding:14px 18px;font:17px system-ui}
    table{width:100%;border-collapse:collapse;font:16px/1.45 system-ui}th{background:var(--b);color:#fff;text-align:left;padding:10px 14px;font-weight:700}
    td{padding:10px 14px;border-bottom:1px solid #e2e8f0;vertical-align:top}tr:nth-child(even) td{background:var(--b05)}
    .hl{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.hl b{font-size:19px}.hl p{font-size:17px;margin:6px 0 0}
    .std{margin-bottom:16px;font-size:19px}.std p{font-size:17px;margin:4px 0 0}
    .chips{display:flex;flex-wrap:wrap;gap:8px}.chips{gap:10px}.chips span{background:var(--b1);color:var(--b7);border-radius:99px;padding:9px 16px;font:600 18px system-ui}
    .ticks{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(2,1fr);gap:18px 30px}
    .ticks li{position:relative;padding-left:38px;font:20px/1.45 system-ui;color:#1e293b}
    .ticks li:before{content:'✓';position:absolute;left:0;top:0;width:27px;height:27px;border-radius:50%;background:var(--b);color:#fff;font:700 16px/27px system-ui;text-align:center}
    .ticks.big{grid-template-columns:1fr;gap:18px}.ticks.big li{font-size:25px}
    .three{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.three .ic{font-size:40px}.three p{font-size:17px}
    .pgs{display:flex;gap:22px;justify-content:center;align-items:flex-start;height:128mm}
    .pgs figure{margin:0;flex:1;max-width:31%;display:flex;flex-direction:column;align-items:center;height:100%}.pgs.wide figure{max-width:48%}
    .pgs img{max-width:100%;max-height:112mm;object-fit:contain;border-radius:6px;box-shadow:0 10px 28px rgba(15,23,42,.22),0 0 0 1px #e2e8f0;background:#fff}
    .pgs figcaption{margin-top:9px;text-align:center;font:14px/1.35 system-ui;color:#475569}.pgs figcaption b{display:block;color:#0f172a;font-size:15px}
    .end{background:linear-gradient(135deg,var(--b05),#fff)}.end-brand{position:absolute;bottom:0;left:0;display:flex;gap:12px;align-items:center;font:14px system-ui;color:#64748b}`;
  return { html: S.join('\n'), css, count: S.length };
}

/** The slides as a document for the print preview (⬇ Download PDF / 🖨 Print). */
export function printDeck(d: GuideData, brand: Branding) {
  const { html, css } = slides(d, brand);
  showPrintPreview(`${d.facts.book.title} — introduction`, `<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.facts.book.title)}</title><style>
    @page{size:A4 landscape;margin:0} *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{margin:0;background:#e2e8f0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
    .sheet{margin:8mm auto;break-after:page;box-shadow:0 2px 10px rgba(0,0,0,.12)} .sheet:last-child{break-after:auto}
    @media print{body{background:#fff}.sheet{margin:0;box-shadow:none}} ${css}</style></head><body>${html}</body></html>`, { landscape: true });
}

/** Full-screen presentation: one slide at a time, arrows / swipe / click to move, Esc to close. */
export function presentDeck(d: GuideData, brand: Branding) {
  const { html, css, count } = slides(d, brand);
  const wrap = document.createElement('div');
  wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', `${d.facts.book.title} — presentation`);
  wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#0f172a';
  const frame = document.createElement('iframe');
  frame.title = `${d.facts.book.title} — presentation`; frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0';
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#0f172a;font-family:system-ui,sans-serif}
    .sheet{position:absolute;left:50%;top:50%;box-shadow:0 30px 80px rgba(0,0,0,.5);border-radius:6px}
    .nav{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;background:rgba(15,23,42,.75);color:#fff;border-radius:99px;padding:6px 8px;font:600 14px system-ui;z-index:9}
    .nav button{all:unset;cursor:pointer;width:38px;height:38px;border-radius:50%;text-align:center;line-height:38px;font-size:18px;background:rgba(255,255,255,.12)}.nav button:hover{background:rgba(255,255,255,.25)}
    ${css} .sheet:not(.on){display:none!important}</style></head><body>${html}<div class="nav"><button id="p" aria-label="Previous slide">‹</button><span id="n"></span><button id="x" aria-label="Next slide">›</button><button id="c" aria-label="Close presentation">✕</button></div>
    <script>(function(){var s=[].slice.call(document.querySelectorAll('.sheet')),i=0,N=${count};
    function fit(){var k=Math.min(innerWidth/1123,(innerHeight-70)/794)*0.96;s.forEach(function(e){e.style.transform='translate(-50%,calc(-50% - 22px)) scale('+k+')'})}
    function go(j){i=Math.max(0,Math.min(N-1,j));s.forEach(function(e,k){e.classList.toggle('on',k===i)});document.getElementById('n').textContent=(i+1)+' / '+N}
    document.getElementById('p').onclick=function(){go(i-1)};document.getElementById('x').onclick=function(){go(i+1)};document.getElementById('c').onclick=function(){parent.postMessage('kg-deck-close','*')};
    addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown')go(i+1);else if(e.key==='ArrowLeft'||e.key==='PageUp')go(i-1);else if(e.key==='Escape')parent.postMessage('kg-deck-close','*');else if(e.key==='Home')go(0);else if(e.key==='End')go(N-1)});
    var x0=null;addEventListener('touchstart',function(e){x0=e.touches[0].clientX});addEventListener('touchend',function(e){if(x0===null)return;var dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>40)go(i+(dx<0?1:-1));x0=null});
    addEventListener('message',function(e){if(e.data&&e.data.kgGo)go(i+e.data.kgGo)});addEventListener('resize',fit);fit();go(0);})();</script></body></html>`;
  wrap.append(frame); document.body.appendChild(wrap);
  const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
  const onMsg = (e: MessageEvent) => { if (e.source === frame.contentWindow && e.data === 'kg-deck-close') close(); };
  // keys pressed before the slides have focus still move them
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
    const step = ['ArrowRight', ' ', 'PageDown'].includes(e.key) ? 1 : ['ArrowLeft', 'PageUp'].includes(e.key) ? -1 : 0;
    if (step) { e.preventDefault(); frame.contentWindow?.postMessage({ kgGo: step }, '*'); }
  };
  function close() { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); window.removeEventListener('message', onMsg); window.removeEventListener('keydown', onKey); wrap.remove(); document.body.style.overflow = prev; }
  window.addEventListener('message', onMsg); window.addEventListener('keydown', onKey);
  frame.addEventListener('load', () => frame.contentWindow?.focus());
  wrap.requestFullscreen?.().catch(() => undefined);
  return close;
}
