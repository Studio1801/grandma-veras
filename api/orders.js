import { listOrders, setOrderStatus, ORDER_STATUSES, checkPassword, readBody, sleep } from './_store.js';
import { todayYMD, addDays } from '../public/assets/core.js';

// Owner only: see orders and mark them ready, picked up or cancelled.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!checkPassword(req.headers['x-owner-password'])) {
    await sleep(600);
    return res.status(401).json({ error: 'That password did not work.' });
  }
  if (req.method === 'GET') {
    try {
      const orders = await listOrders(addDays(todayYMD(), -30));
      orders.sort((a, b) => (a.pickup.date + a.createdAt).localeCompare(b.pickup.date + b.createdAt));
      return res.status(200).json({ orders });
    } catch (err) {
      console.error('orders read failed', err);
      return res.status(500).json({ error: 'Could not load orders.' });
    }
  }
  if (req.method === 'POST') {
    const body = await readBody(req);
    const id = String(body.id || '');
    if (!/^GV-[A-Z0-9]{5}$/.test(id) || !ORDER_STATUSES.includes(body.status)) return res.status(400).json({ error: 'Unknown order or status.' });
    try {
      await setOrderStatus(id, body.status);
      return res.status(200).json({ id, status: body.status });
    } catch (err) {
      console.error('status save failed', err);
      return res.status(500).json({ error: 'Could not update the order. Try again.' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
