import { t } from '../public/i18n.js';
import { html } from './util.js';

/* Charts drawn on the server. Positions are in percent, so text keeps its size on a phone. Every chart has its numbers in a table as well.
   One scale per chart, colours stay with their series, and a pointer or the keyboard shows the value (app.js, data-tip). */
export const short = v => { const a = Math.abs(v); return a >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(v / 1e3)}K` : a >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : `${+v.toFixed(1)}`; };
export function ticks(min, max) {
  const span = Math.max(max, 0) - Math.min(min, 0) || 1, raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw), out = [];
  for (let k = Math.floor(Math.min(min, 0) / step); k <= Math.ceil(Math.max(max, 0) / step); k++) out.push(+(k * step).toPrecision(12));
  return out;
}
// rows: [{ label, values: [..] }], series: names in a fixed order, show: how a value is written.
export function columns(title, rows, series, show) {
  const all = rows.flatMap(r => r.values), marks = ticks(Math.min(...all), Math.max(...all)), lo = marks[0], hi = marks.at(-1), H = 190, y = v => H - (v - lo) / (hi - lo) * H, slot = 100 / rows.length, k = series.length, w = slot * (k > 1 ? .32 : .5);
  return html`<figure class="chart"><figcaption><h2>${title}</h2>${k > 1 && html`<p class="legend">${series.map((s, i) => html`<span><i class="s${i + 1}"></i>${s}</span>`)}</p>`}</figcaption>
    <div class="plot" dir="ltr"><div class="scale" aria-hidden="true">${marks.toReversed().map(m => html`<span>${short(m)}</span>`)}</div>
      <div><svg width="100%" height="${H}" role="img" aria-label="${title}">${marks.map(m => html`<line x1="0" x2="100%" y1="${y(m)}" y2="${y(m)}" class="${m === 0 ? 'zero' : 'grid'}"/>`)}
        ${rows.map((r, i) => r.values.map((v, j) => { const x = slot * i + (slot - w * k - (k - 1) * .4) / 2 + j * (w + .4), top = Math.min(y(v), y(0)), h = Math.abs(y(v) - y(0)); return html`<svg x="${x}%" y="${top}" width="${w}%" height="${Math.max(h, v ? 1 : 0)}"><rect class="s${j + 1}" width="100%" height="${h + 4}" y="${v < 0 ? -4 : 0}" rx="4"/></svg>`; }))}
        ${rows.map((r, i) => html`<rect class="hit" tabindex="0" x="${slot * i}%" width="${slot}%" height="${H}" data-tip="${[r.label, ...r.values.map((v, j) => `${k > 1 ? `${series[j]}: ` : ''}${show(v)}`)].join('\n')}"/>`)}</svg>
        <div class="names">${rows.map(r => html`<span>${r.label}</span>`)}</div></div></div>
    <details><summary>${t('Show the numbers')}</summary><div class="scroll"><table><thead><tr><th></th>${series.map(s => html`<th>${s}</th>`)}</tr></thead><tbody>${rows.map(r => html`<tr><td>${r.label}</td>${r.values.map(v => html`<td>${show(v)}</td>`)}</tr>`)}</tbody></table></div></details></figure>`;
}
// Bars that lie down, with the value written beside each: the list is its own table. rows: [{ label, value, href, note }]
export function bars(title, rows, show, { max, empty, note, link } = {}) {
  const top = max ?? Math.max(...rows.map(r => Math.abs(r.value)), 0);
  return html`<figure class="chart"><figcaption><h2>${title}</h2></figcaption>${rows.length ? html`<dl class="bars">${rows.map(r => html`<div><dt>${r.href ? html`<a href="${r.href}">${r.label}</a>` : r.label}</dt><dd><svg width="100%" height="14" aria-hidden="true"><rect class="rail" width="100%" height="14" rx="4"/>${r.value > 0 && top > 0 && html`<rect class="s1" width="${Math.min(100, r.value / top * 100)}%" height="14" rx="4"/>`}</svg><b>${show(r.value)}${r.note && html` <small>${r.note}</small>`}</b></dd></div>`)}</dl>` : html`<p class="empty">${empty ?? t('No records')}</p>`}${note && html`<p class="sub">${note}</p>`}${link}</figure>`;
}
