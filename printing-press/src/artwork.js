import { t } from '../public/i18n.js';
import { randomBytes } from 'node:crypto';
import { UserError, html, str, num, oneOf, can, jobScope } from './util.js';
import { need } from './auth.js';
import { field, input, select, area, table, post, n, orderNo } from './layout.js';
import { visible } from './jobs.js';
import { artworkOf, artApproved, stepsOf, later, sync, hold } from './work.js';
import { thumb, uploadForm, fileCard, filesOf } from './files.js';
import { designsOfOrder } from './designs.js';
import { portalUsers } from './portal.js';

/* Artwork of one job. A version is ready for printing when somebody has gone through the checklist and the customer has said yes to that same file.
   A new version starts again with neither, so the job card closes the way to printing by itself. */
export const CHECKS = { size: 'The size is right', bleed: 'Bleed and safe margins are there', resolution: 'Pictures are sharp enough', colours: 'Colours are ready for the press (CMYK, special colours)', fonts: 'Fonts are included and no links are missing', overprint: 'Black, overprint and white are right' };
export const ART = { none: 'No artwork yet', new: 'To be checked', checked: 'Ready for the customer', sent: 'Waiting for the customer', changes: 'Customer wants changes', approved: 'Approved for printing', yes: 'Customer agreed, still to be checked' };
export const ART_HOW = { told: 'By phone or in person', whatsapp: 'WhatsApp', email: 'Email', signed: 'Signed print', link: 'Online link', portal: 'Customer login' };
export const artState = a => !a ? 'none' : a.answer === 'changes' ? 'changes' : artApproved(a) ? 'approved' : a.answer === 'yes' ? 'yes' : a.sent_at ? a.checked_at ? 'sent' : 'new' : a.checked_at ? 'checked' : 'new';
const tag = s => html`<span class="badge a-${s}">${t(ART[s])}</span>`;
const fileOf = (db, a) => db.get('SELECT * FROM files WHERE id=?', a.file_id);
const linkDays = s => Number(s.art_days ?? 14);
export const linkWorks = (a, today) => Boolean(a?.token) && a.link_until >= today;

export function newArtwork(db, req, orderId, fileId) {
  const o = db.get('SELECT * FROM orders WHERE id=?', orderId), last = artworkOf(db, orderId);
  if (['cancelled', 'delivered'].includes(o.status)) throw new UserError(t('This job is not in production'));
  if (last?.token) db.update('artworks', last.id, { token: null });
  db.insert('artworks', { order_id: orderId, no: (last?.no ?? 0) + 1, file_id: fileId, user_id: req.user.id, at: req.now });
  const all = stepsOf(db, orderId), art = all.find(s => s.kind === 'artwork' && s.status !== 'skipped');
  // Something was already made with the old version: nobody goes on until a person has looked at it.
  if (o.route === 'released' && art && later(all, art).some(s => s.good || s.bad || s.worked || s.status === 'running')) hold(db, req, o, t('New artwork version {0} after work had started', (last?.no ?? 0) + 1));
  sync(db, req, orderId);
}

/* What to do next about the artwork, for people who may. */
export function artStep(u, o, a) {
  const go = `/orders/${o.id}#tab-design`, st = artState(a), says = can(u, 'mockups') || can(u, 'orders');
  if (['none', 'changes'].includes(st) && can(u, 'mockups')) return { text: st === 'none' ? t('Upload the artwork for this job.') : t('The customer wants changes. Upload a new version.'), label: t('Add artwork'), href: go };
  if (['new', 'yes'].includes(st) && can(u, 'prepress')) return { text: t('Check the artwork before it goes on.'), label: t('Check artwork'), href: go };
  if (st === 'checked' && says) return { text: t('Send the artwork to the customer.'), label: t('Open artwork'), href: go };
  if (st === 'sent' && says) return { text: t('Has the customer agreed to the artwork?'), label: t('Record the answer'), href: go };
  return null;
}

