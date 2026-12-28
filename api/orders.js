import { ORDER_STATUSES, readBody, ordersVersion } from './_store.js';
import { requireOwner } from './_private.js';
import { getOrders, updateOrderStatus, removeOrder } from './_data.js';
import { todayYMD, addDays } from '../public/assets/core.js';

// Owner only: see orders, change their status, or delete one for good.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireOwner(req, res))) return;
  if (req.method === 'GET') {
    try {
      // The dashboard checks often; when nothing changed it gets a tiny answer.
      const v = await ordersVersion();
      if (req.query && req.query.v && Number(req.query.v) === v) return res.status(200).json({ same: true, v });
      const orders = await getOrders(addDays(todayYMD(), -30));
      orders.sort((a, b) => (a.pickup.date + a.createdAt).localeCompare(b.pickup.date + b.createdAt));
      return res.status(200).json({ orders, v });
    } catch (err) {
      console.error('orders read failed', err);
      return res.status(500).json({ error: 'Could not load orders.' });
    }
  }
  if (req.method === 'POST') {
    const body = await readBody(req);
    const id = String(body.id || '');
    if (!/^GV-[A-Z0-9]{5}$/.test(id)) return res.status(400).json({ error: 'Unknown order.' });
    try {
      if (body.action === 'delete') {
        await removeOrder(id);
        return res.status(200).json({ id, deleted: true });
      }
      if (!ORDER_STATUSES.includes(body.status)) return res.status(400).json({ error: 'Unknown status.' });
      await updateOrderStatus(id, body.status);
      return res.status(200).json({ id, status: body.status });
    } catch (err) {
      console.error('order update failed', err);
      return res.status(500).json({ error: 'Could not update the order. Try again.' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
