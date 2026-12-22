// Keeps our orders in step with Square: unpaid holds, payments that arrived, and pickup states.
import { listOrders, setOrderStatus, isTestOrder } from './_store.js';
import * as square from './_square.js';
import { takeStock } from './_catalog.js';
import { todayYMD, addDays } from '../public/assets/core.js';

export const HOLD_MINUTES = 15;
const GRACE_MS = 2 * 60 * 1000; // a payment that lands just as the hold ends still counts

// An order waiting for payment holds its stock and time slot until its hold runs out.
export const isLiveHold = (o, now = Date.now()) => o.status === 'awaiting' && o.square && Date.parse(o.square.holdUntil) > now;

// Does this order use up stock and a slot?
// Test orders (placed in test mode) never use up real stock on the live site, and stay off its dashboard.
const LIVE = process.env.VERCEL_ENV === 'production';
export const isHiddenTest = o => LIVE && (o.test === true || isTestOrder(o));

export const countsTowardLimits = (o, now = Date.now()) => {
  if (isHiddenTest(o)) return false;
  if (o.status === 'cancelled' || o.status === 'expired') return false;
  if (o.status === 'awaiting') return isLiveHold(o, now);
  return true;
};

// Orders that are unpaid, or not yet confirmed as paid, are not shown on the dashboard.
export const isVisible = o => o.status !== 'awaiting' && o.status !== 'expired' && !isHiddenTest(o);

// Squares one waiting order with Square: paid → New; hold over and still unpaid → Expired (link deleted).
export async function settleOne(o, now = Date.now()) {
  if (o.status !== 'awaiting' || !o.square || !o.square.orderId) return o.status;
  const s = await square.getOrder(o.square.orderId);
  if (s.paid) {
    const next = square.statusFromSquare(s) === 'awaiting' ? 'new' : square.statusFromSquare(s);
    await setOrderStatus(o.id, next);
    return next;
  }
  if (Date.parse(o.square.holdUntil) + GRACE_MS < now) {
    await square.deletePaymentLink(o.square.linkId);
    // Ask once more: a payment may have landed while the link was being removed.
    const again = await square.getOrder(o.square.orderId);
    const next = again.paid ? 'new' : 'expired';
    await setOrderStatus(o.id, next);
    if (next === 'expired' && o.stockTaken) await takeStock(o, 1).catch(err => console.error('stock give back failed', err.message));
    return next;
  }
  return 'awaiting';
}

// Looks over recent waiting orders at most once a minute per server instance.
let lastSweep = 0;
export async function sweep(force = false) {
  if (!square.isConnected()) return 0;
  if (!force && Date.now() - lastSweep < 60000) return 0;
  lastSweep = Date.now();
  const waiting = (await listOrders(addDays(todayYMD(), -2))).filter(o => o.status === 'awaiting' && o.square);
  let changed = 0;
  for (const o of waiting) {
    try { if ((await settleOne(o)) !== 'awaiting') changed++; } catch (err) { console.error('settle failed', o.id, err.message); }
  }
  return changed;
}

// Finds our order for a Square order id (recent orders only).
export async function findBySquareId(squareOrderId) {
  const list = await listOrders(addDays(todayYMD(), -45));
  return list.find(o => o.square && o.square.orderId === squareOrderId) || null;
}

// Applies Square's current state to our order, without ever moving it backwards to unpaid.
export async function applySquareState(o) {
  const s = await square.getOrder(o.square.orderId);
  let next = square.statusFromSquare(s);
  if (next === 'awaiting') return o.status;
  if (o.status === 'expired' && !s.paid) return o.status;
  if (next !== o.status) await setOrderStatus(o.id, next);
  return next;
}