export function artworkPanel(req, db, o) {
  const u = req.user, a = artworkOf(db, o.id), st = artState(a), edit = can(u, 'mockups') && !['cancelled', 'delivered'].includes(o.status), says = (edit || can(u, 'orders')) && a && !a.answer, done = a ? JSON.parse(a.checks) : [], all = db.all('SELECT a.*, u.name who FROM artworks a JOIN users u ON u.id=a.user_id WHERE order_id=? ORDER BY no DESC', o.id);
  const rounds = all.filter(x => x.answer === 'changes').length, free = req.s.free_changes === undefined || req.s.free_changes === '' ? null : Number(req.s.free_changes), sources = filesOf(db, 'source', o.id), mockups = edit ? designsOfOrder(db, o.id).flatMap(d => filesOf(db, 'mockup', d.id)).filter(f => !all.some(x => x.file_id === f.id)) : [];
  const notes = a ? db.all('SELECT x.*, u.name who, a.no FROM artwork_notes x JOIN users u ON u.id=x.user_id JOIN artworks a ON a.id=x.artwork_id WHERE a.order_id=? ORDER BY x.id DESC', o.id) : [];
  return html`<section class="card" data-tab="design" id="artwork"><div class="head"><h2>${t('Artwork for printing')}${a && html` <small>${t('Version')} ${n(a.no)}</small>`}</h2>${tag(st)}</div>
    ${a ? html`<div class="art"><div>${thumb(fileOf(db, a), 'thumb big')}<p class="sub">${fileOf(db, a).name}<br>${all[0].who} · ${n(a.at)}</p></div><div>
      <ul class="ticksum"><li class="${a.checked_at ? 'yes' : ''}">${a.checked_at ? html`${t('Checked by {0}', db.get('SELECT name FROM users WHERE id=?', a.checked_by).name)} · ${n(a.checked_at)}` : t('Not checked yet')}</li>
        <li class="${a.answer === 'yes' ? 'yes' : a.answer ? 'no' : ''}">${a.answer ? html`${a.answer === 'yes' ? t('{0} agreed', a.answer_name) : t('{0} wants changes', a.answer_name)} · ${t(ART_HOW[a.answer_how])} · ${n(a.answer_at)}${a.answer_note && html`<br>“${a.answer_note}”`}` : a.sent_at ? html`${t('Sent to the customer')} · ${t(ART_HOW[a.sent_how])} · ${n(a.sent_at)}` : t('Not sent to the customer yet')}</li></ul>
      ${can(u, 'prepress') && !a.checked_at && a.answer !== 'changes' && html`<form method="post" action="/artworks/${a.id}/check"><h3>${t('Before printing')}</h3>${Object.entries(CHECKS).map(([k, l]) => html`<label class="tick"><input type="checkbox" name="c_${k}" value="1" ${done.includes(k) && html`checked`}> ${t(l)}</label>`)}<button class="btn">${t('All right, save the check')}</button></form>`}
      ${says && html`<h3>${t('The customer')}</h3><div class="actions">${post(`/send/artwork/${a.id}`, t('Send to the customer'), { cls: 'btn' })}${!a.sent_at && portalUsers(db, o.customer_id).length > 0 && post(`/artworks/${a.id}/sent`, t('Show it in the customer login'), { cls: 'btn ghost', fields: { how: 'portal' } })}${post(`/artworks/${a.id}/link`, linkWorks(a, req.today) ? t('Make a new link') : t('Make an online link'), { cls: 'btn ghost' })}${!a.sent_at && html`<form method="post" action="/artworks/${a.id}/sent" class="inline sent">${select('how', ['whatsapp', 'email', 'signed'].map(k => [k, t({ ...ART_HOW, signed: 'Printed' }[k])]))}<button class="btn ghost">${t('Mark as sent')}</button></form>`}</div>
        ${linkWorks(a, req.today) && html`${field(t('Link for the customer'), input('link', `${req.protocol}://${req.get('host')}/a/${a.token}`, { readonly: true, 'data-copy': '', dir: 'ltr' }), t('works until {0}', a.link_until))}${post(`/artworks/${a.id}/link`, t('Switch the link off'), { cls: 'link danger', fields: { off: 1 } })}`}
        <form method="post" action="/artworks/${a.id}/answer"><div class="grid">${field(t('Who answered'), input('name', '', { required: true, placeholder: o.customer }))}${field(t('How'), select('how', ['told', 'whatsapp', 'email', 'signed'].map(k => [k, t(ART_HOW[k])])))}${field(t('Note'), input('note'), t('needed for changes'))}</div><button class="btn" name="answer" value="yes">${t('The customer agreed')}</button> <button class="btn ghost" name="answer" value="changes">${t('The customer wants changes')}</button></form>`}</div></div>` : html`<p class="empty">${t('Upload the final file that will be printed. The customer has to agree to it before printing.')}</p>`}
    ${rounds > 0 && html`<p class="${free !== null && rounds > free ? 'late' : 'sub'}">${t('Changes asked by the customer: {0}', rounds)}${free !== null && rounds > free && html`. ${t('{0} are free. You may charge for the rest.', free)}`}</p>`}
    ${edit && html`<details class="quick" ${(!a || a.answer === 'changes') && html`open`}><summary>${a ? t('Upload a new version') : t('Upload the artwork')}</summary>${a && st === 'approved' && html`<p class="late">${t('A new version has to be checked and agreed again before printing goes on.')}</p>`}${uploadForm(req, 'artwork', o.id)}
      ${mockups.length > 0 && html`<form method="post" action="/orders/${o.id}/artworks" class="row">${field(t('Or use a mockup of this job'), select('file_id', mockups.map(f => [f.id, f.name])))}<button class="btn ghost">${t('Use as artwork')}</button></form>`}<p class="sub">${t('The customer can open this file. It must not show the die line.')}</p></details>`}
    ${all.length > 1 && html`<details class="quick"><summary>${t('Older versions')}</summary>${table([t('Version'), t('File'), t('Date'), t('Status')], all.slice(1).map(x => html`<tr><td>${n(x.no)}</td><td><a href="/files/${x.file_id}" target="_blank" rel="noopener">${fileOf(db, x).name}</a></td><td>${n(x.at)}</td><td>${x.answer === 'changes' ? html`${t(ART.changes)}: ${x.answer_note}` : t('Replaced')}</td></tr>`), '')}</details>`}
    ${a && html`<details class="quick" ${notes.length > 0 && html`open`}><summary>${t('Notes between staff')} ${notes.length > 0 && n(notes.length)}</summary><ul class="list">${notes.map(x => html`<li>${x.text} <span>${x.who} · ${t('Version')} ${n(x.no)} · ${n(x.at)}</span></li>`)}</ul><form method="post" action="/artworks/${a.id}/note" class="row">${field(t('Note'), input('text', '', { required: true }))}<button class="btn ghost">${t('Save')}</button></form></details>`}
    ${(sources.length > 0 || edit) && html`<details class="quick" ${sources.length > 0 && html`open`}><summary>${t('Working files and files from the customer')}</summary>${sources.length > 0 && html`<div class="gallery">${sources.map(f => fileCard(req, f))}</div>`}${edit && uploadForm(req, 'source', o.id)}<p class="sub">${t('Only staff can open these.')}</p></details>`}</section>`;
}

