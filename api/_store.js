import { put, list, get, del } from '@vercel/blob';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DEFAULT_HOURS, DEFAULT_CONTENT } from '../public/assets/core.js';

const hasBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const memory = { hours: null, orders: [], content: null, photos: new Map() };

async function readJson(pathname) {
  const file = await get(pathname, { access: 'private' });
  if (!file || file.statusCode !== 200) return null;
  return JSON.parse(await new Response(file.stream).text());
}

// Each save writes a new version, so readers never see a cached copy.
export async function getHours() {
  if (!hasBlob()) return memory.hours || DEFAULT_HOURS;
  const { blobs } = await list({ prefix: 'hours/', limit: 1000 });
  if (!blobs.length) return DEFAULT_HOURS;
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  const latest = blobs[blobs.length - 1];
  return (await readJson(latest.pathname)) || DEFAULT_HOURS;
}

export async function saveHours(data) {
  if (!hasBlob()) { memory.hours = data; return data; }
  const key = `hours/${String(Date.now()).padStart(15, '0')}.json`;
  await put(key, JSON.stringify(data, null, 2), { access: 'private', contentType: 'application/json', addRandomSuffix: false });
  // Keep the last 25 versions as a simple history.
  const { blobs } = await list({ prefix: 'hours/', limit: 1000 });
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  const old = blobs.slice(0, Math.max(0, blobs.length - 25)).map(b => b.url);
  if (old.length) await del(old);
  return data;
}

// Content (menu, words, photo choices) is versioned the same way as hours.
export async function getContent() {
  if (!hasBlob()) return memory.content || DEFAULT_CONTENT;
  const { blobs } = await list({ prefix: 'content/', limit: 1000 });
  if (!blobs.length) return DEFAULT_CONTENT;
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  return (await readJson(blobs[blobs.length - 1].pathname)) || DEFAULT_CONTENT;
}

export async function saveContent(data) {
  if (!hasBlob()) { memory.content = data; return data; }
  const key = `content/${String(Date.now()).padStart(15, '0')}.json`;
  await put(key, JSON.stringify(data), { access: 'private', contentType: 'application/json', addRandomSuffix: false });
  const { blobs } = await list({ prefix: 'content/', limit: 1000 });
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  const old = blobs.slice(0, Math.max(0, blobs.length - 25)).map(b => b.url);
  if (old.length) await del(old);
  return data;
}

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

export async function saveOrder(order) {
  if (!hasBlob()) { memory.orders.push(order); return order; }
  await put(`orders/${order.pickup.date}/${order.id}.json`, JSON.stringify(order, null, 2), {
    access: 'private', contentType: 'application/json', addRandomSuffix: false
  });
  return order;
}

// Orders for the owner: recent and upcoming, with their latest status.
// Status changes are written as small separate markers, so an order file is never overwritten.
export const ORDER_STATUSES = ['new', 'ready', 'picked-up', 'cancelled'];

export async function listOrders(fromDate) {
  if (!hasBlob()) {
    return memory.orders.filter(o => o.pickup.date >= fromDate).map(o => ({ ...o, status: memory.status?.[o.id] || o.status || 'new' }));
  }
  const [orderList, statusList] = await Promise.all([
    list({ prefix: 'orders/', limit: 1000 }),
    list({ prefix: 'status/', limit: 1000 })
  ]);
  const latest = {};
  for (const b of statusList.blobs) {
    const m = b.pathname.match(/^status\/([A-Z0-9-]+)\/(\d+)-([a-z-]+)$/);
    if (m && (!latest[m[1]] || latest[m[1]].ts < m[2])) latest[m[1]] = { ts: m[2], status: m[3] };
  }
  const wanted = orderList.blobs.filter(b => {
    const m = b.pathname.match(/^orders\/(\d{4}-\d{2}-\d{2})\//);
    return m && m[1] >= fromDate;
  }).slice(-200);
  const orders = await Promise.all(wanted.map(b => readJson(b.pathname).catch(() => null)));
  return orders.filter(Boolean).map(o => ({ ...o, status: latest[o.id] ? latest[o.id].status : (o.status || 'new') }));
}

export async function setOrderStatus(id, status) {
  if (!hasBlob()) { memory.status = memory.status || {}; memory.status[id] = status; return; }
  await put(`status/${id}/${String(Date.now()).padStart(15, '0')}-${status}`, '1', { access: 'private', contentType: 'text/plain', addRandomSuffix: false });
}

export function checkPassword(given) {
  const expected = process.env.OWNER_PASSWORD;
  if (!expected || typeof given !== 'string' || !given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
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
