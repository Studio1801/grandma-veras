import { listOrders, clean } from './_store.js';
import { settleOne } from './_payments.js';
import { todayYMD, addDays } from '../public/assets/core.js';

// The thank-you page asks here whether an online order is paid yet. If Square has not told us,
// we ask Square directly, so the page never waits on the webhook.
// Answers only what the customer's own ticket shows: no phone or email.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }
  const id = clean(req.query && req.query.o, 8);
  if (!/^GV-[A-Z0-9]{5}$/.test(id)) return res.status(400).json({ error: 'Unknown order.' });
  try {
    const o = (await listOrders(addDays(todayYMD(), -2))).find(x => x.id === id);
    if (!o) return res.status(404).json({ error: 'We could not find that order.' });
    let status = o.status;
    if (status === 'awaiting') {
      try { status = await settleOne(o); } catch (err) { console.error('settle failed', err.message); }
    }
    return res.status(200).json({
      id: o.id,
      status,
      paid: o.payment === 'Paid online' && !['awaiting', 'expired'].includes(status),
      name: o.customer.name.split(' ')[0],
      pickup: { place: o.pickup.place, address: o.pickup.address, date: o.pickup.date, timeLabel: o.pickup.timeLabel || '', window: o.pickup.window || '' },
      items: o.items.map(i => ({ name: i.name, size: i.size, serve: i.serve || '', qty: i.qty, total: i.total })),
      total: o.total
    });
  } catch (err) {
    console.error('order status failed', err);
    return res.status(500).json({ error: 'Could not check the order.' });
  }
}
