import { createHash, timingSafeEqual, scryptSync, randomBytes } from 'node:crypto';
import { hasDb, run as database, copyIn } from './_db.js';
import { DEFAULT_HOURS, DEFAULT_CONTENT, upgradeContent, cleanContent } from '../public/assets/core.js';

// The site's data lives in a Neon database when one is connected (DATABASE_URL, see _db.js). Without one it uses the
// Google Sheet ("Grandma Vera's Bakery - Website Data") through its Apps Script web app, as before.
// Uploaded photos are always kept in the Drive folder by that script; only their address is saved with the menu.
// Owner edits go to draft_content and draft_hours first, and only become live when he presses Publish.
// Without either (local testing) everything is kept in memory.

const SHEETS_URL = process.env.SHEETS_URL || '';
const SHEETS_SECRET = process.env.SHEETS_SECRET || '';

async function sheets(action, payload = {}) {
  if (hasDb() && action !== 'photo.save') return database(action, payload);
  return sheetCall(action, payload);
}

async function sheetCall(action, payload = {}) {
  if (!SHEETS_URL) return mem(action, payload);
  const r = await fetch(SHEETS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: SHEETS_SECRET, action, ...payload }),
    redirect: 'follow'
  });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`Sheet answered ${r.status}: ${text.slice(0, 160)}`); }
  if (data.error) throw new Error(`Sheet: ${data.error}`);
  return data.result;
}

// A stand-in for local testing, with the same answers the sheet gives.
const M = { kv: {}, orders: [], ratings: [], v: 0 };
function mem(action, p) {
  switch (action) {
    case 'get': return Object.fromEntries(p.keys.map(k => [k, M.kv[k] ?? null]));
    case 'set': Object.assign(M.kv, p.values); return true;
    case 'del': p.keys.forEach(k => delete M.kv[k]); return true;
    case 'orders.version': return M.v;
    case 'orders.list': return M.orders.filter(o => !p.from || o.pickup.date >= p.from).map(o => ({ ...o }));
    case 'orders.add': M.orders.push(p.order); M.v++; return p.order;
    case 'orders.status': { const o = M.orders.find(x => x.id === p.id); if (!o) return false; o.status = p.status; M.v++; return true; }
    case 'orders.delete': { const n = M.orders.length; M.orders = M.orders.filter(x => x.id !== p.id); M.v++; return M.orders.length < n; }
    case 'ratings.add': if (M.ratings.some(r => r.id === p.id)) return false; M.ratings.push({ id: p.id, ...p.rating }); return true;
    case 'ratings.list': return M.ratings;
    case 'photo.save': return { id: 'local', src: `data:${p.type};base64,${p.data}` };
    default: throw new Error(`mem: ${action}`);
  }
}

const parse = v => (v ? JSON.parse(v) : null);

// Test links (STORE_PREFIX=test_) keep their own menu, words, hours, drafts and Square link, so publishing
// there never touches the live website. A test key not saved yet starts from the live value.
const PREFIX = process.env.STORE_PREFIX || '';
const pk = k => PREFIX + k;
const FALLBACK = new Set(['content', 'hours', 'reviews', 'owner_auth']); // drafts and the Square link never borrow live values
async function readKeys(...keys) {
  if (!PREFIX) { const got = await sheets('get', { keys }); return keys.map(k => parse(got[k])); }
  const got = await sheets('get', { keys: [...keys.map(pk), ...keys.filter(k => FALLBACK.has(k))] });
  return keys.map(k => parse(got[pk(k)] != null ? got[pk(k)] : FALLBACK.has(k) ? got[k] : null));
}
const writeKeys = values => sheets('set', { values: Object.fromEntries(Object.entries(values).map(([k, v]) => [pk(k), v === null ? null : JSON.stringify(v)])) });
const delKeys = keys => sheets('del', { keys: keys.map(pk) });

/* Hours */
export async function getHours() { return (await readKeys('hours'))[0] || DEFAULT_HOURS; }
export async function getDraftHours() { return (await readKeys('draft_hours'))[0]; }
export async function saveDraftHours(data) { await writeKeys({ draft_hours: data }); return data; }

/* Content: menu, words, photos */
export async function getContent() { return upgradeContent((await readKeys('content'))[0] || DEFAULT_CONTENT); }
export async function getDraftContent() { const c = (await readKeys('draft_content'))[0]; return c ? upgradeContent(c) : null; }
export async function saveDraftContent(data) { await writeKeys({ draft_content: data }); return data; }
export async function saveLiveContent(data) { await writeKeys({ content: data }); return data; }

/* Square item list link: which Square item and price option each menu item and size is (see _catalog.js) */
export async function getSquareMap() { return (await readKeys('square_map'))[0] || { items: {} }; }
export async function saveSquareMap(map) { await writeKeys({ square_map: map }); return map; }

/* Review settings the rating page needs (the Google link) */
export async function getReviewSettings() { return (await readKeys('reviews'))[0] || {}; }
export async function saveReviewSettings(data) { await writeKeys({ reviews: data }); return data; }

