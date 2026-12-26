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
