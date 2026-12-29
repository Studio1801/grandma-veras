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

// the one code for everybody, like K7MP-4XQT: always the same, never runs out, made from DEVICE_KEY so it isn't kept anywhere.
// A new DEVICE_KEY makes a new code. Capitals, spaces and dashes don't matter when typing it, and there is no 0, O, 1, I or L to mix up
const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', plain = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const team = () => { const k = process.env.DEVICE_KEY || ''; if (k.length < 20) return ''; const b = createHmac('sha256', k).update(`${NAME}-code`).digest(); let c = ''; for (let i = 0; i < 8; i++) c += ABC[b.readUInt16BE(i * 2) % ABC.length]; return `${c.slice(0, 4)}-${c.slice(4)}`; };
const isTeam = s => { const c = team(); return !!c && timingSafeEqual(createHash('sha256').update(plain(c)).digest(), createHash('sha256').update(plain(s)).digest()); };

const gone = res => { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'Not found.' }); };
module.exports = { ok, keep, renew, isKey, team, isTeam, scramble, code, gone, has: req => !!mine(req) };
