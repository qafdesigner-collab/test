import { t } from '../public/i18n.js';
import { html, STAGES, STATUS } from './util.js';
import { n, orderNo } from './layout.js';
import { designsOf, designsOfOrder, size } from './designs.js';
import { artworkOf } from './work.js';
import { filesOf, logoOf, logoImg, thumb } from './files.js';

// What a customer sees: own jobs, their stage, and mockups. No prices, costs, dies or staff names.
export function portalRoutes(app, db) {
  app.use((req, res, next) => {
    if (req.user.role !== 'customer') return req.path.startsWith('/portal') ? res.redirect('/') : next();
    return /^\/(portal|files\/\d+)\/?$/.test(req.path) && req.method === 'GET' ? next() : res.redirect('/portal');
  });
  app.get('/portal', (req, res) => {
    const p = db.get('SELECT * FROM parties WHERE id=?', req.user.party_id), keys = Object.keys(STAGES);
    const jobs = db.all("SELECT * FROM orders WHERE customer_id=? AND status<>'cancelled' ORDER BY status='delivered', id DESC LIMIT 100", p.id).map(o => ({ ...o, a: artworkOf(db, o.id) }));
    const mockups = d => filesOf(db, 'mockup', d.id).map(f => thumb(f));
    res.page(p.name, html`<div class="profile">${logoImg(logoOf(db, p.id))}<div><h1>${p.name}</h1><p class="sub">${n(p.phone)} ${p.city}</p></div></div>
      <h2>${t('Your jobs')}</h2>${jobs.map(o => { const at = keys.indexOf(o.status); return html`<section class="card"><div class="head"><div><h3>${o.title}</h3><p class="sub">${n(orderNo(o.id))} ${o.due && html`${t('· Due')} ${n(o.due)}`}</p></div>${at < 0 && t(STATUS[o.status])}</div>
        ${at >= 0 && html`<ol class="track">${keys.map((s, i) => html`<li class="c-${s} ${i <= at ? 'done' : ''}" ${i === at && html`aria-current="step"`}>${t(STAGES[s])}</li>`)}</ol>`}
        ${o.a?.sent_at && o.a.token && o.a.link_until >= req.today && html`<p><a class="btn ${o.a.answer ? 'ghost' : ''}" href="/a/${o.a.token}">${o.a.answer ? t('Artwork you answered') : t('Look at the artwork and answer')}</a></p>`}<div class="gallery">${designsOfOrder(db, o.id).map(mockups)}</div></section>`; })}${!jobs.length && html`<p class="empty">${t('No jobs')}</p>`}
      <h2>${t('Made for you')}</h2><div class="gallery">${designsOf(db, p.id).map(d => html`<figure class="file">${mockups(d)}<figcaption>${d.title}<br><span class="sub">${t(d.kind)} ${size(d)}</span></figcaption></figure>`)}</div>`);
  });
}