/* Draft, preview and publish */
export async function draftStatus() {
  const [c, h] = await readKeys('draft_content', 'draft_hours');
  const times = [c && c.updatedAt, h && h.updatedAt].filter(Boolean).sort();
  return { content: Boolean(c), hours: Boolean(h), any: Boolean(c || h), updatedAt: times[times.length - 1] || null };
}

export async function publishDrafts() {
  const [c, h] = await readKeys('draft_content', 'draft_hours');
  const now = new Date().toISOString();
  const values = {};
  if (c) values.content = { ...upgradeContent(c), updatedAt: now, publishedAt: now };
  if (h) values.hours = { ...h, updatedAt: now, publishedAt: now };
  if (Object.keys(values).length) await writeKeys(values);
  await delKeys(['draft_content', 'draft_hours']);
  return { content: Boolean(c), hours: Boolean(h), publishedAt: now };
}

export async function discardDrafts() { await delKeys(['draft_content', 'draft_hours']); }

// Changes that go live right away (sold out, stock, item hours) are made to the live menu and to the draft, if there is one,
// so publishing the draft later does not undo them.
async function patchBoth(patch) {
  const [liveRaw, draftRaw] = await readKeys('content', 'draft_content');
  const live = upgradeContent(liveRaw || DEFAULT_CONTENT);
  const draft = draftRaw ? upgradeContent(draftRaw) : null;
  const inLive = patch(live);
  const inDraft = Boolean(draft) && patch(draft);
  const values = {};
  if (inLive) { live.updatedAt = new Date().toISOString(); values.content = cleanContent(live); }
  if (inDraft) values.draft_content = cleanContent(draft);
  if (Object.keys(values).length) await writeKeys(values);
  return inLive || inDraft;
}
const eachItem = (c, id, fn) => { let hit = false; for (const g of c.menu) for (const it of g.items) if (it.id === id) { fn(it); hit = true; } return hit; };

export async function setSoldOut(itemId, hidden) {
  return patchBoth(c => eachItem(c, itemId, it => { if (hidden) it.hidden = true; else delete it.hidden; }));
}

// Runs fn on the live menu and on the draft menu (if there is one), and saves both. fn returns true if it changed anything.
export async function patchMenus(fn) { return patchBoth(fn); }

// Changes made in Square (name, price, sold out) put straight onto the live menu and the draft.
// changes: [{ itemId, name?, sub? (null = remove), prices?: { sizeId: dollars }, hidden? }]
export async function applySquareChanges(changes) {
  if (!changes.length) return false;
  return patchBoth(c => {
    let hit = false;
    for (const ch of changes) hit = eachItem(c, ch.itemId, it => {
      if (ch.name) it.name = ch.name;
      if (ch.sub === null) delete it.sub; else if (ch.sub) it.sub = ch.sub;
      for (const [sizeId, price] of Object.entries(ch.prices || {})) { const z = it.sizes.find(x => x.id === sizeId); if (z) z.price = price; }
      if (ch.hidden === true) it.hidden = true; else if (ch.hidden === false) delete it.hidden;
    }) || hit;
    return hit;
  });
}

// In stock right now for one size (matches Square). null = not counted.
export async function setOnHand(itemId, sizeId, value) {
  return patchBoth(c => eachItem(c, itemId, it => {
    const z = it.sizes.find(x => x.id === sizeId);
    if (!z) return;
    if (value === null) delete z.onHand; else { z.onHand = value; if (value > 0) delete it.hidden; }
  }));
}

export async function setStock(itemId, date, value) {
  return patchBoth(c => eachItem(c, itemId, it => {
    if (date) {
      it.stock = { ...(it.stock || {}) };
      if (value === null) delete it.stock[date]; else it.stock[date] = value;
      if (!Object.keys(it.stock).length) delete it.stock;
    } else if (value) it.maxPerDay = value; else delete it.maxPerDay;
  }));
}

export async function setItemTimes(itemId, date, win) {
  return patchBoth(c => eachItem(c, itemId, it => {
    if (date) {
      it.windows = { ...(it.windows || {}) };
      if (win) it.windows[date] = win; else delete it.windows[date];
      if (!Object.keys(it.windows).length) delete it.windows;
    } else if (win) it.window = win; else delete it.window;
  }));
}

/* Photos: saved to a Drive folder by the sheet's script; returns the address to show it at */
export async function savePhoto(name, buffer, contentType) {
  return sheets('photo.save', { name, type: contentType, data: buffer.toString('base64') });
}

/* Orders */
export const ORDER_STATUSES = ['new', 'ready', 'picked-up', 'cancelled'];
export const isTestOrder = o => /^test order/i.test(String(o && o.customer && o.customer.name || '').trim());

