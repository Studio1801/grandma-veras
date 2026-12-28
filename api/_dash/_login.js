// The dashboard login, for two people:
//   admin   Studio 1801. The username is "admin" and the password is ADMIN_PASSWORD in Vercel.
//   owner   The client. Starts with the starter username (_client.js) and OWNER_PASSWORD in Vercel. That only lets them choose their own username
//           and password, once. What they choose is kept in the database, scrambled (scrypt), so nobody can read it, us included. After that the
//           starter one stops working.
// Signing in leaves a signed cookie for 30 days. It is signed with the login it was made with, so changing a login signs out everyone who used it.
const { createHmac, scrypt, scryptSync, timingSafeEqual, createHash, randomBytes } = require('node:crypto');
const { promisify } = require('node:util');
const db = require('./_store.js');
const client = require('./_client.js');
const NAME = `${client.id}_in`, DAYS = 30, ADMIN = 'admin', FIRST = client.start, WHO = { o: 'OWNER_PASSWORD', a: 'ADMIN_PASSWORD' };

const pass = w => { const p = process.env[WHO[w]] || ''; return p.length >= 8 ? p : ''; };
const eq = (a, b) => { const h = x => createHash('sha256').update(String(x)).digest(); return timingSafeEqual(h(a), h(b)); };
const low = s => (typeof s === 'string' ? s.trim().toLowerCase().slice(0, 80) : '');
const isSet = () => Object.keys(WHO).some(w => pass(w));

// their own password, scrambled with its own salt
const slow = promisify(scrypt), mix = (p, salt) => slow(p, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 }).then(b => b.toString('base64url'));
const hide = async p => { const salt = randomBytes(16).toString('base64url'); return `${salt}.${await mix(p, salt)}`; };
const same = async (p, kept) => { const [salt, h] = kept.split('.'); return eq(await mix(p, salt), h); };

// whose login this is: 'a', 'o', or '' when it is wrong
async function right(name, p) {
  if (typeof p !== 'string' || !p || p.length > 200) return '';
  const n = low(name);
  if (n === ADMIN) return pass('a') && eq(p, pass('a')) ? 'a' : '';
  if (!pass('o')) return '';
  const own = await db.owner(), good = own ? await same(p, own.pass) : eq(p, pass('o'));
  return good && n === (own ? own.name : FIRST) ? 'o' : '';
}

const made = {};
const key = w => { const p = pass(w); if (!made[w] || made[w].p !== p) made[w] = { p, k: scryptSync(p, `${client.id}-dashboard`, 32) }; return made[w].k; };
const sign = (w, t, own) => createHmac('sha256', key(w)).update(`${w}.${t}.${w === 'o' && own ? own.pass : ''}`).digest('base64url');
// who is signed in, or null. first: the owner still has to choose their own username and password, and can't see anything until then
async function isIn(req) {
  const m = new RegExp(`(?:^|;\\s*)${NAME}=([oa])\\.(\\d+)\\.([\\w-]+)`).exec(req.headers.cookie || '');
  if (!m || !pass(m[1]) || !(Number(m[2]) > Date.now())) return null;
  const own = await db.owner();
  if (!eq(m[3], sign(m[1], m[2], own))) return null;
  return m[1] === 'a' ? { who: 'a', name: ADMIN, first: false, owner: own ? own.name : '' } : { who: 'o', name: own ? own.name : FIRST, first: !own };
}
const cookie = (v, age) => `${NAME}=${v}; Path=/api; Max-Age=${age}; HttpOnly; SameSite=Strict${process.env.VERCEL ? '; Secure' : ''}`;
const enter = (res, w, own) => { const t = Date.now() + DAYS * 864e5; res.setHeader('Set-Cookie', cookie(`${w}.${t}.${sign(w, t, own)}`, DAYS * 86400)); };
const leave = res => res.setHeader('Set-Cookie', cookie('', 0));

// what is wrong with a username and password they want, in words they can act on. '' when they are fine
const wrong = (name, p) => {
  const n = low(name);
  if (!/^[a-z0-9][a-z0-9._@-]{2,39}$/.test(n)) return ['name', 'Use 3 to 40 letters or numbers for your username, with no spaces.'];
  if (n === ADMIN) return ['name', 'That username is taken. Choose another one.'];
  if (typeof p !== 'string' || p.length < 8) return ['pass', 'Make your password at least 8 characters.'];
  if (p.length > 200) return ['pass', 'That password is too long.'];
  if (eq(p, pass('o'))) return ['pass', 'That’s the password we gave you. Choose a new one.'];
  if (p.toLowerCase() === n) return ['pass', 'Your password can’t be the same as your username.'];
  return '';
};
const ip = req => String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 60);
module.exports = { isSet, right, isIn, enter, leave, wrong, hide, same, low, ip };
