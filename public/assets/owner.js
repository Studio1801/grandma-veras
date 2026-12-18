// Owner page: hours and markets, menu, words and photos. Every save goes live right away.
import { DAY_NAMES, COPY_FIELDS, PHOTO_SLOTS, DEFAULT_PHOTOS, slug } from './core.js';
import { loadHours } from './site.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const KEY = 'gv-owner';
let password = sessionStorage.getItem(KEY) || '';
let hours = null;
let content = null;

const loginForm = document.querySelector('[data-login]');
const dash = document.querySelector('[data-dash]');
const hoursForm = document.querySelector('[data-editor]');
const menuForm = document.querySelector('[data-menu-editor]');
const wordsForm = document.querySelector('[data-words-editor]');
const photosForm = document.querySelector('[data-photos-editor]');

const api = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-password': password }, body: JSON.stringify(body) });
const now = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const saveBar = label => `<div class="save-bar"><button class="btn" type="submit" data-save>${label}</button><span class="save-msg" data-save-msg role="status"></span></div>`;

/* Tabs */
dash.addEventListener('click', e => {
  const tab = e.target.closest('[data-tab]');
  if (!tab) return;
  dash.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  dash.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
  window.scrollTo({ top: 0 });
});

/* ---------- Hours and markets ---------- */
const dayOptions = sel => WEEK.map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${DAY_NAMES[k]}</option>`).join('');

function marketBlock(m, i) {
  return `<div class="market-edit" data-market="${i}">
    <input type="hidden" name="id" value="${esc(m.id)}">
    <div class="row">
      <label>Market name<input type="text" name="name" value="${esc(m.name)}" required></label>
      <label>Day<select name="day">${dayOptions(m.day)}</select></label>
      <label>From<input type="time" name="from" value="${esc(m.from)}" required></label>
      <label>To<input type="time" name="to" value="${esc(m.to)}" required></label>
    </div>
    <div class="row two">
      <label>Spot at the market<input type="text" name="place" value="${esc(m.place)}" placeholder="For example, Historic Train Station"></label>
      <label>Address<input type="text" name="address" value="${esc(m.address)}"></label>
    </div>
    <label>Note for customers<input type="text" name="note" value="${esc(m.note)}" placeholder="For example, closed on Thanksgiving weekend"></label>
    <div class="row-actions">
      <label class="toggle"><input type="checkbox" name="confirmed"${m.confirmed ? ' checked' : ''}> Details confirmed (hides the "to confirm" note)</label>
      <button type="button" class="text-btn" data-remove="${i}">Remove this market</button>
    </div>
  </div>`;
}

function renderHours() {
  const k = hours.kitchen;
  hoursForm.innerHTML = `
  <section class="owner-section">
    <h2>Kitchen pickup hours</h2>
    ${WEEK.map(d => `<div class="day-row${k.days[d].open ? '' : ' is-off'}" data-day="${d}">
      <strong>${DAY_NAMES[d]}</strong>
      <label class="toggle"><input type="checkbox" name="open"${k.days[d].open ? ' checked' : ''}> Open</label>
      <span class="times">
        <input type="time" name="from" value="${esc(k.days[d].from)}" aria-label="${DAY_NAMES[d]} opens">
        <span>to</span>
        <input type="time" name="to" value="${esc(k.days[d].to)}" aria-label="${DAY_NAMES[d]} closes">
      </span>
    </div>`).join('')}
  </section>
  <section class="owner-section">
    <h2>Short note on the website</h2>
    <p class="lede small">Optional. Shows with today's hours and on the hours page. Leave it empty to hide it.</p>
    <textarea name="notice" maxlength="240" placeholder="For example, closed December 24 to 26. Back on the 27th.">${esc(hours.notice)}</textarea>
  </section>
  <section class="owner-section">
    <h2>Farmers markets</h2>
    <div>${hours.markets.map(marketBlock).join('')}</div>
    <button type="button" class="text-btn" data-add-market>Add a market</button>
  </section>
  ${saveBar('Save hours')}`;
}

function collectHours() {
  const out = { kitchen: { name: hours.kitchen.name, address: hours.kitchen.address, days: {} }, markets: [], notice: hoursForm.elements.notice.value };
  for (const row of hoursForm.querySelectorAll('[data-day]')) {
    const q = n => row.querySelector(`[name="${n}"]`);
    out.kitchen.days[row.dataset.day] = { open: q('open').checked, from: q('from').value, to: q('to').value };
  }
  for (const block of hoursForm.querySelectorAll('[data-market]')) {
    const q = n => block.querySelector(`[name="${n}"]`);
    out.markets.push({
      id: q('id').value || q('name').value,
      name: q('name').value, day: q('day').value, from: q('from').value, to: q('to').value,
      place: q('place').value, address: q('address').value, note: q('note').value, confirmed: q('confirmed').checked
    });
  }
  return out;
}

hoursForm.addEventListener('change', e => {
  const row = e.target.closest('[data-day]');
  if (row && e.target.name === 'open') row.classList.toggle('is-off', !e.target.checked);
});

hoursForm.addEventListener('click', e => {
  if (e.target.closest('[data-add-market]')) {
    hours = { ...collectHours(), updatedAt: hours.updatedAt };
    hours.markets.push({ id: '', name: '', day: 'sat', from: '09:00', to: '13:00', place: '', address: '', note: '', confirmed: false });
    renderHours();
    const blocks = hoursForm.querySelectorAll('[data-market]');
    blocks[blocks.length - 1].querySelector('[name="name"]').focus();
  }
  const rm = e.target.closest('[data-remove]');
  if (rm) {
    const name = rm.closest('[data-market]').querySelector('[name="name"]').value || 'this market';
    if (!confirm(`Remove ${name} from the website?`)) return;
    hours = { ...collectHours(), updatedAt: hours.updatedAt };
    hours.markets.splice(Number(rm.dataset.remove), 1);
    renderHours();
  }
});

hoursForm.addEventListener('submit', async e => {
  e.preventDefault();
  const msg = hoursForm.querySelector('[data-save-msg]');
  const payload = collectHours();
  for (const [d, v] of Object.entries(payload.kitchen.days)) {
    if (v.open && v.from >= v.to) { msg.textContent = `${DAY_NAMES[d]}: the closing time needs to be after the opening time.`; return; }
  }
  if (payload.markets.some(m => !m.name.trim())) { msg.textContent = 'Each market needs a name.'; return; }
  await send('/api/hours', payload, hoursForm, data => { hours = data; renderHours(); });
});

/* ---------- Menu ---------- */
const priceRow = (z = { label: '', price: '' }) => `<div class="ed-price">
  <input type="text" name="label" value="${esc(z.label)}" placeholder="Each" aria-label="Size name">
  <span class="ed-dollar">$</span><input type="number" name="price" value="${esc(z.price)}" min="0" max="1000" step="0.25" inputmode="decimal" aria-label="Price" required>
  <button type="button" class="ed-x" data-del-price aria-label="Remove this price">\u00d7</button>
