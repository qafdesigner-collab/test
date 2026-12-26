import { t } from './i18n.js';
import { readSpec, calc, CalcError } from './calc.js';

document.addEventListener('submit', e => {
  const msg = e.target.dataset.confirm;
  if (msg && !confirm(msg)) return e.preventDefault();
  // A double click must not record a payment twice.
  if (e.target.method === 'post') setTimeout(() => e.target.querySelectorAll('button').forEach(b => { b.disabled = true; }));
});
// Back button restores the page from memory with its buttons still disabled.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
document.querySelector('[data-print]')?.addEventListener('click', () => print());
document.querySelector('[data-back]')?.addEventListener('click', e => { if (history.length > 1) { e.preventDefault(); history.back(); } });

// Values of a chart, under the pointer or the focus.
const marks = document.querySelectorAll('[data-tip]');
if (marks.length) {
  const tip = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip', hidden: true }));
  const show = m => { tip.textContent = m.dataset.tip; tip.hidden = false; const r = m.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`; tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 6)}px`; };
  const hide = () => { tip.hidden = true; };
  for (const m of marks) { m.addEventListener('pointerenter', () => show(m)); m.addEventListener('pointerleave', hide); m.addEventListener('focus', () => show(m)); m.addEventListener('blur', hide); }
  addEventListener('scroll', hide, { passive: true });
}
// A message that a person sends with their own WhatsApp or email program: the links carry the text as it is now.
const letter = document.querySelector('[data-send]');
if (letter) {
  const { subject, body } = letter.elements, fresh = () => {
    const wa = letter.querySelector('[data-to=wa]'), mail = letter.querySelector('[data-to=mail]');
    if (wa) wa.href = `https://wa.me/${letter.dataset.wa}?text=${encodeURIComponent(body.value)}`;
    if (mail) mail.href = `mailto:${letter.dataset.mail}?subject=${encodeURIComponent(subject.value)}&body=${encodeURIComponent(body.value)}`;
  };
  letter.addEventListener('input', fresh);
  letter.querySelector('[data-copyfrom]').addEventListener('click', async e => { try { await navigator.clipboard.writeText(body.value); e.target.textContent = t('Copied'); } catch { body.select(); } });
}

const form = document.querySelector('[data-calc]');
if (form) {
  const out = form.querySelector('#out'), dec = Number(form.dataset.dec), price = form.elements.price;
  const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const row = (label, value, cls = '') => {
    const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd');
    d.className = cls; a.textContent = label; b.textContent = value; b.dir = 'ltr'; d.append(a, b);
    return d;
  };
  const update = () => {
    try {
      const c = calc(form.dataset.calc, readSpec(form.dataset.calc, Object.fromEntries(new FormData(form))));
      const dl = document.createElement('dl');
      dl.className = 'totals wide';
      dl.append(...c.info.map(([l, v]) => row(l, v.toLocaleString('en-US'), 'info')), ...c.lines.map(([l, v]) => row(l, fmt(v))),
        row(t('Cost'), fmt(c.cost), 'grand'), row(t('Calculated price'), fmt(c.price), 'grand'));
      out.replaceChildren(dl);
      price.placeholder = fmt(c.price);
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      const p = document.createElement('p');
      p.className = 'empty'; p.textContent = e.message;
      out.replaceChildren(p); price.placeholder = '';
    }
  };
  form.elements.material_id?.addEventListener('change', e => {
    const p = e.target.selectedOptions[0].dataset.price;
    if (p) form.elements[form.querySelector('[data-material-target]').dataset.materialTarget].value = p;
    update();
  });
  form.addEventListener('input', update);
  update();
}

// Pricing with a template: the server works it out, this only sends the form and shows the answer.
const est = document.querySelector('[data-estimate]');
if (est) {
  let timer, last = 0;
  const refresh = async () => {
    const id = ++last, at = document.activeElement, focus = at?.name && at.closest('[data-slot]') ? `[name="${CSS.escape(at.name)}"]${at.type === 'radio' ? `[value="${CSS.escape(at.value)}"]` : ''}` : null;
    est.classList.add('busy');
    try {
      const r = await fetch(est.dataset.estimate, { method: 'POST', body: new URLSearchParams(new FormData(est)) });
      if (id !== last) return;
      if (!r.ok || r.redirected) return location.reload();
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      for (const s of doc.querySelectorAll('[data-slot]')) est.querySelector(`[data-slot="${s.dataset.slot}"]`).replaceWith(document.adoptNode(s));
      if (focus) est.querySelector(focus)?.focus({ preventScroll: true });
    } catch { /* offline: the numbers stay as they are, and saving checks everything again */ } finally { if (id === last) est.classList.remove('busy'); }
  };
  est.addEventListener('input', e => { if (e.target.closest('[data-slot]') || ['description', 'extra_note'].includes(e.target.name)) return; clearTimeout(timer); timer = setTimeout(refresh, 350); });
  est.addEventListener('change', e => {
    if (!e.target.closest('[data-slot]')) return;
    // Another press may not take the sheet chosen before, so go back to its cheapest way.
    if (e.target.tagName === 'SELECT') { const free = est.querySelector(`[data-for="${CSS.escape(e.target.name)}"][value=""]`); if (free) free.checked = true; }
    // Choosing one way to print also chooses its press.
    const press = e.target.dataset.for && est.elements[e.target.dataset.for];
    if (press) press.value = [...press.options].some(o => o.value === e.target.dataset.src) ? e.target.dataset.src : '';
    refresh();
  });
  if (est.elements.qtys.value) refresh();
}

