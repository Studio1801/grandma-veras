// Keeps our orders in step with Square: unpaid holds, payments that arrived, and pickup states.
import { listOrders, setOrderStatus, isTestOrder, getRefunds, saveRefunds } from './_store.js';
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

// Looks over recent online orders at most once a minute per server instance: payments that arrived,
// holds that ran out, and refunds made in Square.
let lastSweep = 0;
export async function sweep(force = false) {
  if (!square.isConnected()) return 0;
  if (!force && Date.now() - lastSweep < 60000) return 0;
  lastSweep = Date.now();
  const from = addDays(todayYMD(), -7);
  const online = (await listOrders(from)).filter(o => o.square && o.square.orderId && o.square.env === square.mode());
  let changed = 0;
  for (const o of online.filter(x => x.status === 'awaiting')) {
    try { if ((await settleOne(o)) !== 'awaiting') changed++; } catch (err) { console.error('settle failed', o.id, err.message); }
  }
  try { changed += await checkRefunds(online.filter(x => x.status !== 'awaiting' && x.status !== 'expired')); }
  catch (err) { console.error('refund check failed', err.message); }
  return changed;
}

// Refunded in full → the order cancels itself and its stock opens back up.
// Refunded in part → it stays on the board with the amount noted, since the rest still has to be made.
// An order that was already picked up stays picked up either way.
export async function checkRefunds(orders) {
  if (!orders.length) return 0;
  const since = orders.map(o => o.createdAt).sort()[0];
  const found = await square.getOrdersWithRefunds(orders.map(o => o.square.orderId), since);
  const hits = orders.map(o => [o, found[o.square.orderId]]).filter(([, s]) => s && (s.refunded > 0 || s.state === 'CANCELED'));
  if (!hits.length) return 0;
  const known = await getRefunds();
  let changed = 0;
  for (const [o, s] of hits) {
    const isNew = s.refunded > 0 && (known[o.id] || {}).amount !== s.refunded;
    if (isNew) {
      known[o.id] = { amount: s.refunded, full: s.fully_refunded, seenIn: s.refundSeenIn, at: new Date().toISOString() };
      await saveRefunds(known);
    }
    const cancels = (s.fully_refunded || s.state === 'CANCELED') && (o.status === 'new' || o.status === 'ready');
    if (!isNew && !cancels) continue;
    // Saving the status also tells an open dashboard to refresh.
    const fresh = (await listOrders(addDays(todayYMD(), -45))).find(x => x.id === o.id);
    if (!fresh) continue;
    const open = fresh.status === 'new' || fresh.status === 'ready';
    await setOrderStatus(o.id, cancels && open ? 'cancelled' : fresh.status);
    if (cancels && open && o.stockTaken) await takeStock(o, 1).catch(err => console.error('stock give back failed', err.message));
    changed++;
  }
  return changed;
}

// Finds our order for a Square order id (recent orders only).
export async function findBySquareId(squareOrderId) {
  const list = await listOrders(addDays(todayYMD(), -45));
  return list.find(o => o.square && o.square.orderId === squareOrderId) || null;
}

// A payment or pickup change Square told us about. Only ever moves an order forward: an order cancelled or
// moved on in the dashboard is never pulled back.
const STEP = { expired: 0, awaiting: 0, new: 1, ready: 2, 'picked-up': 3 };
export async function applySquareState(o, { pickup = false } = {}) {
  if (o.status === 'awaiting') return settleOne(o);
  const s = await square.getOrder(o.square.orderId);
  const next = square.statusFromSquare(s);
  if (!s.paid || !(next in STEP) || !(o.status in STEP) || STEP[next] <= STEP[o.status]) return o.status;
  if (o.status !== 'expired' && !pickup) return o.status;
  await setOrderStatus(o.id, next);
  return next;
}
