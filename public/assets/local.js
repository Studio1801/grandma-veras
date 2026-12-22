// Demo mode: the website and the owner dashboard keep everything in this browser (localStorage), with no server storage
// and no sign in. Open the website and the dashboard in the same browser and they stay in sync.
// Turn off by setting DEMO to false once the site has a real database again.
import {
  DEFAULT_HOURS, DEFAULT_CONTENT, upgradeContent, cleanContent, isValidHours, slotSettings, priceLine, pickupSpots,
  upcomingDates, pickupSlots, stockFor, itemIdOf, fmtTime, prettyDate, rangeLabel, pickupRange, spotWindow
} from './core.js';

// Demo mode is off: the site and dashboard save to the Google Sheet through the server.
export const DEMO = false;
// The sign in page shows this password and fills it in (it is also set on the server as OWNER_PASSWORD_2).
export const DEMO_PASSWORD = 'Admin';
export const SHOW_PASSWORD = false;

const K = { content: 'gvd-content', draftContent: 'gvd-draft-content', hours: 'gvd-hours', draftHours: 'gvd-draft-hours', orders: 'gvd-orders' };
const read = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const write = (k, v) => {
  try {
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
  } catch { throw new Error('This browser is out of room. Try a smaller photo.'); }
};
const clone = o => JSON.parse(JSON.stringify(o));

export const getContent = () => upgradeContent(read(K.content) || DEFAULT_CONTENT);
export const getDraftContent = () => { const c = read(K.draftContent); return c ? upgradeContent(c) : null; };
export const getHours = () => read(K.hours) || DEFAULT_HOURS;
export const getDraftHours = () => read(K.draftHours);
export const getOrders = () => read(K.orders) || [];

function status() {
  const c = read(K.draftContent); const h = read(K.draftHours);
  const times = [c && c.updatedAt, h && h.updatedAt].filter(Boolean).sort();
  return { content: Boolean(c), hours: Boolean(h), any: Boolean(c || h), updatedAt: times[times.length - 1] || null };
}

function patchBoth(id, fn) {
  const live = getContent(); const draft = getDraftContent();
  let hit = false;
  for (const c of [live, draft]) {
    if (!c) continue;
    for (const g of c.menu) for (const it of g.items) if (it.id === id) { fn(it); hit = true; }
  }
  live.updatedAt = new Date().toISOString();
  write(K.content, cleanContent(live));
  if (draft) write(K.draftContent, cleanContent(draft));
  return hit;
}

const fail = (msg, fields) => { const e = new Error(msg); e.fields = fields; throw e; };
const slot = () => new Promise(r => setTimeout(r, 120));