export function artworkRoutes(app, db) {
  const find = req => { const a = db.get('SELECT * FROM artworks WHERE id=?', req.params.id) ?? (() => { throw new UserError(t('Record not found'), 404); })(), o = visible(db, req, a.order_id); if (artworkOf(db, o.id).id !== a.id) throw new UserError(t('There is a newer version of this artwork')); return { a, o }; };
  const either = (req, res, next) => { if (!can(req.user, 'mockups') && !can(req.user, 'orders')) throw new UserError(t('You do not have permission for this change'), 403); next(); };
  const act = (path, gate, fn) => app.post(`/artworks/:id/${path}`, gate, (req, res) => { const o = db.tx(() => { const x = find(req); fn(req, x.a, x.o); return x.o; }); res.redirect(`/orders/${o.id}#tab-design`); });
  app.post('/orders/:id/artworks', need('mockups'), (req, res) => {
    db.tx(() => {
      const o = visible(db, req), f = db.get("SELECT f.id FROM files f JOIN order_designs x ON x.design_id=f.design_id WHERE f.id=? AND f.kind='mockup' AND x.order_id=?", Number(req.body.file_id), o.id);
      if (!f) throw new UserError(t('File not found'), 404);
      if (artworkOf(db, o.id)?.file_id !== f.id) newArtwork(db, req, o.id, f.id);
    });
    res.redirect(`/orders/${req.params.id}#tab-design`);
  });
  act('check', need('prepress'), (req, a, o) => {
    const ok = Object.keys(CHECKS).filter(k => req.body[`c_${k}`] === '1'), all = ok.length === Object.keys(CHECKS).length;
    if (a.checked_at) return;
    if (!all) throw new UserError(t('Tick every point. If something is wrong, ask for a new version.'));
    db.update('artworks', a.id, { checks: JSON.stringify(ok), checked_by: req.user.id, checked_at: req.now });
    sync(db, req, o.id);
  });
  const waiting = a => { if (a.answer) throw new UserError(t('The customer has already answered this version')); };
  act('sent', either, (req, a) => { waiting(a); db.update('artworks', a.id, { sent_at: req.now, sent_how: oneOf(req.body.how, ['whatsapp', 'email', 'signed', 'portal'], t('How')) }); });
  act('link', either, (req, a) => {
    if (req.body.off) return db.update('artworks', a.id, { token: null });
    waiting(a);
    linkArt(db, req, a); if (!a.sent_at) db.update('artworks', a.id, { sent_at: req.now, sent_how: 'link' });
  });
  act('answer', either, (req, a, o) => { waiting(a); answerArt(db, req, a, o, { yes: oneOf(req.body.answer, ['yes', 'changes'], t('Your answer')), name: str(req.body.name, t('Who answered')), how: oneOf(req.body.how, ['told', 'whatsapp', 'email', 'signed'], t('How')), note: str(req.body.note, t('Note'), { required: false, max: 1000 }), by: req.user.id }); });
  act('note', (req, res, next) => next(), (req, a) => { db.insert('artwork_notes', { artwork_id: a.id, user_id: req.user.id, text: str(req.body.text, t('Note'), { max: 1000 }), at: req.now }); });

  // ---- the designers' list ----
  app.get('/design', need('mockups'), (req, res) => {
    const rows = db.all(`SELECT o.*, p.name customer, u.name designer FROM orders o JOIN parties p ON p.id=o.customer_id LEFT JOIN users u ON u.id=o.designer_id WHERE o.status='design' ${jobScope(req.user)} ORDER BY urgent DESC, due='', due, o.id`).map(o => ({ ...o, a: artworkOf(db, o.id) })).map(o => ({ ...o, st: artState(o.a) }));
    const people = db.all("SELECT id, name FROM users WHERE role='designer' AND active=1 ORDER BY name"), assign = can(req.user, 'orders'), left = o => !['approved', 'sent'].includes(o.st), hours = l => l.reduce((x, o) => x + (o.h_design ?? 0), 0);
    const card = o => html`<article class="todo ${o.due && o.due < req.today ? 'is-late' : ''}"><div>${o.a && thumb(fileOf(db, o.a), 'thumb tiny')}<div><a href="/orders/${o.id}#tab-design"><b>${o.title}</b></a> ${o.urgent === 1 && html`<b class="late">${t('Urgent')}</b>`}<br><span class="sub">${n(orderNo(o.id))} · ${o.customer}${o.due && html` · ${t('Due')} ${n(o.due)}`}${o.h_design != null && html` · ${n(o.h_design)} ${t('hours')}`}</span></div></div>
      <div class="do">${tag(o.st)}${assign ? html`<form method="post" action="/orders/${o.id}/designer" class="inline sent">${select('designer_id', [['', t('Nobody')], ...people.map(p => [p.id, p.name])], o.designer_id)}<button class="btn small ghost">${t('Give')}</button></form>` : o.designer}</div></article>`;
    const group = (title, l, empty) => (l.length > 0 || empty) && html`<section><h2>${title} <span class="count">${n(l.length)}</span></h2>${l.map(card)}${!l.length && html`<p class="empty card">${empty}</p>`}</section>`;
    res.page(t('Design work'), html`<h1>${t('Design work')}</h1>${can(req.user, 'alljobs') && people.length > 0 && html`<section class="card"><h2>${t('Who has how much')}</h2>${table([t('Designer'), t('Jobs to do'), t('Hours'), t('Waiting for customers')], [...people, { id: null, name: t('Nobody') }].map(p => { const l = rows.filter(o => (o.designer_id ?? null) === p.id); return html`<tr><td>${p.name}</td><td>${n(l.filter(left).length)}</td><td>${n(hours(l.filter(left)))}</td><td>${n(l.filter(o => o.st === 'sent').length)}</td></tr>`; }), '')}</section>`}
      ${group(t('To do'), rows.filter(left), t('No design work is waiting.'))}${group(t(ART.sent), rows.filter(o => o.st === 'sent'))}${group(t(ART.approved), rows.filter(o => o.st === 'approved'))}`);
  });
  app.post('/orders/:id/designer', need('orders'), (req, res) => {
    db.tx(() => { const o = visible(db, req), id = req.body.designer_id ? num(req.body.designer_id, t('Designer')) : null; if (id && !db.get("SELECT 1 FROM users WHERE id=? AND role='designer'", id)) throw new UserError(t('Record not found')); db.update('orders', o.id, { designer_id: id }); for (const s of stepsOf(db, o.id).filter(x => x.kind === 'artwork' && x.status !== 'done')) db.update('job_steps', s.id, { user_id: id }); });
    res.redirect('/design');
  });
}
export function answerArt(db, req, a, o, { yes, name, how, note, by = null }) {
  if (yes === 'changes' && !note) throw new UserError(t('Write what has to change'));
  db.update('artworks', a.id, { answer: yes, answer_name: name, answer_how: how, answer_note: note, answer_at: req.now, answer_by: by, ...a.sent_at ? {} : { sent_at: req.now, sent_how: how } });
  // Without a login there is nobody to write the step under, so it goes under the person who uploaded the file.
  sync(db, by ? req : { ...req, s: req.s, today: req.today, now: req.now, user: db.get('SELECT * FROM users WHERE id=?', a.user_id) }, o.id);
}
export const answerAlone = (db, req, a, o, how) => { if (!a.answer) answerArt(db, req, a, o, { yes: oneOf(req.body.answer, ['yes', 'changes'], t('Your answer')), name: str(req.body.name, t('Your name')), how, note: str(req.body.note, t('What has to change?'), { required: false, max: 1000 }) }); };
export const linkArt = (db, req, a) => db.update('artworks', a.id, { token: randomBytes(32).toString('base64url'), link_until: new Date(Date.parse(req.today) + linkDays(req.s) * 864e5).toISOString().slice(0, 10) });
// The file and the two buttons, as the customer sees them.
export const artAnswerForm = (db, a, url, action, name = '') => { const f = fileOf(db, a); return html`<a class="proof" href="${url}" target="_blank" rel="noopener">${f.mime.startsWith('image/') ? html`<img src="${url}" alt="${f.name}">` : html`<span class="btn ghost">${t('Open the file')}</span>`}</a><p class="sub">${t('Version')} ${n(a.no)} · ${f.name}</p>
  ${a.answer ? html`<p class="stamp ${a.answer === 'yes' ? 'ok' : ''}">${t('Thank you. Your answer is saved.')} ${n(a.answer_at)}</p>` : html`<form method="post" action="${action}"><h2>${t('Your answer')}</h2>${field(t('Your name'), input('name', name, { required: true, autocomplete: 'name' }))}${field(t('What has to change?'), area('note'), t('needed for changes'))}<div class="actions"><button class="btn big" name="answer" value="yes">${t('I agree, print it')}</button><button class="btn ghost" name="answer" value="changes">${t('Please change it')}</button></div></form>`}`; };

