import { getHours, saveHours, checkPassword, clean, readBody, sleep } from './_store.js';
import { DAYS, isValidHours } from '../public/assets/core.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    try {
      return res.status(200).json(await getHours());
    } catch (err) {
      console.error('hours read failed', err);
      return res.status(500).json({ error: 'Could not load hours.' });
    }
  }

  if (req.method === 'POST') {
    if (!checkPassword(req.headers['x-owner-password'])) {
      await sleep(600);
      return res.status(401).json({ error: 'That password did not work.' });
    }
    const body = await readBody(req);
    const data = {
      kitchen: {
        name: clean(body.kitchen && body.kitchen.name, 60) || 'Our kitchen',
        address: clean(body.kitchen && body.kitchen.address, 120),
        days: {}
      },
      markets: [],
      notice: clean(body.notice, 240),
      updatedAt: new Date().toISOString()
    };
    for (const k of DAYS) {
      const d = (body.kitchen && body.kitchen.days && body.kitchen.days[k]) || {};
      data.kitchen.days[k] = { open: Boolean(d.open), from: clean(d.from, 5), to: clean(d.to, 5) };
    }
    const seen = new Set();
    for (const m of Array.isArray(body.markets) ? body.markets.slice(0, 8) : []) {
      let id = clean(m.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'market';
      while (seen.has(id) || id === 'kitchen') id = `${id}-2`;
      seen.add(id);
      data.markets.push({
        id,
        name: clean(m.name, 80),
        day: clean(m.day, 3),
        from: clean(m.from, 5),
        to: clean(m.to, 5),
        place: clean(m.place, 80),
        address: clean(m.address, 120),
        note: clean(m.note, 200),
        confirmed: Boolean(m.confirmed)
      });
    }
    if (!isValidHours(data)) return res.status(400).json({ error: 'Something in the form is missing. Check each market has a name, day and times.' });
    try {
      await saveHours(data);
      return res.status(200).json(data);
    } catch (err) {
      console.error('hours save failed', err);
      return res.status(500).json({ error: 'Could not save right now. Try again in a minute.' });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
