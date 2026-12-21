import { put, list, get, del } from '@vercel/blob';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DEFAULT_HOURS, DEFAULT_CONTENT, upgradeContent, cleanContent } from '../public/assets/core.js';

// Storage for the site's own data, in a private Vercel Blob store.
// Live data sits under hours/ and content/. Owner edits go to draft/hours/ and draft/content/
// first, and only become live when he presses Publish.

const hasBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const memory = { versions: new Map(), orders: [], status: {}, photos: new Map() };

async function readJson(pathname) {
  const file = await get(pathname, { access: 'private' });
  if (!file || file.statusCode !== 200) return null;
  return JSON.parse(await new Response(file.stream).text());
}

async function allBlobs(prefix) {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix, limit: 1000, cursor });
    out.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

// Each save writes a new numbered version, so readers never see a cached copy.
async function readLatest(prefix) {
  if (!hasBlob()) return memory.versions.get(prefix) || null;
  const blobs = (await allBlobs(prefix)).filter(b => /^\d+\.json$/.test(b.pathname.slice(prefix.length)));
  if (!blobs.length) return null;
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  return readJson(blobs[blobs.length - 1].pathname);
}

async function writeVersion(prefix, data, keep = 25) {
  if (!hasBlob()) { memory.versions.set(prefix, structuredClone(data)); return data; }
  const key = `${prefix}${String(Date.now()).padStart(15, '0')}.json`;
  await put(key, JSON.stringify(data), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  const blobs = (await allBlobs(prefix)).sort((a, b) => a.pathname.localeCompare(b.pathname));
  const old = blobs.slice(0, Math.max(0, blobs.length - keep)).map(b => b.url);
  if (old.length) await del(old);
  return data;
}

async function clearPrefix(prefix) {
  if (!hasBlob()) { memory.versions.delete(prefix); return; }
  const urls = (await allBlobs(prefix)).map(b => b.url);
  if (urls.length) await del(urls);
}

/* Hours */
export async function getHours() { return (await readLatest('hours/')) || DEFAULT_HOURS; }
export async function getDraftHours() { return readLatest('draft/hours/'); }
export async function saveDraftHours(data) { return writeVersion('draft/hours/', data, 5); }

/* Content: menu, words, photos */
export async function getContent() {
  const c = await readLatest('content/');
  return upgradeContent(c || DEFAULT_CONTENT);
}
export async function getDraftContent() {
  const c = await readLatest('draft/content/');
  return c ? upgradeContent(c) : null;
}
export async function saveDraftContent(data) { return writeVersion('draft/content/', data, 5); }
export async function saveLiveContent(data) { return writeVersion('content/', data); }

/* Draft, preview and publish */
export async function draftStatus() {
  const [c, h] = await Promise.all([readLatest('draft/content/'), readLatest('draft/hours/')]);
  const times = [c && c.updatedAt, h && h.updatedAt].filter(Boolean).sort();
  return { content: Boolean(c), hours: Boolean(h), any: Boolean(c || h), updatedAt: times[times.length - 1] || null };
}

export async function publishDrafts() {
  const [c, h] = await Promise.all([getDraftContent(), getDraftHours()]);
  const now = new Date().toISOString();
  if (c) await writeVersion('content/', { ...c, updatedAt: now, publishedAt: now });
  if (h) await writeVersion('hours/', { ...h, updatedAt: now, publishedAt: now });
  await discardDrafts();
  return { content: Boolean(c), hours: Boolean(h), publishedAt: now };
}

export async function discardDrafts() {
  await Promise.all([clearPrefix('draft/content/'), clearPrefix('draft/hours/')]);
}

// Sold out switches are for today, so they skip the draft and change the live menu right away.
// The draft (if there is one) gets the same change, so publishing later does not undo it.
export async function setSoldOut(itemId, hidden) {
  const patch = c => {
    let hit = false;
    for (const g of c.menu) for (const it of g.items) if (it.id === itemId) { it.hidden = Boolean(hidden) || undefined; if (!it.hidden) delete it.hidden; hit = true; }
    return hit;
  };
  const [live, draft] = await Promise.all([getContent().then(c => structuredClone(c)), getDraftContent()]);
  const inLive = patch(live);
  const inDraft = Boolean(draft) && patch(draft);
  if (inLive) { live.updatedAt = new Date().toISOString(); await saveLiveContent(live); }
  if (inDraft) await saveDraftContent(draft);
  return inLive || inDraft ? live : null;
}

// Daily stock changes go live right away, like sold out. date: set or clear one day; no date: the every-day number.
export async function setStock(itemId, date, value) {
  const patch = c => {
    let hit = false;
    for (const g of c.menu) for (const it of g.items) {
      if (it.id !== itemId) continue;
      hit = true;
      if (date) {
        it.stock = { ...(it.stock || {}) };
        if (value === null) delete it.stock[date]; else it.stock[date] = value;
        if (!Object.keys(it.stock).length) delete it.stock;
      } else if (value) it.maxPerDay = value; else delete it.maxPerDay;
    }
    return hit;
  };
  const [live, draft] = await Promise.all([getContent().then(c => structuredClone(c)), getDraftContent()]);
  const inLive = patch(live);
  const inDraft = Boolean(draft) && patch(draft);
  if (inLive) { live.updatedAt = new Date().toISOString(); await saveLiveContent(cleanContent(live)); }
  if (inDraft) await saveDraftContent(cleanContent(draft));
  return inLive || inDraft;
}

// Pickup hours for one item, live right away. date: set or clear one day; no date: the every-day hours. win null clears.
export async function setItemTimes(itemId, date, win) {
  const patch = c => {
    let hit = false;
    for (const g of c.menu) for (const it of g.items) {
      if (it.id !== itemId) continue;
      hit = true;
      if (date) {
        it.windows = { ...(it.windows || {}) };
        if (win) it.windows[date] = win; else delete it.windows[date];
        if (!Object.keys(it.windows).length) delete it.windows;
      } else if (win) it.window = win; else delete it.window;
    }
    return hit;
  };
  const [live, draft] = await Promise.all([getContent().then(c => structuredClone(c)), getDraftContent()]);
  const inLive = patch(live);
  const inDraft = Boolean(draft) && patch(draft);
  if (inLive) { live.updatedAt = new Date().toISOString(); await saveLiveContent(cleanContent(live)); }
  if (inDraft) await saveDraftContent(cleanContent(draft));
  return inLive || inDraft;
}

/* Photos */
export async function savePhoto(pathname, buffer, contentType) {
  if (!hasBlob()) { memory.photos.set(pathname, { buffer, contentType }); return pathname; }
  await put(pathname, buffer, { access: 'private', contentType, addRandomSuffix: false });
  return pathname;
}

export async function readPhoto(pathname) {
  if (!hasBlob()) return memory.photos.get(pathname) || null;
  const file = await get(pathname, { access: 'private' });
  if (!file || file.statusCode !== 200) return null;
  return { buffer: Buffer.from(await new Response(file.stream).arrayBuffer()), contentType: file.blob.contentType || 'image/jpeg' };
}

/* Orders */
export const ORDER_STATUSES = ['new', 'ready', 'picked-up', 'cancelled'];

// Orders placed while testing the site. Kept out of the owner's view.
const isTestOrder = o => /^test order/i.test(String(o && o.customer && o.customer.name || '').trim());

export async function saveOrder(order) {
  if (!hasBlob()) { memory.orders.push(order); return order; }
  await put(`orders/${order.pickup.date}/${order.id}.json`, JSON.stringify(order, null, 2), {
    access: 'private', contentType: 'application/json', addRandomSuffix: false
  });
  return order;
}

// Recent and upcoming orders, with their latest status.
// Status changes are written as small separate markers, so an order file is never overwritten.
export async function listOrders(fromDate) {
  if (!hasBlob()) {
    return memory.orders.filter(o => o.pickup.date >= fromDate && !isTestOrder(o)).map(o => ({ ...o, status: memory.status[o.id] || o.status || 'new' }));
  }
  const [orderBlobs, statusBlobs] = await Promise.all([allBlobs('orders/'), allBlobs('status/')]);
  const latest = {};
  for (const b of statusBlobs) {
    const m = b.pathname.match(/^status\/([A-Z0-9-]+)\/(\d+)-([a-z-]+)$/);
    if (m && (!latest[m[1]] || latest[m[1]].ts < m[2])) latest[m[1]] = { ts: m[2], status: m[3] };
  }
  const wanted = orderBlobs.filter(b => {
    const m = b.pathname.match(/^orders\/(\d{4}-\d{2}-\d{2})\//);
    return m && m[1] >= fromDate;
  }).slice(-300);
  const orders = await Promise.all(wanted.map(b => readJson(b.pathname).catch(() => null)));
  return orders.filter(o => o && !isTestOrder(o)).map(o => ({ ...o, status: latest[o.id] ? latest[o.id].status : (o.status || 'new') }));
}

export async function setOrderStatus(id, status) {
  if (!hasBlob()) { memory.status[id] = status; return; }
  await put(`status/${id}/${String(Date.now()).padStart(15, '0')}-${status}`, '1', { access: 'private', contentType: 'text/plain', addRandomSuffix: false });
}

// Removes an order for good (used for cancelled orders the owner wants gone).
export async function deleteOrder(id) {
  if (!hasBlob()) { memory.orders = memory.orders.filter(o => o.id !== id); delete memory.status[id]; return true; }
  const [orderBlobs, statusBlobs] = await Promise.all([allBlobs('orders/'), allBlobs(`status/${id}/`)]);
  const urls = [...orderBlobs.filter(b => b.pathname.endsWith(`/${id}.json`)), ...statusBlobs].map(b => b.url);
  if (urls.length) await del(urls);
  return urls.length > 0;
}

/* Helpers */
// The owner gets in with the password, or with the private link key (OWNER_LINK_KEY) that opens the dashboard directly.
export function checkPassword(given) {
  if (typeof given !== 'string' || !given) return false;
  const a = createHash('sha256').update(given).digest();
  return [process.env.OWNER_PASSWORD, process.env.OWNER_LINK_KEY].filter(Boolean)
    .some(expected => timingSafeEqual(a, createHash('sha256').update(expected).digest()));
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
  if (checkPassword(req.headers['x-owner-password'])) return true;
  await sleep(600);
  res.status(401).json({ error: 'That password did not work.' });
  return false;
}