// Answers the same requests the server would.
export async function localApi(url, body) {
  await slot();
  const u = new URL(url, location.origin);
  const p = u.pathname;
  const draft = u.searchParams.has('draft');

  if (p === '/api/owner-login') { if ((body && body.password) !== DEMO_PASSWORD) fail('That password did not work.'); return { ok: true }; }

  if (p === '/api/content') {
    if (body === undefined) return draft ? { content: getDraftContent() || getContent(), status: status() } : getContent();
    if (body.op === 'soldout') { if (!patchBoth(body.id, it => { if (body.hidden) it.hidden = true; else delete it.hidden; })) fail('That item is not on the menu.'); return { ok: true, status: status() }; }
    if (body.op === 'stock') {
      const n = body.value === null || body.value === '' || body.value === undefined ? null : Number.parseInt(body.value, 10);
      patchBoth(body.id, it => {
        if (body.date) { it.stock = { ...(it.stock || {}) }; if (n === null) delete it.stock[body.date]; else it.stock[body.date] = n; if (!Object.keys(it.stock).length) delete it.stock; }
        else if (n) it.maxPerDay = n; else delete it.maxPerDay;
      });
      return { ok: true, status: status() };
    }
    if (body.op === 'times') {
      const win = body.from || body.to ? { from: body.from, to: body.to } : null;
      if (win && !(win.from < win.to)) fail('The end time needs to be after the start time.');
      patchBoth(body.id, it => {
        if (body.date) { it.windows = { ...(it.windows || {}) }; if (win) it.windows[body.date] = win; else delete it.windows[body.date]; if (!Object.keys(it.windows).length) delete it.windows; }
        else if (win) it.window = win; else delete it.window;
      });
      return { ok: true, status: status() };
    }
    const data = cleanContent(body.content || body);
    if (!data.menu.some(g => g.items.length)) fail('The menu needs at least one item.');
    write(K.draftContent, data);
    return { content: data, status: status() };
  }

  if (p === '/api/hours') {
    if (body === undefined) return draft ? { hours: getDraftHours() || getHours(), status: status() } : getHours();
    if (!isValidHours(body)) fail('Check the hours: each day needs an opening and closing time.');
    const data = { ...clone(body), slots: slotSettings(body), updatedAt: new Date().toISOString() };
    write(K.draftHours, data);
    return { hours: data, status: status() };
  }

  if (p === '/api/publish') {
    if (body === undefined) return status();
    if (body.action === 'publish') {
      const c = getDraftContent(); const h = getDraftHours(); const now = new Date().toISOString();
      if (c) write(K.content, { ...c, updatedAt: now, publishedAt: now });
      if (h) write(K.hours, { ...h, updatedAt: now, publishedAt: now });
      write(K.draftContent, null); write(K.draftHours, null);
      return { content: Boolean(c), hours: Boolean(h), publishedAt: now, status: status() };
    }
    write(K.draftContent, null); write(K.draftHours, null);
    return { status: status() };
  }

  if (p === '/api/orders') {
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    if (body === undefined) return { orders: getOrders().filter(o => o.pickup.date >= cutoff).sort((a, b) => (a.pickup.date + a.createdAt).localeCompare(b.pickup.date + b.createdAt)) };
    let list = getOrders();
    if (body.action === 'delete') list = list.filter(o => o.id !== body.id);
    else list = list.map(o => (o.id === body.id ? { ...o, status: body.status } : o));
    write(K.orders, list);
    return body.action === 'delete' ? { id: body.id, deleted: true } : { id: body.id, status: body.status };
  }

  if (p === '/api/upload') {
    if (!/^image\/(jpeg|png|webp)$/.test(body.type || '')) fail('Please choose a JPG, PNG or WebP photo.');
    return { src: `data:${body.type};base64,${body.data}` };
  }

  if (p === '/api/review') {
    const all = read('gvd-ratings') || {};
    if (body === undefined) {
      let link = '';
      try { link = (JSON.parse(localStorage.getItem('gv-reviews') || '{}').link) || ''; } catch {}
      const id = u.searchParams.get('o') || '';
      return { link, rated: all[id] || null };
    }
    const stars = Number.parseInt(body.stars, 10);
    if (!(stars >= 1 && stars <= 5)) fail('Tap a star first.');
    if (!/^GV-[A-Z0-9]{5}$/.test(String(body.o || ''))) fail('This link is not complete. Please ask the bakery for a new one.');
    all[body.o] = { stars, note: String(body.note || '').trim().slice(0, 600), at: new Date().toISOString() };
    write('gvd-ratings', all);
    return { ok: true };
  }

  if (p === '/api/order') {
    if (body === undefined) return orderSlots(u.searchParams.get('date'), u.searchParams.get('spot'));
    return placeOrder(body);
  }

  fail('Not available in the demo.');
}

function used(date) {
  const out = {};
  for (const o of getOrders()) if (o.pickup.date === date && o.status !== 'cancelled') for (const i of o.items) out[itemIdOf(i.key)] = (out[itemIdOf(i.key)] || 0) + i.qty;
  return out;
}

function orderSlots(date, spot) {
  const hours = getHours();
  const { max } = slotSettings(hours);
  const slots = pickupSlots(hours, spot, date);
  const u = used(date);
  const left = {};
  for (const g of getContent().menu) for (const it of g.items) { const cap = stockFor(it, date); if (cap !== null) left[it.id] = Math.max(0, cap - (u[it.id] || 0)); }
  const counts = {};
  for (const o of getOrders()) if (o.pickup.date === date && o.pickup.spot === spot && o.status !== 'cancelled' && o.pickup.time) counts[o.pickup.time] = (counts[o.pickup.time] || 0) + 1;
  return { slots, full: max ? slots.filter(t => (counts[t] || 0) >= max) : [], left };
}

