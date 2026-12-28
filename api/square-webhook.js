import * as square from './_square.js';
import { findBySquareId, applySquareState, sweep } from './_payments.js';
import { pullFromSquare } from './_catalog.js';

// Square calls this when a payment, order, pickup state or refund changes.
// We trust nothing in the message itself: after checking its signature we take only the Square order id,
// then read that order from Square and set our order to match.
async function rawBody(req) {
  if (typeof req.rawBody === 'string') return req.rawBody;
  let raw = '';
  for await (const c of req) raw += c;
  return raw;
}

function squareOrderIdOf(event) {
  const obj = (event && event.data && event.data.object) || {};
  return (obj.payment && obj.payment.order_id)
    || (obj.order_updated && obj.order_updated.order_id)
    || (obj.order_fulfillment_updated && obj.order_fulfillment_updated.order_id)
    || (obj.order_created && obj.order_created.order_id)
    || (event && event.data && event.data.type === 'order' && event.data.id)
    || '';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const raw = await rawBody(req);
  const url = process.env.SQUARE_WEBHOOK_URL || `https://${req.headers['x-forwarded-host'] || req.headers.host}/api/square-webhook`;
  if (!square.webhookIsGenuine(req.headers['x-square-hmacsha256-signature'], raw, url)) {
    return res.status(401).json({ error: 'Signature did not match.' });
  }
  let event;
  try { event = JSON.parse(raw); } catch { return res.status(400).json({ error: 'Bad body' }); }
  // Item list changed in Square (name, price, sold out) or stock changed: bring it onto the menu.
  if (event && /^(catalog\.version\.updated|inventory\.count\.updated)$/.test(event.type || '')) {
    try { return res.status(200).json({ ok: true, menu: await pullFromSquare() }); }
    catch (err) { console.error('menu pull failed', err); return res.status(500).json({ error: 'Try again' }); }
  }
  // A refund carries the id of its own refund order, not the order it belongs to, so look over the recent orders instead.
  if (event && /^refund\./.test(event.type || '')) {
    try { return res.status(200).json({ ok: true, changed: await sweep(true) }); }
    catch (err) { console.error('refund check failed', err); return res.status(500).json({ error: 'Try again' }); }
  }
  const id = squareOrderIdOf(event);
  if (!id) return res.status(200).json({ ok: true, ignored: true });
  try {
    const o = await findBySquareId(id);
    if (!o) return res.status(200).json({ ok: true, unknown: true }); // a sale made in his shop, not on the website
    const status = await applySquareState(o, { pickup: event.type === 'order.fulfillment.updated' });
    return res.status(200).json({ ok: true, id: o.id, status });
  } catch (err) {
    console.error('webhook failed', err);
    return res.status(500).json({ error: 'Try again' }); // Square retries
  }
}
