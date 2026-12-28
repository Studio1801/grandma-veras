import { ORDER_STATUSES, readBody, ordersVersion, getRefunds } from './_store.js';
import { requireOwner } from './_private.js';
import { getOrders, updateOrderStatus, removeOrder } from './_data.js';
import { todayYMD, addDays } from '../public/assets/core.js';
import * as square from './_square.js';
import { sweep, isVisible } from './_payments.js';
import { listOrders } from './_store.js';
import { takeStock } from './_catalog.js';

// Owner only: see orders, change their status, or delete one for good.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireOwner(req, res))) return;
  if (req.method === 'GET') {
    try {
      // Online orders waiting on payment are settled with Square about once a minute.
      await sweep().catch(err => console.error('sweep failed', err.message));
      // The dashboard checks often; when nothing changed it gets a tiny answer.
      const v = await ordersVersion();
      if (req.query && req.query.v && Number(req.query.v) === v) return res.status(200).json({ same: true, v });
      const orders = (await getOrders(addDays(todayYMD(), -30))).filter(isVisible);
      orders.sort((a, b) => (a.pickup.date + a.createdAt).localeCompare(b.pickup.date + b.createdAt));
      if (square.isConnected() && orders.some(o => o.square)) {
        const refunds = await getRefunds();
        for (const o of orders) if (refunds[o.id]) o.refund = { amount: refunds[o.id].amount, full: refunds[o.id].full };
      }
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
      const before = (await listOrders(addDays(todayYMD(), -45))).find(x => x.id === id);
      await updateOrderStatus(id, body.status);
      // Same-day orders that took stock: cancelling gives it back, restoring takes it again.
      if (before && before.stockTaken) {
        const was = before.status !== 'cancelled' && before.status !== 'expired';
        const now = body.status !== 'cancelled';
        if (was !== now) await takeStock(before, now ? -1 : 1).catch(err => console.error('stock change failed', err.message));
      }
      // Paid online orders: Ready and Picked up show in his Square app too.
      let squareNote = '';
      if (square.isConnected() && ['ready', 'picked-up'].includes(body.status)) {
        const o = (await listOrders(addDays(todayYMD(), -45))).find(x => x.id === id);
        if (o && o.square && o.square.orderId) {
          try { await square.setPickupState(o.square.orderId, body.status); }
          catch (err) { console.error('square status failed', err.message); squareNote = 'Saved here, but Square did not update. Mark it in Square too.'; }
        }
      }
      return res.status(200).json({ id, status: body.status, ...(squareNote ? { squareNote } : {}) });
    } catch (err) {
      console.error('order update failed', err);
      return res.status(500).json({ error: 'Could not update the order. Try again.' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