</div>`;

function itemHTML(it, gi, ii) {
  return `<div class="ed-item${it.hidden ? ' is-hidden' : ''}" data-i="${ii}" data-id="${esc(it.id || '')}" data-one="${esc(it.one || '')}" data-flavor-ids="${esc(JSON.stringify((it.flavors || []).map(f => [f.name, f.id])))}">
    <div class="ed-row">
      <label class="grow">Name<input type="text" name="name" value="${esc(it.name)}" required></label>
      <label>Small note <span class="opt">(optional)</span><input type="text" name="sub" value="${esc(it.sub || '')}" placeholder="Like Moqueca"></label>
    </div>
    <label>Description<input type="text" name="desc" value="${esc(it.desc || '')}"></label>
    <div class="ed-prices"><span class="ed-label">Prices</span>${(it.sizes && it.sizes.length ? it.sizes : [{ label: 'Each', price: '' }]).map(priceRow).join('')}<button type="button" class="text-btn small" data-add-price>Add a size</button></div>
    <label>Fillings or flavors <span class="opt">(one per line, leave empty if there are none)</span><textarea name="flavors" rows="${Math.max(2, (it.flavors || []).length)}">${esc((it.flavors || []).map(f => f.name).join('\n'))}</textarea></label>
    <div class="ed-actions">
      <label class="toggle"><input type="checkbox" name="hidden"${it.hidden ? ' checked' : ''}> Hide for now (sold out)</label>
      <span>
        <button type="button" class="text-btn small" data-move-item="-1" aria-label="Move ${esc(it.name)} up">Move up</button>
        <button type="button" class="text-btn small" data-move-item="1" aria-label="Move ${esc(it.name)} down">Move down</button>
        <button type="button" class="text-btn small danger" data-del-item>Remove</button>
      </span>
    </div>
  </div>`;
}

function renderMenu() {
  menuForm.innerHTML = `<p class="lede small">Change names, prices and descriptions, add new things or hide something that's sold out. Customers can order anything that's showing.</p>
  ${content.menu.map((g, gi) => `<fieldset class="ed-group" data-g="${gi}">
    <legend class="sr-only">${esc(g.group)}</legend>
    <div class="ed-row ed-group-head">
      <label class="grow">Section name<input type="text" name="group" value="${esc(g.group)}" required></label>
      <label class="grow">Note under the name <span class="opt">(optional)</span><input type="text" name="blurb" value="${esc(g.blurb || '')}"></label>
    </div>
    <div class="ed-items">${g.items.map((it, ii) => itemHTML(it, gi, ii)).join('')}</div>
    <div class="ed-group-foot">
      <button type="button" class="btn small ghost" data-add-item>Add an item to ${esc(g.group)}</button>
      <span>
        <button type="button" class="text-btn small" data-move-group="-1">Move section up</button>
        <button type="button" class="text-btn small" data-move-group="1">Move section down</button>
        <button type="button" class="text-btn small danger" data-del-group>Remove section</button>
      </span>
    </div>
  </fieldset>`).join('')}
  <button type="button" class="btn small ghost" data-add-group>Add a new section</button>
  ${saveBar('Save menu')}`;
}

function collectMenu() {
  return [...menuForm.querySelectorAll('[data-g]')].map(gEl => ({
    group: gEl.querySelector('[name="group"]').value,
    blurb: gEl.querySelector('[name="blurb"]').value,
    items: [...gEl.querySelectorAll('[data-i]')].map(iEl => {
      const q = n => iEl.querySelector(`[name="${n}"]`);
      const known = new Map(JSON.parse(iEl.dataset.flavorIds || '[]'));
      const flavors = q('flavors').value.split('\n').map(x => x.trim()).filter(Boolean).map(name => ({ id: known.get(name) || slug(name), name }));
      const sizes = [...iEl.querySelectorAll('.ed-price')].map(p => ({ label: p.querySelector('[name="label"]').value.trim() || 'Each', price: p.querySelector('[name="price"]').value }));
      const item = { id: iEl.dataset.id || slug(q('name').value), name: q('name').value, sub: q('sub').value, desc: q('desc').value, sizes, hidden: q('hidden').checked };
      if (iEl.dataset.one) item.one = iEl.dataset.one;
      if (flavors.length) item.flavors = flavors;
      return item;
    })
  }));
}

menuForm.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t || t.type === 'submit') return;
  const gEl = t.closest('[data-g]');
  const iEl = t.closest('[data-i]');
  const gi = gEl ? Number(gEl.dataset.g) : -1;
  const ii = iEl ? Number(iEl.dataset.i) : -1;
  if (t.matches('[data-add-price]')) { t.insertAdjacentHTML('beforebegin', priceRow({ label: '', price: '' })); t.previousElementSibling.querySelector('input').focus(); return; }
  if (t.matches('[data-del-price]')) {
    const rows = t.closest('.ed-prices').querySelectorAll('.ed-price');
    if (rows.length > 1) t.closest('.ed-price').remove();
    return;
  }
  content.menu = collectMenu();
  let focus = null;
  if (t.matches('[data-add-item]')) { content.menu[gi].items.push({ id: '', name: '', desc: '', sizes: [{ label: 'Each', price: '' }] }); focus = [gi, content.menu[gi].items.length - 1]; }
  else if (t.matches('[data-del-item]')) { if (!confirm(`Remove ${content.menu[gi].items[ii].name || 'this item'} from the menu?`)) return; content.menu[gi].items.splice(ii, 1); }
  else if (t.matches('[data-move-item]')) { const to = ii + Number(t.dataset.moveItem); const list = content.menu[gi].items; if (to < 0 || to >= list.length) return; [list[ii], list[to]] = [list[to], list[ii]]; focus = [gi, to]; }
  else if (t.matches('[data-add-group]')) { content.menu.push({ group: 'New section', blurb: '', items: [{ id: '', name: '', desc: '', sizes: [{ label: 'Each', price: '' }] }] }); focus = [content.menu.length - 1, 0]; }
  else if (t.matches('[data-del-group]')) { if (!confirm(`Remove the whole ${content.menu[gi].group} section?`)) return; content.menu.splice(gi, 1); }
  else if (t.matches('[data-move-group]')) { const to = gi + Number(t.dataset.moveGroup); if (to < 0 || to >= content.menu.length) return; [content.menu[gi], content.menu[to]] = [content.menu[to], content.menu[gi]]; }
  else return;
  renderMenu();
  if (focus) {
    const el = menuForm.querySelector(`[data-g="${focus[0]}"] [data-i="${focus[1]}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.querySelector('[name="name"]').focus({ preventScroll: true }); }
  }
});

