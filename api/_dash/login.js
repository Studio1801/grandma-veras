// POST   /api/login { username, password }         sign in to the dashboard
// PUT    /api/login { username, password, now }    the client chooses their own login. The first time nothing else is needed. Later they give the password they have now
// PATCH  /api/login                                 admin only: the client goes back to the starter login, for when they forget theirs
// DELETE /api/login                                 sign out
// All but signing out need an approved device (_device.js). Without one there is nothing here to guess at.
const db = require('./_store.js');
const login = require('./_login.js');
const device = require('./_device.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const no = (code, error, at) => res.status(code).json({ error, at });
  if (req.method === 'DELETE') { login.leave(res); return res.status(200).json({ ok: true }); }
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) { res.setHeader('Allow', 'POST, PUT, PATCH, DELETE'); return no(405, 'Use POST.'); }
  if (!db.isOn()) return device.gone(res);
  const ip = login.ip(req);
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const slow = async () => { const n = await db.tries(ip); return n.mine >= 8 || n.all >= 60; }, WAIT = 'Too many tries. Wait 15 minutes, then try again.';
  try {
    if (!(await device.ok(req))) return device.gone(res);
    if (!login.isSet()) return no(503, 'The password isn’t set up yet.');
    if (req.method === 'POST') {
      if (await slow()) return no(429, WAIT);
      const who = await login.right(b.username, b.password);
      if (!who) { await db.missed(ip); return no(401, 'That username or password isn’t right. Try again.'); }
      await db.forgive(ip);
      const own = await db.owner();
      login.enter(res, who, own);
      return res.status(200).json({ ok: true, first: who === 'o' && !own });
    }
    const me = await login.isIn(req);
    if (!me) return no(401, 'Sign in first.');
    if (req.method === 'PATCH') {
      if (me.who !== 'a') return no(403, 'Only Studio 1801 can do this.');
      await db.ownerClear();
      return res.status(200).json({ ok: true });
    }
    if (me.who !== 'o') return no(403, 'The admin password is changed in Vercel.');
    if (!me.first) {
      if (await slow()) return no(429, WAIT);
      if (typeof b.now !== 'string' || !(await login.right(me.name, b.now))) { await db.missed(ip); return no(401, 'That isn’t the password you have now.', 'now'); }
    }
    const bad = login.wrong(b.username, b.password);
    if (bad) return no(400, bad[1], bad[0]);
    const own = { name: login.low(b.username), pass: await login.hide(b.password) };
    if (!(await db.ownerSet(own, me.first))) return no(409, 'Someone already chose this login. Refresh the page and sign in.');
    login.enter(res, 'o', own);
    return res.status(200).json({ ok: true });
  } catch (err) { console.error('login', err.message); return no(502, 'That didn’t work. Try again in a minute.'); }
};