export async function saveOrder(order) { await sheets('orders.add', { order }); return order; }
export async function ordersVersion() { return Number(await sheets('orders.version')) || 0; }
export async function listOrders(fromDate) {
  const list = await sheets('orders.list', { from: fromDate || '' });
  // Test orders are kept here; the live dashboard and live stock leave them out (see _payments.js).
  return (list || []).filter(Boolean).map(o => ({ ...o, status: o.status || 'new' }));
}
export async function setOrderStatus(id, status) { return sheets('orders.status', { id, status }); }
// Refunds made in Square, by our order id: { amount, full, seenIn, at }. Old ones are dropped.
export async function getRefunds() { return (await readKeys('square_refunds'))[0] || {}; }
export async function saveRefunds(all) {
  const old = Date.now() - 60 * 86400000;
  await writeKeys({ square_refunds: Object.fromEntries(Object.entries(all).filter(([, r]) => Date.parse(r.at) > old)) });
}
export async function deleteOrder(id) { return sheets('orders.delete', { id }); }

// Photos uploaded before the move to the sheet were in Vercel's file storage, which is no longer used.
export async function readPhoto() { return null; }

/* Ratings from the review page */
export async function addRating(id, rating) { return sheets('ratings.add', { id, rating }); }
export async function listRatings() { return (await sheets('ratings.list')) || []; }

/* Helpers */
// Sign in. The first time, the owner uses the starter password (admin123), and the dashboard then asks him to pick his own.
// His password is kept in the sheet's Store tab as a salted scrypt hash (key owner_auth), never as plain text.
// Once he has picked one, the starter password stops working. OWNER_PASSWORD and the private link key (OWNER_LINK_KEY)
// stay as Studio 1801's own way in, for support.
export const STARTER_PASSWORD = 'admin123';
let authMemo = { at: 0, value: undefined };
async function ownerAuth() {
  if (authMemo.value !== undefined && Date.now() - authMemo.at < 30000) return authMemo.value;
  const value = (await readKeys('owner_auth'))[0];
  authMemo = { at: Date.now(), value };
  return value;
}
const same = (x, y) => x.length === y.length && timingSafeEqual(x, y);
const sha = v => createHash('sha256').update(v).digest();

// Returns 'owner' (his own password), 'setup' (starter password, his own not picked yet), 'studio' (Studio 1801), or false.
export async function checkPassword(given) {
  if (typeof given !== 'string' || !given || given.length > 200) return false;
  const a = sha(given);
  if ([process.env.OWNER_PASSWORD, process.env.OWNER_LINK_KEY].filter(Boolean).some(e => same(a, sha(e)))) return 'studio';
  const auth = await ownerAuth();
  if (auth && auth.hash) {
    const h = scryptSync(given, Buffer.from(auth.salt, 'hex'), 32);
    return same(h, Buffer.from(auth.hash, 'hex')) ? 'owner' : false;
  }
  return same(a, sha(STARTER_PASSWORD)) ? 'setup' : false;
}

export async function setOwnerPassword(pw) {
  const salt = randomBytes(16);
  const value = { salt: salt.toString('hex'), hash: scryptSync(pw, salt, 32).toString('hex'), at: new Date().toISOString() };
  await writeKeys({ owner_auth: value });
  authMemo = { at: Date.now(), value };
}

export function clean(value, max = 200) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function requireOwner(req, res) {
  if (await checkPassword(req.headers['x-owner-password'])) return true;
  await sleep(600);
  res.status(401).json({ error: 'That password did not work.' });
  return false;
}

// Moves everything from the Google Sheet into the database, then reads it back and compares.
const MOVES = ['content', 'hours', 'draft_content', 'draft_hours', 'reviews', 'owner_auth', 'square_auth', 'square_map', 'square_refunds'];
export async function copyFromSheet() {
  const keys = [...MOVES, ...MOVES.map(k => 'test_' + k)];
  const got = await sheetCall('get', { keys });
  // The whole menu, words and hours go in, even if he never changed the ones the site started with.
  if (!got.content) got.content = JSON.stringify(DEFAULT_CONTENT);
  if (!got.hours) got.hours = JSON.stringify(DEFAULT_HOURS);
  const values = Object.fromEntries(keys.map(k => [k, got[k] || null]));
  await database('set', { values });
  const orders = (await sheetCall('orders.list', { from: '' }) || []).filter(Boolean);
  const ratings = (await sheetCall('ratings.list')) || [];
  await copyIn({ orders, ratings }, o => (o.test === true || isTestOrder(o) ? 'test' : 'live'));
  const back = await database('get', { keys });
  const [live, test] = [await database('orders.list', {}, 'live'), await database('orders.list', {}, 'test')];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const byId = Object.fromEntries([...live, ...test].map(o => [o.id, o]));
  return {
    parts: keys.filter(k => values[k]).length,
    partsMatch: keys.every(k => (back[k] || null) === values[k]),
    orders: orders.length,
    ordersMatch: orders.every(o => same({ ...o, status: 0 }, { ...byId[o.id], status: 0 }) && byId[o.id].status === (o.status || 'new')),
    ratings: ratings.length,
    ratingsMatch: (await database('ratings.list', {}, 'live')).filter(r => ratings.some(x => x.id === r.id)).length === new Set(ratings.map(r => r.id)).size
  };
}