menuForm.addEventListener('change', e => {
  if (e.target.name === 'hidden') e.target.closest('[data-i]').classList.toggle('is-hidden', e.target.checked);
});

menuForm.addEventListener('submit', async e => {
  e.preventDefault();
  const msg = menuForm.querySelector('[data-save-msg]');
  const menu = collectMenu();
  for (const g of menu) {
    if (!g.group.trim()) { msg.textContent = 'Every section needs a name.'; return; }
    for (const it of g.items) {
      if (!it.name.trim()) { msg.textContent = `An item in ${g.group} is missing its name.`; return; }
      if (it.sizes.some(z => z.price === '' || Number(z.price) < 0)) { msg.textContent = `${it.name} needs a price.`; return; }
    }
  }
  content.menu = menu;
  await saveContent(menuForm, renderMenu);
});

/* ---------- Words ---------- */
function renderWords() {
  wordsForm.innerHTML = `<p class="lede small">The main words on the home page. Changes show as soon as you save.</p>
  ${COPY_FIELDS.map(f => `<div class="field">
    <label for="w-${f.key}">${esc(f.label)}</label>
    ${f.hint ? `<p class="field-hint">${esc(f.hint)}</p>` : ''}
    ${f.type === 'line'
      ? `<input id="w-${f.key}" name="${f.key}" type="text" value="${esc(content.copy[f.key])}">`
      : `<textarea id="w-${f.key}" name="${f.key}" rows="${f.type === 'long' ? 9 : 3}">${esc(content.copy[f.key])}</textarea>`}
  </div>`).join('')}
  ${saveBar('Save words')}`;
}

