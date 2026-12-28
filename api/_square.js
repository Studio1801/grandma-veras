// Square connection: online payment through a Square checkout page, and order status kept in step with
// Nathaniel's Square app.
//
// How it fits together (full plan in the "Square checkout plan" doc):
// - Our site checks every rule (stock, slots, notice, pickup hours) and prices from our own menu.
// - createPaymentLink() hands the finished order to Square, which hosts the card page.
// - Square tells us when it is paid (webhook, or we ask with getOrder()), and the order becomes New.
// - Ready and Picked up are pushed to Square with setPickupState(), and come back from Square by webhook.
//
// Settings (Vercel environment variables, never in code):
//   SQUARE_ENV            sandbox | production
//   SQUARE_ACCESS_TOKEN   the token for that environment (secret)
//   SQUARE_LOCATION_ID    which Square location the orders belong to
//   SQUARE_WEBHOOK_KEY    signature key from the webhook subscription (secret), to trust Square's messages
//   SQUARE_MOCK=1         local testing only: a fake Square that pays instantly, no network
//
// Rules: never ask for or store his Square password, and never send card numbers through our server.

import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

const VERSION = '2025-10-16';
const env = () => (process.env.SQUARE_ENV === 'production' ? 'production' : 'sandbox');
const base = () => (env() === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com');
const MOCK = () => process.env.SQUARE_MOCK === '1';

export const isConnected = () => MOCK() || Boolean(process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_LOCATION_ID);
export const mode = () => (MOCK() ? 'mock' : env());

async function call(method, path, body) {
  const r = await fetch(base() + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`,
      'Square-Version': VERSION,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detail = (data.errors || []).map(e => `${e.code}: ${e.detail || ''}`).join('; ') || r.status;
    const err = new Error(`Square ${method} ${path} failed: ${detail}`);
    err.status = r.status;
    throw err;
  }
  return data;
}

const cents = dollars => Math.round(Number(dollars) * 100);

// Pickup time as an RFC 3339 time in Rockville (Eastern), e.g. 2026-12-26T10:00:00-05:00.
function easternTime(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '12:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date(guess)).find(p => p.type === 'timeZoneName').value;
  const off = (tz.match(/GMT([+-]\d+)/) || [, '-5'])[1];
  const sign = off.startsWith('-') ? '-' : '+';
  const abs = String(Math.abs(Number(off))).padStart(2, '0');
  return `${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${sign}${abs}:00`;
}

// Phone in the +1 form Square expects, or nothing if it cannot be made one.
function e164(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.startsWith('1')) return '+' + d;
  return undefined;
}

// Line name as Nathaniel will read it on his Square app: "Empanadas, Chorizo and rice, Large".
const lineName = i => [i.name, i.size].filter(Boolean).join(', ').slice(0, 500);

// Creates the Square checkout page for an order that already passed every check.
// Returns { url, linkId, squareOrderId }.
export async function createPaymentLink(order, { origin }) {
  if (MOCK()) {
    const id = 'mock-' + order.id;
    return { url: `${origin}/thanks?o=${order.id}&mock=1`, linkId: 'link-' + id, squareOrderId: id };
  }
  const recipient = {
    display_name: order.customer.name,
    ...(e164(order.customer.phone) ? { phone_number: e164(order.customer.phone) } : {}),
    ...(order.customer.email ? { email_address: order.customer.email } : {})
  };
  const pickupNote = [order.pickup.place, order.notes].filter(Boolean).join('. ').slice(0, 500);
  const body = {
    idempotency_key: order.id,
    order: {
      location_id: process.env.SQUARE_LOCATION_ID,
      reference_id: order.id,
      line_items: order.items.map(i => ({
        name: lineName(i),
        quantity: String(i.qty),
        base_price_money: { amount: cents(i.price), currency: 'USD' },
        ...(i.serve ? { note: i.serve === 'frozen' ? 'Frozen' : 'Hot' } : {})
      })),
      fulfillments: [{
        type: 'PICKUP',
        state: 'PROPOSED',
        pickup_details: {
          recipient,
          schedule_type: 'SCHEDULED',
          pickup_at: easternTime(order.pickup.date, order.pickup.time),
          ...(pickupNote ? { note: pickupNote } : {})
        }
      }]
    },
    checkout_options: {
      redirect_url: `${origin}/thanks?o=${order.id}`,
      ask_for_shipping_address: false
    },
    // No pre_populated_data: Square refuses it alongside a pickup fulfillment. The customer's name, phone
    // and email travel in the pickup recipient instead.
    payment_note: `Grandma Vera's online order ${order.id}`
  };
  const data = await call('POST', '/v2/online-checkout/payment-links', body);
  const link = data.payment_link || {};
  return { url: link.url || link.long_url, linkId: link.id, squareOrderId: link.order_id };
}

// Removes an unpaid payment link, so it can no longer be paid. A link that is already gone is fine.
export async function deletePaymentLink(linkId) {
  if (MOCK() || !linkId) return;
  try { await call('DELETE', `/v2/online-checkout/payment-links/${linkId}`); } catch (err) { if (err.status !== 404) throw err; }
}

export async function getOrder(squareOrderId) {
  if (MOCK()) return { id: squareOrderId, state: 'OPEN', paid: true, fulfillmentState: 'PROPOSED' };
  const { order } = await call('GET', `/v2/orders/${squareOrderId}`);
  return summarize(order);
}

// Several orders at once, with any refund on them. Returns { squareOrderId: summary }.
// A refund made in Square is its own order there, and the first order does not always mention it. So we look in
// both places: the order's own refund list (needs ORDERS_READ), and the location's refunds matched by payment
// (needs PAYMENTS_READ; skipped quietly if the owner's permission does not include it).
export async function getOrdersWithRefunds(ids, since) {
  const out = {};
  if (MOCK() || !ids.length) return out;
  const byPayment = await refundsByPayment(since);
  for (let i = 0; i < ids.length; i += 100) {
    const { orders = [] } = await call('POST', '/v2/orders/batch-retrieve', { location_id: process.env.SQUARE_LOCATION_ID, order_ids: ids.slice(i, i + 100) });
    for (const o of orders) out[o.id] = summarize(o, byPayment || {});
  }
  return out;
}

async function refundsByPayment(since) {
  const sums = {};
  let cursor = '';
  try {
    do {
      const q = new URLSearchParams({ location_id: process.env.SQUARE_LOCATION_ID, begin_time: since, limit: '100', ...(cursor ? { cursor } : {}) });
      const r = await call('GET', `/v2/refunds?${q}`);
      for (const x of r.refunds || []) if (counts(x)) sums[x.payment_id] = (sums[x.payment_id] || 0) + x.amount_money.amount;
      cursor = r.cursor || '';
    } while (cursor);
    return sums;
  } catch (err) {
    if (err.status === 401 || err.status === 403) return null;
    throw err;
  }
}
const counts = r => r.status !== 'FAILED' && r.status !== 'REJECTED' && r.amount_money;

// The few facts we need from a Square order.
function summarize(o, byPayment = {}) {
  const due = o.net_amount_due_money ? o.net_amount_due_money.amount : null;
  const total = o.total_money ? o.total_money.amount : 0;
  const tendered = (o.tenders || []).reduce((n, t) => n + (t.amount_money ? t.amount_money.amount : 0), 0);
  const onOrder = (o.refunds || []).filter(counts).reduce((n, r) => n + r.amount_money.amount, 0);
  const onPayment = (o.tenders || []).reduce((n, t) => n + (byPayment[t.payment_id || t.id] || 0), 0);
  const refunded = Math.max(onOrder, onPayment);
  const f = (o.fulfillments || [])[0] || {};
  return {
    id: o.id,
    version: o.version,
    state: o.state,
    paid: total > 0 && (due === 0 || tendered >= total),
    refunded: refunded / 100,
    refundSeenIn: [onOrder && 'order', onPayment && 'payment'].filter(Boolean).join('+'),
    fully_refunded: total > 0 && refunded >= total,
    fulfillmentUid: f.uid,
    fulfillmentState: f.state || null
  };
}

// Our status → Square's pickup state, and back.
const TO_SQUARE = { ready: 'PREPARED', 'picked-up': 'COMPLETED', cancelled: 'CANCELED' };
export function statusFromSquare(s) {
  if (s.state === 'CANCELED' || s.fulfillmentState === 'CANCELED' || s.fulfillmentState === 'FAILED' || s.fully_refunded) return 'cancelled';
  if (s.state === 'COMPLETED' || s.fulfillmentState === 'COMPLETED') return 'picked-up';
  if (s.fulfillmentState === 'PREPARED') return 'ready';
  return s.paid ? 'new' : 'awaiting';
}

// Sets the pickup state in Square to match our status. Cancelling a paid order is done in Square (with the refund).
export async function setPickupState(squareOrderId, status) {
  const target = TO_SQUARE[status];
  if (MOCK() || !target || status === 'cancelled') return;
  const s = await getOrder(squareOrderId);
  if (s.fulfillmentState === target || !s.fulfillmentUid) return;
  if (s.state === 'COMPLETED' || s.state === 'CANCELED') return; // finished orders are frozen in Square
  const order = { location_id: process.env.SQUARE_LOCATION_ID, version: s.version, fulfillments: [{ uid: s.fulfillmentUid, state: target }] };
  if (target === 'COMPLETED') order.state = 'COMPLETED';
  await call('PUT', `/v2/orders/${squareOrderId}`, { idempotency_key: randomUUID(), order });
}

// Square signs each webhook: base64 HMAC-SHA256 of (notification URL + raw body) with the signature key.
export function webhookIsGenuine(signature, rawBody, notificationUrl) {
  const key = process.env.SQUARE_WEBHOOK_KEY;
  if (!key || !signature) return false;
  const want = createHmac('sha256', key).update(notificationUrl + rawBody).digest('base64');
  const a = Buffer.from(want), b = Buffer.from(String(signature));
  return a.length === b.length && timingSafeEqual(a, b);
}

/* Item list (Square calls it the catalog). The dashboard is the master: see _catalog.js. */

// Reads Square items and price options by id. Missing or deleted ones are simply left out.
export async function getCatalogObjects(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const { objects = [], related_objects = [] } = await call('POST', '/v2/catalog/batch-retrieve', { object_ids: ids.slice(i, i + 1000), include_related_objects: false });
    out.push(...objects, ...related_objects);
  }
  return out.filter(o => !o.is_deleted);
}

// Creates or updates items. Returns { objects, idMappings: { '#temp': 'REAL_ID' } }.
export async function upsertCatalog(objects) {
  if (!objects.length) return { objects: [], idMappings: {} };
  const { objects: saved = [], id_mappings = [] } = await call('POST', '/v2/catalog/batch-upsert', { idempotency_key: randomUUID(), batches: [{ objects }] });
  return { objects: saved, idMappings: Object.fromEntries(id_mappings.map(m => [m.client_object_id, m.object_id])) };
}

// Sets today's stock count for price options (variations) at our location. Used to show items as sold out:
// Square has no API switch for "sold out", but an item that tracks stock and has 0 left shows as sold out.
export async function setStockCounts(variationIds, quantity) {
  if (!variationIds.length) return;
  const at = new Date().toISOString();
  await call('POST', '/v2/inventory/changes/batch-create', {
    idempotency_key: randomUUID(),
    ignore_unchanged_counts: true,
    changes: variationIds.map(id => ({
      type: 'PHYSICAL_COUNT',
      physical_count: { catalog_object_id: id, state: 'IN_STOCK', location_id: process.env.SQUARE_LOCATION_ID, quantity: String(quantity), occurred_at: at }
    }))
  });
}
export const locationId = () => process.env.SQUARE_LOCATION_ID;

// In-stock counts at our location: { variationId: number }.
export async function getStockCounts(variationIds) {
  const out = {};
  for (let i = 0; i < variationIds.length; i += 500) {
    let cursor = '';
    do {
      const r = await call('POST', '/v2/inventory/counts/batch-retrieve', { catalog_object_ids: variationIds.slice(i, i + 500), location_ids: [process.env.SQUARE_LOCATION_ID], states: ['IN_STOCK'], ...(cursor ? { cursor } : {}) });
      for (const c of r.counts || []) out[c.catalog_object_id] = Math.max(0, Math.floor(Number(c.quantity) || 0));
      cursor = r.cursor || '';
    } while (cursor);
  }
  return out;
}

// Website sales and give-backs: [{ id, qty }] with qty below 0 for sold, above 0 for back in stock.
export async function adjustStock(changes) {
  const list = changes.filter(c => c.qty);
  if (!list.length) return;
  const at = new Date().toISOString();
  await call('POST', '/v2/inventory/changes/batch-create', {
    idempotency_key: randomUUID(),
    changes: list.map(c => ({
      type: 'ADJUSTMENT',
      adjustment: {
        catalog_object_id: c.id, location_id: process.env.SQUARE_LOCATION_ID, quantity: String(Math.abs(c.qty)), occurred_at: at,
        from_state: c.qty < 0 ? 'IN_STOCK' : 'NONE', to_state: c.qty < 0 ? 'SOLD' : 'IN_STOCK'
      }
    }))
  });
}

// Every live item, category and image in the Square item list.
export async function listCatalog(types = 'ITEM,CATEGORY,IMAGE') {
  const out = [];
  let cursor = '';
  for (let page = 0; page < 20; page++) {
    const q = `/v2/catalog/list?types=${types}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const { objects = [], cursor: next } = await call('GET', q);
    out.push(...objects);
    if (!next) break;
    cursor = next;
  }
  return out.filter(o => !o.is_deleted);
}

// Uploads a photo and makes it the item's main picture. Returns the new image id.
export async function uploadItemImage(itemId, buffer, contentType, caption) {
  const form = new FormData();
  form.append('request', JSON.stringify({
    idempotency_key: randomUUID(),
    object_id: itemId,
    is_primary: true,
    image: { type: 'IMAGE', id: '#image', image_data: { name: String(caption || 'Photo').slice(0, 255), caption: String(caption || '').slice(0, 255) } }
  }));
  form.append('image_file', new Blob([buffer], { type: contentType }), contentType === 'image/png' ? 'photo.png' : 'photo.jpg');
  const r = await fetch(base() + '/v2/catalog/images', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`, 'Square-Version': VERSION },
    body: form
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Square image upload failed: ${(data.errors || []).map(e => `${e.code}: ${e.detail || ''}`).join('; ') || r.status}`);
  return data.image && data.image.id;
}

// Menu from Square's item list is not used: the menu and prices stay in our dashboard.
export async function getMenu() {
  throw new Error('The menu comes from the dashboard, not from Square.');
}
