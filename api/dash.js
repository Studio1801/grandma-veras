// The dashboard page, its sign in, and its approved devices (Studio 1801's standard login, unchanged, in _dash/).
// One file so they count as one function. vercel.json sends /owner, /api/me, /api/login and /api/device here.
import owner from './_dash/owner.js';
import me from './_dash/me.js';
import login from './_dash/login.js';
import device from './_dash/device.js';

const PARTS = { owner, me, login, device };
export default function handler(req, res) {
  const part = req.query && req.query.part;
  const go = typeof part === 'string' && Object.hasOwn(PARTS, part) ? PARTS[part] : null;
  if (!go) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'Not found.' }); }
  return go(req, res);
}
