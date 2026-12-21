// Shared HTML for the parts Nathaniel can edit. Used by the build and by the live page.
import { money, priceText, serveOptions, prepDays, SERVE_LONG, fmtRange } from './core.js';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const ORNAMENT = `<svg class="orn" viewBox="0 0 120 12" aria-hidden="true"><path d="M0 6h50M70 6h50" stroke="currentColor" stroke-width=".8"/><path d="M60 1l8 5-8 5-8-5z" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="60" cy="6" r="2.2" fill="currentColor"/></svg>`;

const needsPicker = i => Boolean(i.flavors || i.sizes.length > 1 || serveOptions(i).length > 1);
const dishMeta = i => {
  const bits = [];
  const sv = serveOptions(i);
  if (sv.length > 1) bits.push('Hot or frozen');
  else if (sv[0] === 'frozen') bits.push('Sold frozen');
  else if (sv[0] === 'hot') bits.push('Served hot');
  if (prepDays(i) > 1) bits.push(`Order ${prepDays(i)} days ahead`);
  else if (prepDays(i) === 0) bits.push('Same day pickup');
  if (i.window && i.window.from && i.window.to) bits.push(`Pickup ${fmtRange(i.window.from, i.window.to)}`);
  return bits.length ? `<p class="dish-meta">${bits.map(esc).join(' <span aria-hidden="true">\u00b7</span> ')}</p>` : '';
};

const sheet = (g, n) => `<article class="sheet" aria-labelledby="m-${n}">
  <h3 class="sheet-title" id="m-${n}">${esc(g.group)}</h3>
  ${ORNAMENT}
  ${g.blurb ? `<p class="sheet-note">${esc(g.blurb)}</p>` : ''}
  <ul class="dishes">
    ${g.items.filter(i => !i.hidden).map(i => `<li data-dish="${esc(i.id)}" class="dish${i.sizes.length > 2 ? ' many' : ''}${i.photo ? ' has-photo' : ''}">
      ${i.photo ? `<img class="dish-photo" src="${esc(i.photo.src)}" alt="${esc(i.photo.alt || i.name)}" width="64" height="64" loading="lazy" decoding="async">` : ''}
      <p class="dish-line"><span class="dish-name">${esc(i.name)}${i.sub ? ` <i>${esc(i.sub)}</i>` : ''}</span><span class="leader" aria-hidden="true"></span><span class="dish-price">${esc(priceText(i))}</span></p>
      ${i.desc ? `<p class="dish-desc">${esc(i.desc)}</p>` : ''}
      ${dishMeta(i)}
      ${i.flavors ? `<p class="dish-flavors">${i.flavors.map(f => esc(f.name)).join(' <span aria-hidden="true">\u00b7</span> ')}</p>` : ''}
      <p class="dish-count" data-count="${i.id}" hidden></p>
      <button type="button" class="dish-add" data-add="${i.id}"${needsPicker(i) ? ` aria-expanded="false" aria-controls="pk-${i.id}"` : ''} aria-label="Add ${esc(i.name)} to your pickup order">+</button>
      ${needsPicker(i) ? `<div class="picker" id="pk-${i.id}" hidden>
        ${i.flavors ? `<fieldset class="chips"><legend>${i.id === 'empanadas' ? 'Which filling?' : 'Which flavor?'}</legend>${i.flavors.map(f => `<label class="chip"><input type="radio" name="f-${i.id}" value="${f.id}"><span>${esc(f.name)}</span></label>`).join('')}</fieldset>` : ''}
        ${i.sizes.length > 1 ? `<fieldset class="chips"><legend>Size</legend>${i.sizes.map((z, n) => `<label class="chip"><input type="radio" name="s-${i.id}" value="${z.id}"${n === 0 ? ' checked' : ''}><span>${z.label} ${money(z.price)}</span></label>`).join('')}</fieldset>` : ''}
        ${serveOptions(i).length > 1 ? `<fieldset class="chips"><legend>Hot or frozen?</legend>${serveOptions(i).map(v => `<label class="chip"><input type="radio" name="v-${i.id}" value="${v}"><span>${esc(SERVE_LONG[v])}</span></label>`).join('')}</fieldset>` : ''}
        <div class="picker-row">
          <span class="stepper small"><button type="button" data-pstep="-1" aria-label="One less">\u2212</button><input class="qty" type="number" min="1" max="50" value="1" aria-label="How many"><button type="button" data-pstep="1" aria-label="One more">+</button></span>
          <button type="button" class="btn small" data-picker-add="${i.id}">Add to order</button>
        </div>
        <p class="picker-err" role="alert"></p>
      </div>` : ''}
    </li>`).join('\n    ')}
  </ul>
</article>`;

export function sheetsHTML(menu) {
  const groups = menu.filter(g => g.items.some(i => !i.hidden));
  const left = groups.filter((g, i) => i % 2 === 0);
  const right = groups.filter((g, i) => i % 2 === 1);
  const idx = g => groups.indexOf(g);
  return `<div class="sheet-col">${left.map(g => sheet(g, idx(g))).join('')}</div>
    <div class="sheet-col">${right.map(g => sheet(g, idx(g))).join('')}</div>`;
}

export function goodsHTML(goods) {
  return goods.filter(g => g.src).map(g => `<figure>
    <div class="slot"><img src="${esc(g.src)}" alt="${esc(g.alt)}" loading="lazy" decoding="async"></div>
    ${g.caption ? `<figcaption class="name">${esc(g.caption)}</figcaption>` : ''}
  </figure>`).join('\n      ');
}