function placeOrder(body) {
  const menu = getContent().menu;
  const hours = getHours();
  const errors = {};
  const items = [];
  for (const line of body.items || []) {
    const priced = priceLine(String(line.key || ''), String(line.size || ''), line.qty, menu, String(line.serve || ''));
    if (priced) items.push(priced);
    else if (priceLine(String(line.key || ''), String(line.size || ''), line.qty, menu, 'hot')) errors.items = 'Choose hot or frozen for each item that asks.';
  }
  if (!items.length && !errors.items) errors.items = 'Pick at least one item.';
  const name = String(body.name || '').trim().slice(0, 80);
  if (name.length < 2) errors.name = 'Add the name for the order.';
  const phone = String(body.phone || '').trim().slice(0, 30);
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) errors.phone = 'Add a phone number we can call or text.';
  const email = String(body.email || '').trim().slice(0, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Check the email address.';
  const spot = pickupSpots(hours).find(s => s.id === body.spot);
  const date = String(body.date || '');
  const notice = items.length ? items.reduce((n, i) => Math.max(n, i.prepDays ?? 1), 0) : 1;
  const byId = new Map(menu.flatMap(g => g.items).map(it => [it.id, it]));
  const cartItems = [...new Set(items.map(i => i.itemId))].map(id => byId.get(id)).filter(Boolean);
  if (!spot) errors.spot = 'Choose where to pick up.';
  else if (!upcomingDates(hours, spot.id, 60, 60, new Date(), notice, cartItems).includes(date)) errors.date = 'That day is not available for your order anymore. Please choose another.';
  if (spot && !errors.date && !errors.items) {
    const u = used(date); const want = {};
    for (const i of items) { const w = want[i.itemId] || (want[i.itemId] = { name: i.itemName, cap: stockFor(byId.get(i.itemId), date), qty: 0 }); w.qty += i.qty; }
    for (const [id, w] of Object.entries(want)) {
      if (w.cap === null) continue;
      const left = Math.max(0, w.cap - (u[id] || 0));
      if (w.qty > left) { errors.items = left ? `Only ${left} ${w.name} left for that day. Please lower the amount or choose another day.` : `${w.name} is all taken for that day. Please choose another day.`; break; }
    }
  }
  let time = '';
  if (spot && !errors.date) {
    const s = orderSlots(date, spot.id);
    const slots = pickupSlots(hours, spot.id, date, cartItems);
    if (slots.length) {
      time = String(body.time || '');
      if (!slots.includes(time)) errors.time = 'Choose a pickup time.';
      else if (s.full.includes(time)) errors.time = 'That time just filled up. Please choose another.';
    }
  }
  if (Object.keys(errors).length) fail('A few things need fixing.', errors);
  const id = `GV-${Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')}`;
  const order = {
    id, createdAt: new Date().toISOString(), status: 'new', payment: 'Pay at pickup',
    customer: { name, phone, ...(email ? { email } : {}) },
    pickup: {
      spot: spot.id, place: spot.label, address: spot.market ? spot.market.address : hours.kitchen.address, date, dateLabel: prettyDate(date),
      window: rangeLabel(pickupRange(hours, spot.id, date, cartItems)) || spotWindow(hours, spot.id, date),
      ...(time ? { time, timeLabel: fmtTime(time) } : {})
    },
    items, total: items.reduce((s, i) => s + i.total, 0), notes: String(body.notes || '').trim().slice(0, 400)
  };
  write(K.orders, [...getOrders(), order]);
  return order;
}

// Answer the site's own /api/ calls here instead of the server.
if (DEMO && typeof window !== 'undefined' && !window.__gvDemo) {
  window.__gvDemo = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const path = new URL(url, location.origin);
    if (path.origin !== location.origin || !path.pathname.startsWith('/api/') || path.pathname === '/api/photo') return real(input, init);
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    try {
      const body = init.method && init.method.toUpperCase() === 'POST' ? JSON.parse(init.body || '{}') : undefined;
      return json(await localApi(path.pathname + path.search, body));
    } catch (err) {
      return json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) }, 400);
    }
  };
}
