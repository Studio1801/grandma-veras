// Ordering straight from the menu sheets: add dishes, then check out in a side panel.
import { payModeOf, MENU, priceLine, money, pickupSpots, upcomingDates, spotWindow, prettyDate, pickupSlots, fmtTime, SERVE, pickupRange, rangeLabel, todayYMD } from './core.js';
import { loadHours, TEST_MODE } from './site.js';

const STORE = 'gv-cart';
const PENDING = 'gv-pending-order';
let payMode = payModeOf(''); // online | pickup | both, from the dashboard (content.payment)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let menu = MENU;
let ITEMS = {};
const indexItems = () => { ITEMS = Object.fromEntries(menu.flatMap(g => g.items).map(i => [i.id, i])); };
indexItems();
let cart = [];
let hours = null;
let opener = null;

const lineOf = l => priceLine(l.key, l.size, l.qty, menu, l.serve || '');
try { cart = JSON.parse(sessionStorage.getItem(STORE) || '[]').filter(lineOf); } catch { cart = []; }
const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(cart)); } catch {} };
const priced = () => cart.map(lineOf).filter(Boolean);
// Days of notice the whole order needs: the longest of its items.
const notice = () => { const p = priced(); return p.length ? p.reduce((n, l) => Math.max(n, l.prepDays ?? 1), 0) : 1; };
// The menu items in the cart, for their own pickup hours.
const cartItems = () => [...new Set(priced().map(l => l.itemId))].map(id => ITEMS[id]).filter(Boolean);
const windowKey = () => JSON.stringify(cartItems().map(i => [i.window, i.windows]));

function addToCart(key, size, qty = 1, serve = '') {
  const line = cart.find(l => l.key === key && l.size === size && (l.serve || '') === serve);
  if (line) line.qty = Math.min(50, line.qty + qty);
  else cart.push(serve ? { key, size, qty, serve } : { key, size, qty });
  save();
  refresh();
  const added = lineOf(cart.find(l => l.key === key && l.size === size && (l.serve || '') === serve));
  const n = priced().reduce((a, l) => a + l.qty, 0);
  say(`${added ? added.name : 'Item'} added. ${n} ${n === 1 ? 'item' : 'items'} in your order.`);
}

function setQty(index, qty) {
  if (qty <= 0) cart.splice(index, 1);
  else cart[index].qty = Math.min(50, qty);
  save();
  refresh();
}

