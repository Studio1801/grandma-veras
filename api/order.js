import { randomInt } from 'node:crypto';
import { getHours, clean, readBody } from './_store.js';
import { getMenu, createOrder } from './_data.js';
import { priceLine, pickupSpots, spotWindow, upcomingDates, prettyDate } from '../public/assets/core.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeId = () => 'GV-' + Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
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
    const priced = priceLine(String(line.key || ''), String(line.size || ''), line.qty, menu);
    if (priced) items.push(priced);
  }
  if (!items.length) errors.items = 'Pick at least one item.';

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
  if (!spot) errors.spot = 'Choose where to pick up.';
  else if (!upcomingDates(hours, spot.id, 60, 60).includes(date)) errors.date = 'Choose one of the listed pickup days.';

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
      window: spotWindow(hours, spot.id, date)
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
