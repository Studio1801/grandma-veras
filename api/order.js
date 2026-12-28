import { randomInt } from 'node:crypto';
import { getHours, getContent, clean, readBody, listOrders, checkPassword, isTestOrder } from './_store.js';
import * as square from './_square.js';
import { HOLD_MINUTES, countsTowardLimits, sweep } from './_payments.js';
import { getMenu, createOrder } from './_data.js';
import { takeStock } from './_catalog.js';
import { todayYMD, itemIdOf, priceLine, pickupSpots, spotWindow, upcomingDates, prettyDate, stockFor, pickupSlots, slotSettings, fmtTime, pickupRange, rangeLabel } from '../public/assets/core.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeId = () => 'GV-' + Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');

// One read of the day's orders per request, shared by the checks below.
let dayMemo = new Map();
const dayOrders = date => { if (!dayMemo.has(date)) dayMemo.set(date, listOrders(date)); return dayMemo.get(date); };

// How many of each item are already promised for a pickup day (cancelled orders don't count).
async function itemUsage(date) {
  const used = {};
  for (const o of await dayOrders(date)) {
    if (o.pickup.date !== date || !countsTowardLimits(o)) continue;
    for (const i of o.items || []) used[itemIdOf(i.key || i.itemId || '')] = (used[itemIdOf(i.key || i.itemId || '')] || 0) + i.qty;
  }
  return used;
}