/* Order bar and drawer, built once */
document.body.insertAdjacentHTML('beforeend', `
<button type="button" class="order-bar" data-open-cart hidden>
  <span class="order-bar-count" data-bar-count></span>
  <span data-bar-text>Your order</span>
  <span class="order-bar-go">Review <span aria-hidden="true">\u2192</span></span>
</button>
<div class="drawer-shade" data-close-cart hidden></div>
<p class="sr" data-cart-say role="status"></p>
<div class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" hidden>
  <div class="drawer-inner" data-drawer-body>
    <header class="drawer-head">
      <h2 id="drawer-title" tabindex="-1">Your order</h2>
      <button type="button" class="drawer-close" data-close-cart aria-label="Close">\u00d7</button>
    </header>
    <form class="drawer-form" data-cart-form novalidate>
      <ul class="cart-lines" data-cart-lines></ul>
      <p class="cart-total" data-cart-total></p>
      <p class="cart-pay">${payModeOf('') === 'online' ? 'Prices from the current menu. You pay online when you order.' : 'Prices from the current menu.'}</p>

      <fieldset aria-describedby="err-spot">
        <legend>Where will you pick up?</legend>
        <div class="choices" data-spots><p class="hint">Loading pickup spots\u2026</p></div>
        <p class="err" id="err-spot" data-err="spot"></p>
      </fieldset>
      <fieldset aria-describedby="err-date">
        <legend>Which day?</legend>
        <p class="hint" data-dates-hint>Pick a spot and we'll show the days it's open.</p>
        <div class="dates" data-dates></div>
        <p class="err" id="err-date" data-err="date"></p>
      </fieldset>
      <fieldset data-time-set aria-describedby="err-time" hidden>
        <legend>What time?</legend>
        <p class="hint">Pick when you'll come by. We'll have it ready.</p>
        <div class="times" data-times></div>
        <p class="err" id="err-time" data-err="time"></p>
      </fieldset>
      <fieldset>
        <legend>Your details</legend>
        <div class="field"><label for="c-name">Name for the order</label><input id="c-name" name="name" aria-describedby="err-name" autocomplete="name" required><p class="err" id="err-name" data-err="name"></p></div>
        <div class="field"><label for="c-phone">Phone</label><input id="c-phone" name="phone" aria-describedby="err-phone" type="tel" autocomplete="tel" inputmode="tel" required><p class="err" id="err-phone" data-err="phone"></p></div>
        <div class="field"><label for="c-email">Email <span class="opt">(optional)</span></label><input id="c-email" name="email" aria-describedby="err-email" type="email" autocomplete="email" inputmode="email"><p class="err" id="err-email" data-err="email"></p></div>
        <div class="field"><label for="c-notes">Anything we should know? <span class="opt">(optional, like juice add-ins)</span></label><textarea id="c-notes" name="notes" maxlength="400"></textarea></div>
        <div class="hp" aria-hidden="true"><label for="c-website">Leave this empty</label><input id="c-website" name="website" tabindex="-1" autocomplete="off"></div>
      </fieldset>
      <fieldset data-pay-set hidden>
        <legend>How would you like to pay?</legend>
        <div class="choices pay-choices">
          <label class="choice"><input type="radio" name="pay" value="online" checked><span><strong>Pay now online</strong><small>Card, Apple Pay or Google Pay on Square's secure page</small></span></label>
          <label class="choice"><input type="radio" name="pay" value="pickup"><span><strong>Pay when you pick up</strong><small>Nothing is charged now</small></span></label>
        </div>
      </fieldset>
      <p class="hint pay-hint" data-pay-hint hidden></p>
      <button class="btn wide" type="submit" data-submit>Place order</button>
      <p class="err" id="err-form" data-err="form" role="alert"></p>
    </form>
  </div>
</div>`);