function collectWords() {
  const copy = {};
  for (const f of COPY_FIELDS) copy[f.key] = wordsForm.elements[f.key].value;
  return copy;
}

wordsForm.addEventListener('submit', async e => {
  e.preventDefault();
  content.copy = collectWords();
  await saveContent(wordsForm, renderWords);
});

/* ---------- Photos ---------- */
const photoSlots = () => [
  ...PHOTO_SLOTS.map(s => ({ ref: s.key, label: s.label, p: content.photos[s.key] })),
  ...content.photos.goods.map((p, i) => ({ ref: `goods.${i}`, label: `Food photo ${i + 1}`, p }))
];

function renderPhotos() {
  photosForm.innerHTML = `<p class="lede small">Tap "Choose a new photo" to swap a picture. Big phone photos are fine, they get shrunk before upload. Remember to save.</p>
  <div class="ed-photos">${photoSlots().map(({ ref, label, p }) => `<div class="ed-photo" data-ref="${ref}" data-src="${esc(p.src)}">
    <div class="ed-photo-img"><img src="${esc(p.src)}" alt=""></div>
    <div class="ed-photo-body">
      <strong>${esc(label)}</strong>
      <label class="file-btn">Choose a new photo<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" data-file></label>
      <p class="ed-photo-msg" role="status"></p>
      <label>Caption <span class="opt">(optional)</span><input type="text" name="caption" value="${esc(p.caption || '')}"></label>
      <label>Describe the photo <span class="opt">(for people who can't see it)</span><input type="text" name="alt" value="${esc(p.alt || '')}"></label>
    </div>
  </div>`).join('')}</div>
  ${saveBar('Save photos')}`;
}

function collectPhotos() {
  const photos = { goods: [] };
  for (const el of photosForm.querySelectorAll('[data-ref]')) {
    const p = { src: el.dataset.src, caption: el.querySelector('[name="caption"]').value, alt: el.querySelector('[name="alt"]').value };
    const [key, i] = el.dataset.ref.split('.');
    if (key === 'goods') photos.goods[Number(i)] = p; else photos[key] = p;
  }
  return photos;
}

// Shrink to at most 1600px and re-encode as JPEG so uploads stay small.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
  return dataUrl.split(',')[1];
}

