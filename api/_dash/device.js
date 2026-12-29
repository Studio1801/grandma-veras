// POST   /api/device { invite }     let this device in: our code (the same for everybody, never runs out), or DEVICE_KEY from Vercel
// GET    /api/device                 admin only: approved devices, the link and the code
// PUT    /api/device { name }        admin only: make an invite. The code is shown once and never kept
// DELETE /api/device { id | invite } admin only: remove a device or cancel an invite. It stops working right away
const db = require('./_store.js');
const login = require('./_login.js');
const device = require('./_device.js');
const client = require('./_client.js');
const DAYS = 7;
// the test site sits behind Vercel's own sign-in. This goes into the link so nobody ever sees that
const share = () => (/^[\w-]{10,80}$/.test(process.env.PREVIEW_SHARE || '') ? process.env.PREVIEW_SHARE : '');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!db.isOn()) return device.gone(res);
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const here = await device.ok(req);
    if (req.method === 'POST') {
      if (here) return res.status(200).json({ ok: true }); // already in: the invite isn't used up
      const s = typeof b.invite === 'string' ? b.invite.trim().slice(0, 200) : '', c = device.code();
      if (device.isTeam(s)) {
        await db.addDevice(device.scramble(c), 'Opened with the code');
        device.keep(res, c);
        return res.status(200).json({ ok: true });
      }
      if (s && await db.useInvite(device.scramble(s), device.scramble(c), DAYS)) { device.keep(res, c); return res.status(200).json({ ok: true }); }
      const ip = login.ip(req), n = await db.tries(ip, 'dev');
      if (n.mine >= 8 || n.all >= 60) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes, then try again.' });
      if (!device.isKey(s)) { await db.missed(ip, 'dev'); return res.status(401).json({ error: 'That code isn’t right. Check it and try again. ' + client.help + ' if you need it.' }); }
      await db.addDevice(device.scramble(c), 'Studio 1801 (backup key)');
      device.keep(res, c);
      return res.status(200).json({ ok: true });
    }
    const me = here && await login.isIn(req);
    if (!me || me.who !== 'a') return device.gone(res);
    if (req.method === 'GET') {
      const l = await db.devices(DAYS);
      return res.status(200).json({ devices: l.devices.map(d => ({ ...d, here: d.id === here.id })), invites: l.invites, team: device.team(), share: share() });
    }
    if (req.method === 'PUT') {
      const name = String(b.name == null ? '' : b.name).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!name) return res.status(400).json({ error: 'Say whose device it is.' });
      const c = device.code();
      await db.addInvite(device.scramble(c), name);
      return res.status(200).json({ ok: true, name, code: c, days: DAYS });
    }
    if (req.method === 'DELETE') {
      if (String(b.id || '') === here.id) return res.status(400).json({ error: 'You’re using this device. Remove it from another one.' });
      if (/^\d{1,18}$/.test(String(b.id || ''))) await db.dropDevice(String(b.id));
      else if (/^\d{1,18}$/.test(String(b.invite || ''))) await db.dropInvite(String(b.invite));
      else return res.status(400).json({ error: 'Choose a device.' });
      return res.status(200).json({ ok: true });
    }
    return device.gone(res);
  } catch (err) { console.error('device', err.message); return res.status(502).json({ error: 'That didn’t work. Try again in a minute.' }); }
};
