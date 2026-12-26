import { t } from '../public/i18n.js';
import busboy from 'busboy';
import { createWriteStream, mkdirSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, resolve } from 'node:path';
import { UserError, html, can } from './util.js';
import { field, post, n } from './layout.js';
import { orderOf, visible, seesPrices } from './jobs.js';
import { activityOf, leadOf } from './crm.js';
import { deliveryOf, claimOf, claims } from './delivery.js';
import { newArtwork } from './artwork.js';

const MB = 1024 * 1024;
export const MAX_MB = 150;
const IMAGES = ['image/png', 'image/jpeg', 'image/webp'];
const DIE_EXT = ['.pdf', '.ai', '.eps', '.dxf', '.cdr', '.svg', '.png', '.jpg', '.jpeg'];
// owner: column of files that links the upload to its record. cap: who may add and remove it.
const KINDS = {
  logo: { cap: 'customers', accept: '.png,.jpg,.jpeg,.webp', label: 'Logo', owner: 'party_id', table: 'parties', back: '/customers/' },
  mockup: { cap: 'mockups', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Mockup', owner: 'design_id', table: 'designs', back: '/designs/' },
  dieline: { cap: 'dies', accept: DIE_EXT.join(','), label: 'Die line file', owner: 'die_id', table: 'dies', back: '/dies/' },
  evidence: { cap: 'orders', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Photo, scan or PDF', owner: 'quotation_id', table: 'quotations', back: '/quotations/' },
  artwork: { cap: 'mockups', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Artwork for printing', owner: 'order_id', table: 'orders', back: '/orders/', keep: true },
  source: { cap: 'mockups', accept: '.ai,.eps,.cdr,.psd,.indd,.tif,.tiff,.svg,.pdf,.png,.jpg,.jpeg,.webp', label: 'Working file or file from the customer', owner: 'order_id', table: 'orders', back: '/orders/' },
  check: { cap: 'stage', accept: '.png,.jpg,.jpeg,.webp', label: 'Photo', owner: 'step_id', table: 'job_steps', back: '/work/' },
  proof: { cap: 'deliver', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Photo, scan or PDF', owner: 'delivery_id', table: 'deliveries', back: '/deliveries/' },
  complaint: { cap: '', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Photo, scan or PDF', owner: 'complaint_id', table: 'complaints', back: '/complaints/' },
  staffdoc: { cap: 'staff', accept: '.png,.jpg,.jpeg,.webp,.pdf', label: 'Scan, photo or PDF', owner: 'doc_id', table: 'employee_docs', back: '/staff/doc/' },
  request: { cap: 'crm', accept: '.pdf,.png,.jpg,.jpeg,.webp,.ai,.eps,.cdr,.psd,.svg,.tif,.tiff,.zip', label: 'Drawing, logo or photo', owner: 'lead_id', table: 'leads', back: '/leads/' },
  visit: { cap: 'crm', accept: '.png,.jpg,.jpeg,.webp', label: 'Photo', owner: 'activity_id', table: 'activities', back: '/activities/' },
};
const limitMb = (s, kind) => kind === 'logo' ? 5 : ['evidence', 'visit', 'check', 'proof', 'complaint', 'staffdoc'].includes(kind) ? 20 : Number(s.mockup_mb || 100);

// The type comes from the file's own bytes, never from its name or what the browser claims.
function sniff(b) {
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return 'application/octet-stream';
}
async function head(path) {
  const f = await open(path);
  try { const b = Buffer.alloc(16); await f.read(b, 0, 16, 0); return b; } finally { await f.close(); }
}

// Streams the "file" (and optional preview "thumb") parts to disk, so a 150 MB upload never sits in memory.
export async function receive(req, dir, maxBytes) {
  if (!req.is('multipart/form-data')) throw new UserError(t('Choose a file'));
  const got = {}, writes = [];
  let failed = false, bb;
  const note = p => p.catch(() => { failed = true; }); // handled at once: a dropped connection must not become an unhandled rejection
  try { bb = busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 2, fields: 5, fileSize: maxBytes } }); } catch { throw new UserError(t('Choose a file')); }
  bb.on('file', (name, stream, info) => {
    if (!['file', 'thumb'].includes(name) || got[name]) return stream.resume();
    const f = got[name] = { path: join(dir, `tmp-${randomBytes(12).toString('hex')}`), name: info.filename || '', size: 0 };
    stream.on('data', d => { f.size += d.length; });
    writes.push(note(pipeline(stream, createWriteStream(f.path)).then(() => { f.tooBig = stream.truncated; })));
  });
  await note(pipeline(req, bb));
  await Promise.all(writes);
  return { got, failed };
}

export const uploadForm = (req, kind, id) => {
  const k = KINDS[kind], mb = limitMb(req.s, kind);
  return html`<form method="post" enctype="multipart/form-data" action="/upload/${kind}/${id}" class="upload" data-max="${mb}">
    ${field(t(k.label), html`<input type="file" name="file" accept="${k.accept}" required>`, t('Up to {0} MB', mb))}
    <button class="btn ghost">${t('Upload')}</button><progress max="1" value="0" hidden></progress></form>`;
};
export const thumb = (f, cls = 'thumb') => html`<a class="${cls}" href="/files/${f.id}" target="_blank" rel="noopener">${f.has_thumb || (IMAGES.includes(f.mime) && f.size < MB / 2) ? html`<img src="/files/${f.id}${f.has_thumb ? '?thumb=1' : ''}" alt="${f.name}" loading="lazy">` : html`<span>${extname(f.name).slice(1).toUpperCase() || 'FILE'}</span>`}</a>`;
export const fileCard = (req, f) => html`<figure class="file">${thumb(f)}<figcaption>${f.name}<br><span class="sub">${f.size < MB ? html`${n(Math.ceil(f.size / 1024))} KB` : html`${n(Math.round(f.size / MB * 10) / 10)} MB`}</span> ${!KINDS[f.kind].keep && can(req.user, KINDS[f.kind].cap) && post(`/files/${f.id}/delete`, t('Delete'), { cls: 'link danger', confirm: t('Delete this file?') })}</figcaption></figure>`;
export const filesOf = (db, kind, id) => db.all(`SELECT * FROM files WHERE kind=? AND ${KINDS[kind].owner}=? ORDER BY id DESC`, kind, id);
export const logoOf = (db, partyId) => db.get("SELECT * FROM files WHERE kind='logo' AND party_id=?", partyId);
export const logoImg = f => f && html`<img class="logo" src="/files/${f.id}?thumb=1" alt="">`;

// Papers of staff: for the staff office, within its branch, and for the person they belong to.
function staffOnly(db, req, id) {
  const e = db.get('SELECT e.id, e.branch_id FROM employee_docs x JOIN employees e ON e.id=x.employee_id WHERE x.id=?', id), u = req.user;
  if (!e || !(e.id === u.employee_id || (can(u, 'staff') && (!u.branch_id || e.branch_id === u.branch_id)))) throw new UserError(t('File not found'), 404);
}
// Proof and visit photos can only be reached by people who can open the quotation or the visit; both calls refuse everyone else.
const guard = (db, req, kind, id) => { if (kind === 'staffdoc') staffOnly(db, req, id); else if (kind === 'proof') deliveryOf(db, req, id); else if (kind === 'complaint') { if (!claims(req.user)) throw new UserError(t('You do not have permission for this page'), 403); claimOf(db, req, id); } else if (kind === 'evidence') orderOf(db, req, db.get('SELECT so_id v FROM quotations WHERE id=?', id).v); else if (kind === 'visit' || kind === 'request') { if (!can(req.user, 'crm')) throw new UserError(t('You do not have permission for this page'), 403); (kind === 'visit' ? activityOf : leadOf)(db, req, id); } else if (kind === 'artwork' || kind === 'source') visible(db, req, id); else if (kind === 'check') visible(db, req, db.get('SELECT order_id v FROM job_steps WHERE id=?', id).v); };
const GUARDED = ['request', 'staffdoc', 'proof', 'complaint', 'evidence', 'visit', 'artwork', 'source', 'check'];
// Salesmen reach a product only through one of their own jobs; other staff may open any product.
export const seesDesign = (db, u, id) => can(u, 'alljobs') || can(u, 'customers') || Boolean(db.get('SELECT 1 FROM order_designs x JOIN orders o ON o.id=x.order_id WHERE x.design_id=? AND o.salesman_id=?', id, u.id));

function sendFile(req, res, f, dir) {
  const small = req.query.thumb === '1' && f.has_thumb;
  const inline = small || [...IMAGES, 'application/pdf'].includes(f.mime);
  res.attachment(f.name);
  if (inline) res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
  res.type(small ? 'image/jpeg' : f.mime);
  res.set('Cache-Control', f.kind === 'staffdoc' ? 'no-store' : 'private, max-age=3600');
  res.sendFile(small ? `${f.disk}-t` : f.disk, { root: dir, cacheControl: false });
}

// A customer opens their logo and mockups, the artwork that was sent to them, and what their own logins uploaded. Never a die line or a working file.
const ofParty = (db, user, party) => Boolean(db.get("SELECT 1 FROM users WHERE id=? AND party_id=? AND role='customer'", user, party));
const theirs = (db, u, f) => (['logo', 'mockup'].includes(f.kind) && f.party_id === u.party_id) || (['request', 'complaint'].includes(f.kind) && ofParty(db, f.user_id, u.party_id))
  || (['artwork', 'mockup'].includes(f.kind) && Boolean(db.get("SELECT 1 FROM artworks a JOIN orders o ON o.id=a.order_id WHERE a.file_id=? AND o.customer_id=? AND o.status<>'cancelled' AND a.sent_at IS NOT NULL AND a.no=(SELECT MAX(no) FROM artworks WHERE order_id=o.id)", f.id, u.party_id)));

export function fileRoutes(app, db, dir) {
  dir = resolve(dir);
  mkdirSync(dir, { recursive: true });
  const erase = f => Promise.all([rm(join(dir, f.disk), { force: true }), rm(join(dir, `${f.disk}-t`), { force: true })]);
  app.locals.eraseFiles = files => Promise.all(files.map(erase));

  app.post('/upload/:kind/:id', async (req, res) => {
    const k = Object.hasOwn(KINDS, req.params.kind) && KINDS[req.params.kind], kind = req.params.kind;
    if (!k) throw new UserError(t('Page not found'), 404);
    const outside = req.user.role === 'customer', owner = db.get(`SELECT * FROM ${k.table} WHERE id=?`, req.params.id);
    if (outside ? !['request', 'complaint'].includes(kind) : !can(req.user, k.cap)) throw new UserError(t('You do not have permission for this change'), 403);
    if (outside && !(owner && ofParty(db, owner.user_id, req.user.party_id))) throw new UserError(t('Record not found'), 404);
    if (outside && filesOf(db, kind, owner.id).length >= 10) throw new UserError(t('You can add up to {0} files', 10));
    if (!owner || (kind === 'logo' && owner.kind !== 'customer')) throw new UserError(t('Record not found'), 404);
    if (!outside) guard(db, req, kind, owner.id);
    if (kind === 'artwork' && ['cancelled', 'delivered'].includes(owner.status)) throw new UserError(t('This job is not in production'));
    const mb = limitMb(req.s, kind);
    const { got: { file, thumb: small }, failed } = await receive(req, dir, mb * MB);
    try {
      if (file?.tooBig) throw new UserError(t('The file is larger than {0} MB', mb), 413);
      if (failed) throw new UserError(t('The upload did not finish. Try again.'));
      if (!file?.size) throw new UserError(t('Choose a file'));
      const ext = extname(file.name).toLowerCase(), mime = sniff(await head(file.path));
      const ok = kind === 'dieline' ? DIE_EXT.includes(ext) : ['source', 'request'].includes(kind) ? k.accept.split(',').includes(ext) : IMAGES.includes(mime) || (['mockup', 'evidence', 'artwork', 'proof', 'complaint', 'staffdoc'].includes(kind) && mime === 'application/pdf');
      if (!ok) throw new UserError(t('This type of file is not accepted. Use: {0}', k.accept.replaceAll(',', ', ')));
      const hasThumb = small?.size > 0 && !small.tooBig && small.size < MB && sniff(await head(small.path)) === 'image/jpeg';
      const disk = randomBytes(16).toString('hex'), old = kind === 'logo' ? filesOf(db, 'logo', owner.id) : [];
      await rename(file.path, join(dir, disk));
      if (hasThumb) await rename(small.path, join(dir, `${disk}-t`));
      db.tx(() => {
        for (const o of old) db.remove('files', o.id);
        const id = db.insert('files', { kind, disk, party_id: kind === 'logo' ? owner.id : kind === 'mockup' ? owner.party_id : null, design_id: kind === 'mockup' ? owner.id : null, die_id: kind === 'dieline' ? owner.id : null, quotation_id: kind === 'evidence' ? owner.id : null, doc_id: kind === 'staffdoc' ? owner.id : null, activity_id: kind === 'visit' ? owner.id : null, lead_id: kind === 'request' ? owner.id : null, order_id: ['artwork', 'source'].includes(kind) ? owner.id : null, step_id: kind === 'check' ? owner.id : null, delivery_id: kind === 'proof' ? owner.id : null, complaint_id: kind === 'complaint' ? owner.id : null,
          name: file.name.slice(0, 200), mime: ext === '.ai' ? 'application/octet-stream' : mime, size: file.size, has_thumb: hasThumb ? 1 : 0, user_id: req.user.id, at: req.now });
        if (kind === 'artwork') newArtwork(db, req, owner.id, id);
      });
      await Promise.all(old.map(erase));
    } finally {
      for (const f of [file, small]) if (f) await rm(f.path, { force: true });
    }
    res.redirect((outside ? `/portal/${kind}s/` : k.back) + owner.id);
  });

  const find = id => db.get('SELECT * FROM files WHERE id=?', id) ?? (() => { throw new UserError(t('File not found'), 404); })();
  app.get('/files/:id', (req, res) => {
    const f = find(req.params.id), u = req.user;
    const allowed = u.role === 'customer' ? theirs(db, u, f) : f.kind === 'dieline' ? can(u, 'viewdies') : GUARDED.includes(f.kind) ? guard(db, req, f.kind, f[KINDS[f.kind].owner]) ?? (f.kind !== 'evidence' || seesPrices(u)) : f.kind === 'logo' || seesDesign(db, u, f.design_id);
    if (!allowed) throw new UserError(t('File not found'), 404);
    sendFile(req, res, f, dir);
  });
  app.locals.sendFile = (req, res, f) => sendFile(req, res, f, dir);
  app.post('/files/:id/delete', async (req, res) => {
    const f = find(req.params.id), k = KINDS[f.kind];
    if (!can(req.user, k.cap)) throw new UserError(t('You do not have permission for this change'), 403);
    guard(db, req, f.kind, f[k.owner]);
    if (k.keep || db.get('SELECT 1 FROM artworks WHERE file_id=?', f.id)) throw new UserError(t('This file is the artwork of a job, so it is kept. Upload a new version instead.'));
    db.remove('files', f.id);
    await erase(f);
    res.redirect(k.back + f[k.owner]);
  });
}