photosForm.addEventListener('change', async e => {
  if (!e.target.matches('[data-file]') || !e.target.files[0]) return;
  const card = e.target.closest('[data-ref]');
  const msg = card.querySelector('.ed-photo-msg');
  msg.textContent = 'Uploading\u2026';
  try {
    const data = await shrink(e.target.files[0]);
    const r = await api('/api/upload', { type: 'image/jpeg', data });
    const res = await r.json().catch(() => ({}));
    if (r.status === 401) { sessionStorage.removeItem(KEY); location.reload(); return; }
    if (!r.ok) { msg.textContent = res.error || 'Could not upload that photo.'; return; }
    card.dataset.src = res.src;
    card.querySelector('img').src = res.src;
    msg.textContent = 'Uploaded. Press "Save photos" to put it on the website.';
  } catch {
    msg.textContent = "That file didn't work. Try a JPG or PNG.";
  }
  e.target.value = '';
});

photosForm.addEventListener('submit', async e => {
  e.preventDefault();
  content.photos = collectPhotos();
  await saveContent(photosForm, renderPhotos);
});

/* ---------- Saving ---------- */
async function send(url, payload, formEl, after) {
  const msg = formEl.querySelector('[data-save-msg]');
  const btn = formEl.querySelector('[data-save]');
  btn.disabled = true;
  msg.textContent = 'Saving\u2026';
  try {
    const r = await api(url, payload);
    const res = await r.json().catch(() => ({}));
    if (r.status === 401) { sessionStorage.removeItem(KEY); location.reload(); return; }
    if (!r.ok) { msg.textContent = res.error || 'Could not save. Try again.'; return; }
    after(res);
    formEl.querySelector('[data-save-msg]').innerHTML = `Saved at ${now()}. It's on the website now. <a href="/" target="_blank" rel="noopener">Open the website</a>`;
  } catch {
    msg.textContent = 'Could not reach the website. Check your connection and try again.';
  } finally {
    const b = formEl.querySelector('[data-save]');
    if (b) b.disabled = false;
  }
}

function saveContent(formEl, rerender) {
  return send('/api/content', content, formEl, data => { content = data; rerender(); });
}

/* ---------- Sign in ---------- */
async function openDashboard() {
  const [h, c] = await Promise.all([
    loadHours(),
    fetch('/api/content', { cache: 'no-store' }).then(r => r.json())
  ]);
  hours = h;
  content = c;
  if (!content.photos || !content.photos.goods) content.photos = DEFAULT_PHOTOS;
  renderHours();
  renderMenu();
  renderWords();
  renderPhotos();
  loginForm.hidden = true;
  dash.hidden = false;
}

loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const err = loginForm.querySelector('[data-login-err]');
  const btn = loginForm.querySelector('button');
  err.textContent = '';
  btn.disabled = true;
  try {
    const pw = loginForm.querySelector('#pw').value;
    const r = await fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (!r.ok) { err.textContent = 'That password did not work.'; return; }
    password = pw;
    sessionStorage.setItem(KEY, pw);
    await openDashboard();
  } catch {
    err.textContent = 'Could not reach the website. Try again.';
  } finally {
    btn.disabled = false;
  }
});

if (password) {
  fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
    .then(r => (r.ok ? openDashboard() : (sessionStorage.removeItem(KEY), (password = ''))));
}
