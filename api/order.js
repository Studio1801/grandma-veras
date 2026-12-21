import { randomInt } from 'node:crypto';
import { getHours, clean, readBody, listOrders } from './_store.js';
import { getMenu, createOrder } from './_data.js';
import { priceLine, pickupSpots, spotWindow, upcomingDates, prettyDate, pickupSlots, slotSettings, fmtTime } from '../public/assets/core.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeId = () => 'GV-' + Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');

// How many live orders already sit in each time slot of a day at a spot.
async function slotCounts(date, spotId) {
  const counts = {};
  for (const o of await listOrders(date)) {
    if (o.pickup.date !== date || o.pickup.spot !== spotId || o.status === 'cancelled' || !o.pickup.time) continue;
    counts[o.pickup.time] = (counts[o.pickup.time] || 0) + 1;
  }
  return counts;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  // GET ?date=&spot= tells the order form which time slots are already full.
  if (req.method === 'GET') {
    const date = clean(req.query && req.query.date, 10);
    const spot = clean(req.query && req.query.spot, 40);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !spot) return res.status(400).json({ error: 'Pick a spot and a day.' });
    try {
      const hours = await getHours();
      const { max } = slotSettings(hours);
      const slots = pickupSlots(hours, spot, date);
      if (!max || !slots.length) return res.status(200).json({ slots, full: [] });
      const counts = await slotCounts(date, spot);
      return res.status(200).json({ slots, full: slots.filter(t => (counts[t] || 0) >= max) });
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
  try { menu = await getMenu(); } catch (err) {
    console.error('content read failed', err);
    return res.status(500).json({ error: 'We could not take the order right now. Please call 240-994-6434.' });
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

  let hours;
  try { hours = await getHours(); } catch (err) {
    console.error('hours read failed', err);
    return res.status(500).json({ error: 'We could not take the order right now. Please call 240-994-6434.' });
  }

  const spot = pickupSpots(hours).find(s => s.id === body.spot);
  const date = clean(body.date, 10);
  const notice = items.reduce((n, i) => Math.max(n, i.prepDays || 1), 1);
  if (!spot) errors.spot = 'Choose where to pick up.';
  else if (!upcomingDates(hours, spot.id, 60, 60, new Date(), notice).includes(date)) {
    errors.date = notice > 1 ? `Something in your order needs ${notice} days' notice. Choose a later day.` : 'Choose one of the listed pickup days.';
  }

  // Pickup time, when the bakery has time slots switched on.
  let time = '';
  if (spot && !errors.date) {
    const slots = pickupSlots(hours, spot.id, date);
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
    status: 'new',
    payment: 'Pay at pickup',
    customer: { name, phone },
    pickup: {
      spot: spot.id,
      place: spot.label,
      address: spot.market ? spot.market.address : hours.kitchen.address,
      date,
      dateLabel: prettyDate(date),
      window: spotWindow(hours, spot.id, date),
      ...(time ? { time, timeLabel: fmtTime(time) } : {})
    },
    items,
    total: items.reduce((sum, i) => sum + i.total, 0),
    notes
  };

  try {
    await createOrder(order);
  } catch (err) {
    console.error('order save failed', err);
    return res.status(500).json({ error: 'We could not take the order right now. Please call 240-994-6434.' });
  }

  return res.status(200).json(order);
}
