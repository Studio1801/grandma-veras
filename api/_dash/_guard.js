// The lock for every private route. Nothing private is ever sent without it:
//   const guard = require('./_guard.js');
//   module.exports = guard(async (req, res, me) => { ... });
// It wants the database, an approved device and a login where the owner already chose their own. If one is missing or something breaks, the answer is no.
// "Not found" (404) always means "this device isn't approved" to the dashboard, so a private route must not answer 404 for anything else.
const db = require('./_store.js');
const login = require('./_login.js');
const device = require('./_device.js');
module.exports = go => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!db.isOn()) return device.gone(res);
  let me;
  try {
    if (!(await device.ok(req))) return device.gone(res);
    if (!login.isSet()) return res.status(503).json({ need: 'setup', error: 'The login isn’t set up yet.' });
    me = await login.isIn(req);
    if (!me) return res.status(401).json({ need: 'password', error: 'Sign in first.' });
    if (me.first) return res.status(403).json({ need: 'choose', error: 'Choose your own login first.' });
    return await go(req, res, me);
  } catch (err) { console.error(req.url && req.url.split('?')[0], err.message); if (!res.headersSent) return res.status(502).json({ error: 'That didn’t work. Try again in a minute.' }); }
};