// How many live orders already sit in each time slot of a day at a spot.
async function slotCounts(date, spotId) {
  const counts = {};
  for (const o of await dayOrders(date)) {
    if (o.pickup.date !== date || o.pickup.spot !== spotId || !countsTowardLimits(o) || !o.pickup.time) continue;
    counts[o.pickup.time] = (counts[o.pickup.time] || 0) + 1;
  }
  return counts;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  dayMemo = new Map();

  // GET ?date=&spot= tells the order form which time slots are already full.
  if (req.method === 'GET') {
    const date = clean(req.query && req.query.date, 10);
    const spot = clean(req.query && req.query.spot, 40);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !spot) return res.status(400).json({ error: 'Pick a spot and a day.' });
    try {
      await sweep().catch(err => console.error('sweep failed', err.message));
      const [hours, menu] = await Promise.all([getHours(), getMenu(), dayOrders(date)]);
      const { max } = slotSettings(hours);
      const slots = pickupSlots(hours, spot, date);
      const used = await itemUsage(date);
      const left = {};
      for (const g of menu) for (const it of g.items) { const cap = stockFor(it, date); if (cap !== null) left[it.id] = Math.max(0, cap - (used[it.id] || 0)); }
      // Same-day pickup: what is in stock right now, per size (matches Square).
      const sizes = {};
      if (date === todayYMD()) for (const g of menu) for (const it of g.items) for (const z of it.sizes) if (z.onHand !== undefined) sizes[`${it.id}.${z.id}`] = { n: z.onHand, name: it.sizes.length > 1 ? `${z.label} ${it.name}` : it.name };
      if (!max || !slots.length) return res.status(200).json({ slots, full: [], left, sizes });
      const counts = await slotCounts(date, spot);
      return res.status(200).json({ slots, full: slots.filter(t => (counts[t] || 0) >= max), left, sizes });
    } catch (err) {
      console.error('slots read failed', err);
      return res.status(500).json({ error: 'Could not load pickup times.' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = await readBody(req);

  // Honeypot: real people never fill this in.
  if (clean(body.website)) return res.status(200).json({ id: makeId(), ignored: true });

  const errors = {};
  const items = [];
  let menu;
  let hours;
  const wantDate = clean(body.date, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(wantDate)) dayOrders(wantDate).catch(() => {});
  let content;
  try { [menu, hours, content] = await Promise.all([getMenu(), getHours(), getContent()]); } catch (err) {
    console.error('menu or hours read failed', err);
    return res.status(500).json({ error: 'We could not take the order right now. Please call 240-994-6434.' });
  }
  // While ordering says "coming soon", only someone signed in to the dashboard can place a test order.
  const tester = content.ordering !== 'on' && Boolean(await checkPassword(req.headers['x-owner-password']));
  if (content.ordering !== 'on' && !tester) return res.status(403).json({ error: 'Online ordering is coming soon. For now, please call 240-994-6434.' });

  // How the customer pays: online through Square, at pickup, or their choice (content.payment).
  const payMode = ['online', 'pickup', 'both'].includes(content.payment) ? content.payment : 'both';
  let pay = payMode === 'both' ? (body.pay === 'pickup' ? 'pickup' : 'online') : payMode;
  if (pay === 'online' && !square.isConnected()) {
    if (payMode === 'both') pay = 'pickup';
    else return res.status(503).json({ error: 'Online payment is not available right now. Please call 240-994-6434 to order.' });
  }
  for (const line of Array.isArray(body.items) ? body.items.slice(0, 60) : []) {
    const priced = priceLine(String(line.key || ''), String(line.size || ''), line.qty, menu, String(line.serve || ''));
    if (priced) items.push(priced);
    else if (priceLine(String(line.key || ''), String(line.size || ''), line.qty, menu, 'hot')) {
      errors.items = 'Choose hot or frozen for each item that asks.';
    }
  }
  if (!items.length && !errors.items) errors.items = 'Pick at least one item.';

  const name = clean(body.name, 80);
  if (name.length < 2) errors.name = 'Add the name for the order.';

  const phone = clean(body.phone, 30);
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 11) errors.phone = 'Add a phone number we can call or text.';

  const notes = clean(body.notes, 400);
  const email = clean(body.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Check the email address.';


  const spot = pickupSpots(hours).find(s => s.id === body.spot);
  const date = clean(body.date, 10);
  const notice = items.length ? items.reduce((n, i) => Math.max(n, i.prepDays ?? 1), 0) : 1;
  const byId = new Map(menu.flatMap(g => g.items).map(it => [it.id, it]));
  const cartItems = [...new Set(items.map(i => i.itemId))].map(id => byId.get(id)).filter(Boolean);
  if (!spot) errors.spot = 'Choose where to pick up.';
  else if (!upcomingDates(hours, spot.id, 60, 60, new Date(), notice, cartItems).includes(date)) {
    errors.date = notice > 1 ? `Something in your order needs ${notice} days' notice. Choose a later day.` : 'That day is not available for your order anymore. Please choose another.';
  }

  // Daily limits per item.
  if (spot && !errors.date && !errors.items) {
    try {
      const used = await itemUsage(date);
      const want = {};
      for (const i of items) { const w = want[i.itemId] || (want[i.itemId] = { name: i.itemName, cap: stockFor(byId.get(i.itemId), date), qty: 0 }); w.qty += i.qty; }
      for (const [id, w] of Object.entries(want)) {
        if (w.cap === null) continue;
        const left = Math.max(0, w.cap - (used[id] || 0));
        if (w.qty > left) { errors.items = left ? `Only ${left} ${w.name} left for that day. Please lower the amount or choose another day.` : `${w.name} is all taken for that day. Please choose another day.`; break; }
      }
    } catch (err) { console.error('item usage failed', err); }
  }

  // Same-day pickup: no more than is in stock right now, per size.
  const sameDay = spot && !errors.date && date === todayYMD();
  if (sameDay && !errors.items) {
    const want = {};
    for (const i of items) { const k = `${i.itemId}|${i.sizeId}`; want[k] = (want[k] || 0) + i.qty; }
    for (const [k, qty] of Object.entries(want)) {
      const [itemId, sizeId] = k.split('|');
      const it = byId.get(itemId);
      const z = it && it.sizes.find(x => x.id === sizeId);
      if (!z || z.onHand === undefined || qty <= z.onHand) continue;
      const name = it.sizes.length > 1 ? `${z.label.toLowerCase()} ${it.name}` : it.name;
      errors.items = z.onHand ? `Only ${z.onHand} ${name} left today. Please lower the amount or choose another day.` : `${name} is sold out today. Please choose another day.`;
      break;
    }
  }

  // Pickup time, when the bakery has time slots switched on.
  let time = '';
  if (spot && !errors.date) {
    const slots = pickupSlots(hours, spot.id, date, cartItems);
    if (slots.length) {
      time = clean(body.time, 5);
      if (!slots.includes(time)) errors.time = 'Choose a pickup time.';
      else {
        const { max } = slotSettings(hours);
        if (max) {
          try {
            const counts = await slotCounts(date, spot.id);
            if ((counts[time] || 0) >= max) errors.time = 'That time just filled up. Please choose another.';
          } catch (err) { console.error('slot count failed', err); }
        }
      }
    }
  }

  if (Object.keys(errors).length) return res.status(400).json({ error: 'A few things need fixing.', fields: errors });

  const order = {
    id: makeId(),
    createdAt: new Date().toISOString(),
    status: pay === 'online' ? 'awaiting' : 'new',
    payment: pay === 'online' ? 'Paid online' : 'Pay at pickup',
    customer: { name, phone, ...(email ? { email } : {}) },
    pickup: {
      spot: spot.id,
      place: spot.label,
      address: spot.market ? spot.market.address : hours.kitchen.address,
      date,
      dateLabel: prettyDate(date),
      window: rangeLabel(pickupRange(hours, spot.id, date, cartItems)) || spotWindow(hours, spot.id, date),
      ...(time ? { time, timeLabel: fmtTime(time) } : {})
    },
    items,
    total: items.reduce((sum, i) => sum + i.total, 0),
    notes
  };

  if (tester) {
    order.test = true;
    // The test link shares the order sheet with the live site, which hides orders by this name.
    if (process.env.VERCEL_ENV !== 'production' && !isTestOrder(order)) order.customer.name = `Test order ${name}`;
  }
  // Same-day orders take from the stock on hand (given back if unpaid or cancelled).
  if (sameDay && items.some(i => { const z = byId.get(i.itemId) && byId.get(i.itemId).sizes.find(x => x.id === i.sizeId); return z && z.onHand !== undefined; })) order.stockTaken = true;

  // Pay online: Square makes the checkout page first; the order is saved holding its stock and slot
  // for HOLD_MINUTES, and becomes New once Square says it is paid.
  let payUrl = '';
  if (pay === 'online') {
    const origin = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
    try {
      const link = await square.createPaymentLink(order, { origin });
      payUrl = link.url;
      order.square = { orderId: link.squareOrderId, linkId: link.linkId, holdUntil: new Date(Date.now() + HOLD_MINUTES * 60000).toISOString(), env: square.mode() };
    } catch (err) {
      console.error('square link failed', err.message);
      return res.status(502).json({ error: 'Online payment is down right now. Please call 240-994-6434 to order.', ...(process.env.VERCEL_ENV !== 'production' ? { detail: err.message, connected: square.isConnected(), env: square.mode() } : {}) });
    }
  }

  try {
    await createOrder(order);
  } catch (err) {
    console.error('order save failed', err);
    if (order.square) await square.deletePaymentLink(order.square.linkId).catch(() => {});
    return res.status(500).json({ error: 'We could not take the order right now. Please call 240-994-6434.' });
  }

  if (order.stockTaken) await takeStock(order, -1).catch(err => console.error('stock take failed', err.message));

  if (payUrl) return res.status(200).json({ id: order.id, payUrl });
  return res.status(200).json(order);
}
