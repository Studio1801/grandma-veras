// Approved devices. The dashboard only exists for phones and computers we let in. Everyone else gets "Page not found",
// before any sign-in box. The username and password (_login.js) still come after this: a device alone opens nothing.
//   An approved device keeps a long random code in a cookie. The database only holds a scrambled copy, so the table can't be used to get in.
//   If the database is missing or a setting is wrong, the answer is always no.
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const db = require('./_store.js');
const NAME = `${require('./_client.js').id}_dev`, DAYS = 400;

const scramble = s => createHash('sha256').update(String(s)).digest('base64url');
const code = () => randomBytes(32).toString('base64url');
const mine = req => { const m = new RegExp(`(?:^|;\\s*)${NAME}=([\\w-]{43})(?:;|$)`).exec(req.headers.cookie || ''); return m ? m[1] : ''; };

// the approved device this request comes from, or null
async function ok(req) {
  const c = mine(req);
  return c && db.isOn() ? db.device(scramble(c)) : null;
}
// Lax, not Strict: people open the dashboard from a link in a text or an email. The login cookie stays Strict
const keep = (res, c) => { const v = `${NAME}=${c}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; SameSite=Lax${process.env.VERCEL ? '; Secure' : ''}`, had = res.getHeader && res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', had ? [].concat(had, v) : v); };
// each visit starts the 400 days again, so a device in use doesn't run out
const renew = (req, res) => keep(res, mine(req));

// our way back in when no device is approved: DEVICE_KEY in Vercel, 20 characters or more. Shorter ones are ignored
const isKey = s => { const k = process.env.DEVICE_KEY || ''; return k.length >= 20 && timingSafeEqual(createHash('sha256').update(k).digest(), createHash('sha256').update(String(s)).digest()); };

// the one link for everybody: always the same, never runs out, made from DEVICE_KEY so it isn't kept anywhere. A new DEVICE_KEY turns the old link off
const link = () => { const k = process.env.DEVICE_KEY || ''; return k.length >= 20 ? createHmac('sha256', k).update(`${NAME}-link`).digest('base64url') : ''; };
const isLink = s => { const l = link(); return !!l && timingSafeEqual(createHash('sha256').update(l).digest(), createHash('sha256').update(String(s)).digest()); };

const gone = res => { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'Not found.' }); };
module.exports = { ok, keep, renew, isKey, link, isLink, scramble, code, gone, has: req => !!mine(req) };
