import { createHmac, createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { checkPassword, getSquareAuth, saveSquareAuth } from './_store.js';

// The link the owner taps to connect his own Square account (Square's OAuth "code flow").
//   /connect-square?k=...      a page that says what we ask for, with a button to Square
//   ...&go=1                   sends him to Square's sign-in and Allow page
//   ?code=...&state=...        Square sends him back here; we trade the code for access and store it encrypted
// Studio only (x-owner-password): ?op=link makes the link, ?op=status, ?op=setup reads his setup. Nothing here writes to Square.
//
// Settings: SQUARE_APP_ID, SQUARE_APP_SECRET (secret), SQUARE_APP_ENV (production unless set to sandbox).
// Redirect URL to register in Square Developer > OAuth: https://<this site>/api/square-connect
const ID = () => process.env.SQUARE_APP_ID || '';
const SECRET = () => process.env.SQUARE_APP_SECRET || '';
const BASE = () => (process.env.SQUARE_APP_ENV === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com');
const VERSION = '2025-10-16';
// No ITEMS_WRITE or INVENTORY_WRITE: his items, stock and settings cannot be changed with this access.
const SCOPES = ['ITEMS_READ', 'ORDERS_READ', 'INVENTORY_READ', 'MERCHANT_PROFILE_READ', 'ORDERS_WRITE', 'PAYMENTS_WRITE'];
const LINK_DAYS = 7, RENEW_MS = 7 * 86400000;

const sign = s => createHmac('sha256', SECRET()).update(s).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const signed = (kind, body) => `${body}.${sign(`${kind}:${body}`)}`;
function opened(kind, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !same(sig, sign(`${kind}:${body}`))) return null;
  return Number(body.split('-')[0]) > Date.now() ? body : null;
}
const key = () => createHash('sha256').update(`square-auth:${SECRET()}`).digest();
function lock(text) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv);
  const out = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]).toString('base64');
}
function unlock(b64) {
  const b = Buffer.from(b64, 'base64'), d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

async function square(method, path, { token, body } = {}) {
  const r = await fetch(BASE() + path, { method, headers: { 'Square-Version': VERSION, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Square ${path.split('?')[0]}: ${(data.errors || []).map(e => [e.code, e.detail].filter(Boolean).join(' ')).join(', ') || data.message || data.error || r.status}`);
  return data;
}
const record = (t, old = {}) => ({ ...old, merchantId: t.merchant_id, expiresAt: t.expires_at, renewedAt: new Date().toISOString(), access: lock(t.access_token), refresh: t.refresh_token ? lock(t.refresh_token) : old.refresh });

// The owner's access token, renewed weekly (Square's lasts 30 days).
export async function ownerAccess() {
  const a = await getSquareAuth();
  if (!a) return null;
  if (Date.now() - Date.parse(a.renewedAt) < RENEW_MS) return unlock(a.access);
  const t = await square('POST', '/oauth2/token', { body: { client_id: ID(), client_secret: SECRET(), grant_type: 'refresh_token', refresh_token: unlock(a.refresh) } });
  await saveSquareAuth(record(t, a));
  return t.access_token;
}

async function setup(token) {
  const { locations = [] } = await square('GET', '/v2/locations', { token });
  const objects = [];
  let cursor = '';
  do {
    const p = await square('GET', `/v2/catalog/list?types=ITEM,CATEGORY,MODIFIER_LIST,TAX,DISCOUNT${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { token });
    objects.push(...(p.objects || []));
    cursor = p.cursor || '';
  } while (cursor);
  return { locations, objects };
}

const page = (title, text, button = '') => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><link rel="icon" href="/favicon-64.png"><style>body{margin:0;background:#ece7db;color:#23241f;font:18px/1.55 Georgia,serif}main{max-width:460px;margin:0 auto;padding:12vh 24px 48px}img{width:96px;height:auto}h1{font-size:32px;line-height:1.2;margin:20px 0 12px}ul{padding-left:20px}li{margin:6px 0}a.go{display:inline-block;margin-top:18px;background:#34493c;color:#fff;text-decoration:none;padding:14px 26px;border-radius:28px;font-weight:bold}a.go:focus-visible{outline:3px solid #8a2f22;outline-offset:3px}</style></head><body><main><img src="/logo.png" alt="Grandma Vera's Bakery"><h1>${title}</h1>${text}${button}</main></body></html>`;
function html(res, code, body) { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Referrer-Policy', 'no-referrer'); res.end(body); }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }
  const q = req.query || {};

  if (q.op) {
    if ((await checkPassword(req.headers['x-owner-password'])) !== 'studio') return res.status(401).json({ error: 'Studio only.' });
    if (!ID() || !SECRET()) return res.status(503).json({ error: 'Add SQUARE_APP_ID and SQUARE_APP_SECRET in Vercel, then deploy again.' });
    try {
      if (q.op === 'link') return res.status(200).json({ path: `/connect-square?k=${signed('invite', `${Date.now() + LINK_DAYS * 86400000}-${randomBytes(6).toString('hex')}`)}`, days: LINK_DAYS });
      const a = await getSquareAuth();
      if (q.op === 'status') return res.status(200).json(a ? { connected: true, merchantId: a.merchantId, connectedAt: a.connectedAt, renewedAt: a.renewedAt, expiresAt: a.expiresAt } : { connected: false });
      if (q.op === 'setup') return a ? res.status(200).json(await setup(await ownerAccess())) : res.status(409).json({ error: 'Square is not connected yet.' });
    } catch (err) { console.error('square connect', err.message); return res.status(502).json({ error: err.message }); }
    return res.status(400).json({ error: 'Unknown op.' });
  }

  if (!ID() || !SECRET()) return html(res, 503, page('Not ready yet', '<p>This link is not switched on yet. Please try again later.</p>'));

  // Back from Square
  if (q.state || q.code || q.error) {
    const cookie = (/(?:^|;\s*)gv_sq=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
    res.setHeader('Set-Cookie', 'gv_sq=; Path=/api/square-connect; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
    if (!cookie || !same(cookie, q.state || '') || !opened('state', q.state)) return html(res, 400, page('Please start again', '<p>That took too long or opened in a different browser. Tap the link in your text again.</p>'));
    if (q.error || !q.code) return html(res, 200, page('Not connected', '<p>You did not tap Allow, so nothing was connected. Tap the link in your text again if you change your mind.</p>'));
    try {
      const t = await square('POST', '/oauth2/token', { body: { client_id: ID(), client_secret: SECRET(), code: String(q.code), grant_type: 'authorization_code' } });
      const old = await getSquareAuth();
      if (old && old.merchantId !== t.merchant_id) return html(res, 409, page('A different Square account', '<p>This website is already connected to another Square account. Please text Kevin.</p>'));
      await saveSquareAuth(record(t, { connectedAt: new Date().toISOString() }));
      return html(res, 200, page('Your Square is connected', '<p>You are all set and can close this page.</p>'));
    } catch (err) {
      console.error('square connect', err.message);
      return html(res, 502, page('That did not work', '<p>Square did not finish connecting. Tap the link in your text again.</p>'));
    }
  }

  if (!opened('invite', q.k)) return html(res, 403, page('This link has expired', '<p>Please ask Kevin for a new one.</p>'));
  if (!q.go) return html(res, 200, page('Connect your Square', '<p>You will sign in on Square\'s own page and tap Allow. We never see your password.</p><p>This lets your website:</p><ul><li>See your items, prices, stock, orders and locations</li><li>Add online orders and take payment for them</li></ul><p>It cannot change your items, stock or settings. You can disconnect any time in your Square Dashboard.</p>', `<a class="go" href="/api/square-connect?k=${encodeURIComponent(q.k)}&amp;go=1">Continue to Square</a>`));
  const state = signed('state', `${Date.now() + 15 * 60000}-${randomBytes(18).toString('hex')}`);
  res.setHeader('Set-Cookie', `gv_sq=${state}; Path=/api/square-connect; Max-Age=900; HttpOnly; Secure; SameSite=Lax`);
  res.statusCode = 302;
  res.setHeader('Location', `${BASE()}/oauth2/authorize?client_id=${encodeURIComponent(ID())}&scope=${SCOPES.join('+')}&session=false&state=${encodeURIComponent(state)}`);
  res.end();
}