// Uploads: check the size first, add a small preview made here (the server never decodes images), and show progress.
async function preview(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return null;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => { c.toBlob(r, 'image/jpeg', 0.85); });
  } catch { return null; }
}
for (const f of document.querySelectorAll('.upload:not(.plain)')) f.addEventListener('submit', async e => {
  e.preventDefault();
  const file = f.elements.file.files[0], bar = f.querySelector('progress'), button = f.querySelector('button');
  if (file.size > f.dataset.max * 1024 * 1024) return alert(t('The file is larger than {0} MB', f.dataset.max));
  bar.hidden = false;
  const data = new FormData(f), small = await preview(file), x = new XMLHttpRequest();
  if (small) data.append('thumb', small, 'thumb.jpg');
  const fail = m => { alert(m); bar.hidden = true; button.disabled = false; };
  x.upload.onprogress = p => { if (p.lengthComputable) bar.value = p.loaded / p.total; };
  x.onload = () => x.status < 400 ? location.reload() : fail(new DOMParser().parseFromString(x.responseText, 'text/html').querySelector('.notice h1')?.textContent ?? t('The upload did not finish. Try again.'));
  x.onerror = () => fail(t('The upload did not finish. Try again.'));
  x.open('POST', f.action); x.send(data);
});

// Size fields suggest dies that already exist close to that size.
for (const f of document.querySelectorAll('[data-die-match]')) {
  const box = f.querySelector('[data-matches]'), pick = f.elements.die_id;
  let timer, latest = 0;
  const look = async () => {
    const id = ++latest, q = new URLSearchParams({ l: f.elements.l.value, w: f.elements.w.value, h: f.elements.h.value, not: f.dataset.dieMatch });
    const r = await fetch(`/dies/match?${q}`), list = r.ok ? await r.json() : [];
    if (id !== latest) return;
    box.replaceChildren();
    if (!list.length) return;
    const p = document.createElement('p'), b = document.createElement('b');
    b.textContent = pick ? t('Recommended: you already have dies close to this size') : t('You already have dies close to this size'); p.append(b); box.append(p);
    for (const d of list) {
      const el = document.createElement(pick ? 'button' : 'a');
      el.className = 'btn small ghost';
      el.textContent = `${d.no} · ${d.size} ${t('cm')} · ${d.name} · ${d.diff ? t('Largest difference {0} cm', d.diff) : t('Same size')}`;
      if (pick) { el.type = 'button'; el.addEventListener('click', () => { pick.value = d.id; }); } else el.href = `/dies/${d.id}`;
      box.append(el);
    }
  };
  for (const k of ['l', 'w', 'h']) f.elements[k].addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 250); });
}

// Menu button on small screens, and menu groups that stay the way each person left them.
document.querySelector('[data-menu]')?.addEventListener('click', e => { e.target.setAttribute('aria-expanded', String(document.querySelector('.side nav').classList.toggle('open'))); });
for (const d of document.querySelectorAll('[data-group]')) {
  const key = `menu:${d.dataset.group}`;
  if (localStorage.getItem(key) === 'closed' && !d.querySelector('[aria-current]')) d.open = false;
  d.addEventListener('toggle', () => localStorage.setItem(key, d.open ? 'open' : 'closed'));
}
document.addEventListener('click', e => { const m = document.querySelector('.new[open]'); if (m && !m.contains(e.target)) m.open = false; });

// Tabs: show one group of sections at a time. The choice survives saving a form, and #tab-name in a link opens that tab.
const bar = document.querySelector('.tabs');
if (bar) {
  const parts = [...document.querySelectorAll('[data-tab]')], buttons = [...bar.children].filter(b => parts.some(p => p.dataset.tab === b.dataset.for) || b.remove()), key = `tab:${location.pathname}`;
  const show = name => {
    if (!buttons.some(b => b.dataset.for === name)) name = buttons[0]?.dataset.for;
    for (const p of parts) p.hidden = p.dataset.tab !== name;
    for (const b of buttons) { const on = b.dataset.for === name; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    sessionStorage.setItem(key, name);
  };
  const fromHash = () => /^#tab-(\w+)$/.exec(location.hash)?.[1];
  bar.hidden = buttons.length < 2;
  if (buttons.length) show(fromHash() ?? sessionStorage.getItem(key));
  bar.addEventListener('click', e => { if (e.target.dataset.for) show(e.target.dataset.for); });
  bar.addEventListener('keydown', e => {
    const i = buttons.indexOf(document.activeElement), step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (i < 0 || !step) return;
    const b = buttons.at((i + step * (document.dir === 'rtl' ? -1 : 1) + buttons.length) % buttons.length); b.focus(); show(b.dataset.for);
  });
  addEventListener('hashchange', () => { if (fromHash()) { show(fromHash()); bar.scrollIntoView(); } });
}

// The place is added only when the person presses the button, and the browser asks them first.
for (const b of document.querySelectorAll('[data-locate]')) if (navigator.geolocation && isSecureContext) {
  b.hidden = false;
  b.addEventListener('click', () => navigator.geolocation.getCurrentPosition(p => { b.form.elements.place.value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`; }, () => { b.hidden = true; }));
}
document.querySelector('[data-copy]')?.addEventListener('focus', e => e.target.select());

// The clock of a running step.
const clock = document.querySelector('[data-clock]');
if (clock) {
  const from = Date.now() - Number(clock.dataset.clock);
  const tick = () => { const s = Math.floor((Date.now() - from) / 1000), two = x => String(x).padStart(2, '0'); clock.textContent = `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
  clock.dir = 'ltr'; tick(); setInterval(tick, 1000);
}

// Typing under a choice ticks it.
document.addEventListener('input', e => { const r = e.target.type !== 'radio' && e.target.value && e.target.closest('.way')?.querySelector('input[name=how]'); if (r) r.checked = true; });