/* The page behind the online link: this one file and two buttons. No login, no other data of the job. */
export function publicArtworkRoutes(app, db) {
  const find = req => { const a = db.get('SELECT * FROM artworks WHERE token=?', String(req.params.token)); if (!linkWorks(a, req.today)) throw new UserError(t('This link does not work any more. Ask the press for a new one.'), 404); const o = db.get('SELECT * FROM orders WHERE id=?', a.order_id); if (o.status === 'cancelled') throw new UserError(t('This link does not work any more. Ask the press for a new one.'), 404); return { a, o }; };
  app.get('/a/:token/file', (req, res) => app.locals.sendFile(req, res, fileOf(db, find(req).a)));
  app.get('/a/:token', (req, res) => {
    const { a, o } = find(req), url = `/a/${a.token}/file`;
    res.page(o.title, html`<section class="card"><p class="sub">${req.s.name}</p><h1>${o.title}</h1><p>${t('Please look at the artwork carefully: words, numbers, colours and size. We print exactly this file.')}</p>
      ${artAnswerForm(db, a, url, `/a/${a.token}`)}</section>`);
  });
  app.post('/a/:token', (req, res) => {
    db.tx(() => { const { a, o } = find(req); answerAlone(db, req, a, o, 'link'); });
    res.redirect(`/a/${req.params.token}`);
  });
}