const bar = document.querySelector('.order-bar');
const shade = document.querySelector('.drawer-shade');
const drawer = document.querySelector('.drawer');
const form = drawer.querySelector('[data-cart-form]');
const $ = s => drawer.querySelector(s);
const setErr = (k, m) => { const el = drawer.querySelector(`[data-err="${k}"]`); if (el) el.textContent = m || '';
  const f = form.elements[k];
  if (f && f.id) { if (m) f.setAttribute('aria-invalid', 'true'); else f.removeAttribute('aria-invalid'); }
};
// The first thing to fix gets the focus, so a screen reader reads it with its message.
function focusFirstErr() {
  const p = [...drawer.querySelectorAll('.err')].find(x => x.textContent);
  if (!p) return;
  const field = p.dataset.err === 'form' ? null : p.parentElement.querySelector('input:not([disabled])');
  if (field) field.focus({ preventScroll: true });
  p.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
const say = text => { document.querySelector('[data-cart-say]').textContent = text; };
// While the order panel is open, the page behind it can't be reached.
const behind = on => [...document.body.children].forEach(x => { if (x !== drawer && x !== shade && !x.matches('script, [data-cart-say]')) x.inert = on; });

// Which way this order will be paid, given the bakery's setting and the customer's choice.
const payChoice = () => (payMode === 'both' ? (form.elements.pay && form.elements.pay.value) || 'online' : payMode);
function renderPay() {
  $('[data-pay-set]').hidden = payMode !== 'both';
  const hint = $('[data-pay-hint]');
  hint.hidden = payMode !== 'online';
  hint.textContent = payMode === 'online' ? "You'll pay on Square's secure page next: card, Apple Pay or Google Pay." : '';
  $('[data-submit]').textContent = payChoice() === 'online' ? 'Continue to payment' : 'Place order';
}

function refresh() {
  const lines = priced();
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const total = lines.reduce((n, l) => n + l.total, 0);

  bar.hidden = !count;
  bar.querySelector('[data-bar-count]').textContent = count;
  bar.querySelector('[data-bar-text]').textContent = `${count === 1 ? 'item' : 'items'} \u00b7 ${money(total)}`;

  document.querySelectorAll('[data-count]').forEach(el => {
    const id = el.dataset.count;
    const n = cart.filter(l => l.key === id || l.key.startsWith(id + '.')).reduce((s, l) => s + l.qty, 0);
    el.hidden = !n;
    el.textContent = n ? `${n} in your order` : '';
  });

  const list = $('[data-cart-lines]');
  if (list) {
    list.innerHTML = cart.length ? cart.map((l, i) => {
      const p = lineOf(l);
      if (!p) return '';
      return `<li>
        <span class="cl-name">${esc(p.name)}${p.size ? ` <small>${esc(p.size)}</small>` : ''}${p.serve ? ` <small>${esc(SERVE[p.serve].toLowerCase())}</small>` : ''}</span>
        <span class="stepper small"><button type="button" data-line="${i}" data-d="-1" aria-label="One less ${esc(p.name)}">\u2212</button><output>${p.qty}</output><button type="button" data-line="${i}" data-d="1" aria-label="One more ${esc(p.name)}">+</button></span>
        <span class="cl-total">${money(p.total)}</span>
      </li>`;
    }).join('') : '<li class="empty">Nothing yet. Tap + on the menu to add something.</li>';
    $('[data-cart-total]').innerHTML = count ? `<span>Estimated total</span><span>${money(total)}</span>` : '';
  }
  if (hours && (lastNotice !== notice() || lastWin !== windowKey())) { lastNotice = notice(); lastWin = windowKey(); renderDates(); }
  if (typeof checkLeft === 'function' && form.elements.date && form.elements.date.value) checkLeft();
}
let lastNotice = 1;
let lastWin = '[]';

function renderSpots() {
  const box = $('[data-spots]');
  if (!box || !hours) return;
  const keep = form.elements.spot && form.elements.spot.value;
  box.innerHTML = pickupSpots(hours).map(s => `<label class="choice">
    <input type="radio" name="spot" value="${esc(s.id)}"${s.id === keep ? ' checked' : ''}>
    <span><strong>${esc(s.label)}</strong><small>${esc(s.id === 'kitchen' ? 'Weekdays at ' + s.detail : s.detail + (s.market.place ? ', ' + s.market.place : ''))}</small></span>
  </label>`).join('');
  renderDates();
}

function renderDates() {
  const spotId = form.elements.spot && form.elements.spot.value;
  const box = $('[data-dates]');
  if (!spotId) { box.innerHTML = ''; renderTimes(); return; }
  const keep = form.elements.date && form.elements.date.value;
  const n = notice();
  const its = cartItems();
  const dates = upcomingDates(hours, spotId, spotId === 'kitchen' ? 10 : 6, 42, new Date(), n, its);
  $('[data-dates-hint]').textContent = !dates.length ? 'No pickup days coming up there. Please call us.'
    : n > 1 ? `Something in your order needs ${n} days' notice, so these are the earliest days.` : 'The next days you can pick up there.';
  box.innerHTML = dates.map(d => `<label class="choice">
    <input type="radio" name="date" value="${d}"${d === keep ? ' checked' : ''}>
    <span><strong>${d === todayYMD() ? 'Today' : esc(prettyDate(d, { weekday: 'short', month: 'short', day: 'numeric' }))}</strong><small>${esc(rangeLabel(pickupRange(hours, spotId, d, its)) || spotWindow(hours, spotId, d))}</small></span>
  </label>`).join('');
  renderTimes();
}

// Time slots for the chosen day, with full ones greyed out.
let timesReq = 0;
let leftToday = {};
let sizesToday = {};
// Items with a daily limit: warn if the cart wants more than is left on the chosen day.
function checkLeft() {
  const want = {};
  for (const l of priced()) { const w = want[l.itemId] || (want[l.itemId] = { name: l.itemName, qty: 0 }); w.qty += l.qty; }
  for (const [id, w] of Object.entries(want)) {
    if (leftToday[id] === undefined || w.qty <= leftToday[id]) continue;
    return setErr('date', leftToday[id] ? `Only ${leftToday[id]} ${w.name} left that day. Lower the amount or choose another day.` : `${w.name} is all taken that day. Please choose another day.`);
  }
  // Same-day pickup: what is in stock right now, per size.
  const perSize = {};
  for (const l of priced()) if (l.sizeId) perSize[`${l.itemId}.${l.sizeId}`] = (perSize[`${l.itemId}.${l.sizeId}`] || 0) + l.qty;
  for (const [k, qty] of Object.entries(perSize)) {
    const s = sizesToday[k];
    if (!s || qty <= s.n) continue;
    return setErr('date', s.n ? `Only ${s.n} ${s.name} left today. Lower the amount or choose another day.` : `${s.name} is sold out today. Please choose another day.`);
  }
  setErr('date');
}
async function loadLeft() {
  const spotId = form.elements.spot && form.elements.spot.value;
  const date = form.elements.date && form.elements.date.value;
  leftToday = {};
  sizesToday = {};
  if (!spotId || !date) return null;
  try {
    const r = await fetch(`/api/order?date=${encodeURIComponent(date)}&spot=${encodeURIComponent(spotId)}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const data = await r.json();
    leftToday = data.left || {};
    sizesToday = data.sizes || {};
    checkLeft();
    return data;
  } catch { return null; }
}

async function renderTimes() {
  const set = $('[data-time-set]');
  const box = $('[data-times]');
  const spotId = form.elements.spot && form.elements.spot.value;
  const date = form.elements.date && form.elements.date.value;
  const slots = spotId && date ? pickupSlots(hours, spotId, date, cartItems()) : [];
  set.hidden = !slots.length;
  if (!slots.length) { box.innerHTML = ''; loadLeft(); return; }
  const keep = form.elements.time && form.elements.time.value;
  const draw = (full = []) => {
    box.innerHTML = slots.map(t => `<label class="time${full.includes(t) ? ' full' : ''}">
      <input type="radio" name="time" value="${t}"${t === keep && !full.includes(t) ? ' checked' : ''}${full.includes(t) ? ' disabled' : ''}>
      <span>${esc(fmtTime(t))}${full.includes(t) ? '<small>Full</small>' : ''}</span>
    </label>`).join('');
  };
  draw();
  const mine = ++timesReq;
  const data = await loadLeft();
  if (data && mine === timesReq && data.full && data.full.length) draw(data.full);
}

function openCart(from) {
  opener = from || document.activeElement;
  shade.hidden = false;
  drawer.hidden = false;
  document.documentElement.classList.add('cart-open');
  behind(true);
  requestAnimationFrame(() => { drawer.classList.add('is-open'); shade.classList.add('is-open'); });
  refresh();
  setTimeout(() => { const h = drawer.querySelector('h2'); if (h) h.focus(); }, 30);
}

function closeCart() {
  drawer.classList.remove('is-open');
  shade.classList.remove('is-open');
  document.documentElement.classList.remove('cart-open');
  behind(false);
  setTimeout(() => { drawer.hidden = true; shade.hidden = true; }, 220);
  if (opener && opener.focus) opener.focus();
}

/* Dish buttons and the small chooser on the paper */
document.addEventListener('click', e => {
  const plus = e.target.closest('[data-add]');
  if (plus) {
    const id = plus.dataset.add;
    const item = ITEMS[id];
    const picker = document.getElementById('pk-' + id);
    if (picker) {
      const show = picker.hidden;
      document.querySelectorAll('.picker').forEach(p => { p.hidden = true; });
      document.querySelectorAll('[data-add][aria-expanded]').forEach(b => b.setAttribute('aria-expanded', 'false'));
      picker.hidden = !show;
      plus.setAttribute('aria-expanded', String(show));
      if (show) { const first = picker.querySelector('input'); if (first) first.focus({ preventScroll: true }); }
    } else {
      addToCart(id, item.sizes[0].id);
      plus.classList.add('bump');
      setTimeout(() => plus.classList.remove('bump'), 400);
    }
    return;
  }

  const step = e.target.closest('[data-pstep]');
  if (step) {
    const input = step.parentElement.querySelector('input');
    input.value = Math.max(1, Math.min(50, (Number.parseInt(input.value, 10) || 1) + Number(step.dataset.pstep)));
    return;
  }

  const addBtn = e.target.closest('[data-picker-add]');
  if (addBtn) {
    const id = addBtn.dataset.pickerAdd;
    const item = ITEMS[id];
    const picker = document.getElementById('pk-' + id);
    const err = picker.querySelector('.picker-err');
    const flavor = picker.querySelector(`input[name="f-${id}"]:checked`);
    const size = picker.querySelector(`input[name="s-${id}"]:checked`);
    const serve = picker.querySelector(`input[name="v-${id}"]:checked`);
    const needServe = Boolean(picker.querySelector(`input[name="v-${id}"]`));
    if (item.flavors && !flavor) { err.textContent = id === 'empanadas' ? 'Pick a filling first.' : 'Pick a flavor first.'; return; }
    if (needServe && !serve) { err.textContent = 'Pick hot or frozen first.'; return; }
    err.textContent = '';
    const qty = Number.parseInt(picker.querySelector('.qty').value, 10) || 1;
    addToCart(item.flavors ? `${id}.${flavor.value}` : id, size ? size.value : item.sizes[0].id, qty, serve ? serve.value : '');
    picker.querySelector('.qty').value = 1;
    if (flavor) flavor.checked = false;
    if (serve) serve.checked = false;
    picker.hidden = true;
    const plusBtn = document.querySelector(`[data-add="${id}"]`);
    if (plusBtn) { plusBtn.setAttribute('aria-expanded', 'false'); plusBtn.focus({ preventScroll: true }); }
    return;
  }

  if (e.target.closest('[data-open-cart]')) { openCart(e.target.closest('[data-open-cart]')); return; }
  if (e.target.closest('[data-close-cart]')) { closeCart(); return; }

  const line = e.target.closest('[data-line]');
  if (line) {
    const i = Number(line.dataset.line);
    const d = line.dataset.d, was = lineOf(cart[i]), kept = cart[i].qty + Number(d) > 0;
    setQty(i, cart[i].qty + Number(d));
    const next = kept ? $(`[data-line="${i}"][data-d="${d}"]`) : $('[data-line]') || $('h2'); // the list was drawn again: keep the focus in place
    if (next) next.focus({ preventScroll: true });
    say(kept ? `${cart[i].qty} ${was ? was.name : ''}` : `${was ? was.name : 'Item'} removed.`);
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !drawer.hidden) closeCart();
});

form.addEventListener('input', e => {
  if (e.target.name === 'spot') { renderDates(); setErr('spot'); }
  if (e.target.name === 'date') { setErr('date'); renderTimes(); }
  if (e.target.name === 'time') setErr('time');
  if (e.target.name === 'name') setErr('name');
  if (e.target.name === 'phone') setErr('phone');
  if (e.target.name === 'email') setErr('email');
  if (e.target.name === 'pay') renderPay();
});

form.addEventListener('submit', async e => {
  if (window.__gvPreview) {
    e.preventDefault();
    const box = form.querySelector('.err[data-err="form"]');
    if (box) box.textContent = 'This is a preview, so ordering is switched off here.';
    return;
  }
  e.preventDefault();
  ['spot', 'date', 'time', 'name', 'phone', 'email', 'form'].forEach(k => setErr(k));
  const payload = {
    items: cart.map(l => ({ key: l.key, size: l.size, qty: l.qty, serve: l.serve || '' })),
    spot: form.elements.spot ? form.elements.spot.value : '',
    date: form.elements.date ? form.elements.date.value : '',
    time: form.elements.time ? form.elements.time.value : '',
    name: form.elements.name.value,
    phone: form.elements.phone.value,
    email: form.elements.email.value.trim(),
    notes: form.elements.notes.value,
    website: form.elements.website.value,
    pay: payChoice()
  };
  const local = {};
  if (!payload.items.length) local.form = 'Add something from the menu first.';
  if (!payload.spot) local.spot = 'Choose where to pick up.';
  else if (!payload.date) local.date = 'Choose a pickup day.';
  else if (!$('[data-time-set]').hidden && !payload.time) local.time = 'Choose a pickup time.';
  if (payload.name.trim().length < 2) local.name = 'Add the name for the order.';
  const digits = payload.phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) local.phone = 'Add a phone number we can call or text.';
  if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) local.email = 'Check the email address.';
  if (Object.keys(local).length) {
    Object.entries(local).forEach(([k, v]) => setErr(k, v));
    focusFirstErr();
    return;
  }
  const btn = $('[data-submit]');
  btn.disabled = true;
  btn.textContent = 'Sending\u2026';
  try {
    const headers = { 'Content-Type': 'application/json' };
    const r = await fetch('/api/order', { method: 'POST', headers, body: JSON.stringify(payload) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (data.fields) Object.entries(data.fields).forEach(([k, v]) => setErr(k, v));
      setErr('form', (data.fields && data.fields.items) || data.error || 'Something went wrong. Please call 240-994-6434.');
      if (data.fields) focusFirstErr();
      return;
    }
    if (data.payUrl) {
      // Off to Square's page. The cart is cleared on the thank-you page once the payment is in.
      try { sessionStorage.setItem(PENDING, data.id); } catch {}
      btn.textContent = 'Opening payment\u2026';
      location.href = data.payUrl;
      await new Promise(() => {}); // keep the button locked while the page changes
    }
    showConfirmation(data);
  } catch {
    setErr('form', 'We could not reach the bakery. Check your connection, or call 240-994-6434.');
  } finally {
    btn.disabled = false;
    renderPay();
  }
});

function showConfirmation(o) {
  cart = [];
  save();
  refresh();
  form.reset();
  renderDates();
  const body = $('[data-drawer-body]');
  const saved = body.innerHTML;
  const first = esc(o.customer.name.split(' ')[0]);
  const row = (label, value, cls = '') => `<li class="${cls}"><span>${label}</span><span class="leader" aria-hidden="true"></span><span>${value}</span></li>`;
  body.innerHTML = `<div class="ticket-wrap">
    <button type="button" class="drawer-close ticket-close" data-close-cart aria-label="Close">\u00d7</button>
    <h2 id="drawer-title" class="ticket-hello" tabindex="-1">Thank you, ${first}.</h2>
    <p class="ticket-sub">Your order is in. We'll have it ready for you.</p>
    <article class="ticket" aria-label="Your pickup ticket">
      <p class="ticket-kicker">Pickup ticket</p>
      <p class="ticket-no">${esc(o.id)}</p>
      <svg class="orn" viewBox="0 0 120 12" aria-hidden="true"><path d="M0 6h50M70 6h50" stroke="currentColor" stroke-width=".8"/><path d="M60 1l8 5-8 5-8-5z" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="60" cy="6" r="2.2" fill="currentColor"/></svg>
      <ul class="ticket-rows">
        ${row('When', `${esc(prettyDate(o.pickup.date, { weekday: 'long', month: 'short', day: 'numeric' }))}, ${esc(o.pickup.timeLabel || o.pickup.window)}`)}
        ${row('Where', esc(o.pickup.place))}
      </ul>
      <p class="ticket-addr">${esc(o.pickup.address)}</p>
      <ul class="ticket-rows ticket-items">
        ${o.items.map(i => row(`${i.qty} \u00d7 ${esc(i.name)}${i.size ? ` <i>${esc(i.size.toLowerCase())}</i>` : ''}${i.serve ? ` <i>${esc(SERVE[i.serve].toLowerCase())}</i>` : ''}`, money(i.total))).join('')}
        ${row('To pay at pickup', money(o.total), 'ticket-total')}
      </ul>
      <p class="ticket-note">Show this ticket or just give your name, ${first}. Nothing has been charged.</p>
    </article>
    <p class="ticket-help">Need to change something? Call us at <a href="tel:+12409946434">240-994-6434</a>.</p>
    <p class="ticket-links"><button type="button" class="text-btn" data-done>Back to the menu</button></p>
  </div>`;
  body.querySelector('h2').focus();
  body.querySelector('[data-done]').addEventListener('click', () => {
    closeCart();
    setTimeout(() => { body.innerHTML = saved; location.reload(); }, 240);
  });
}

// The owner may have changed the menu: use the saved one and drop anything no longer sold.
document.addEventListener('gv:content', e => {
  payMode = payModeOf(e.detail.payment);
  renderPay();
  menu = e.detail.menu || MENU;
  indexItems();
  cart = cart.filter(lineOf);
  save();
  refresh();
});

refresh();
loadHours().then(data => { hours = data; renderSpots(); });
window.__refreshCart = () => loadHours().then(data => { hours = data; renderSpots(); refresh(); });
