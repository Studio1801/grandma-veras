import { addRating, listRatings, getReviewSettings, saveReviewSettings, requireOwner, checkPassword, readBody, clean } from './_store.js';

const PLACE_ID = 'ChIJ6VCkPXbNt4kRowiu03PpEuM'; // Google listing "Vera's Bakery GVB", 416 N Stonestreet Ave, Rockville

// GET ?o=GV-XXXXX           the rating page: the Google link, and whether this order was already rated
// GET ?all=1 (owner)        every rating, for the dashboard's Reviews tab
// POST { o, stars, note }   a customer's rating
// POST { op: 'settings', link } (owner)  the Google link shown after rating
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      if (req.query && req.query.all) {
        if (!(await checkPassword(req.headers['x-owner-password']))) return res.status(401).json({ error: 'That password did not work.' });
        return res.status(200).json({ ratings: await listRatings() });
      }
      const id = clean(req.query && req.query.o, 20);
      const [settings, all] = await Promise.all([getReviewSettings(), /^GV-[A-Z0-9]{5}$/.test(id) ? listRatings() : []]);
      const rated = all.find(r => r.id === id) || null;
      return res.status(200).json({ link: settings.link || PLACE_ID, rated });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (body.op === 'settings') {
        if (!(await requireOwner(req, res))) return;
        const link = clean(body.link, 300);
        await saveReviewSettings({ link });
        return res.status(200).json({ ok: true });
      }
      const id = clean(body.o, 20);
      const stars = Number.parseInt(body.stars, 10);
      if (!(stars >= 1 && stars <= 5)) return res.status(400).json({ error: 'Tap a star first.' });
      if (!/^GV-[A-Z0-9]{5}$/.test(id)) return res.status(400).json({ error: 'This link is not complete. Please ask the bakery for a new one.' });
      await addRating(id, { stars, note: clean(body.note, 600), at: new Date().toISOString() });
      return res.status(200).json({ ok: true });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('review failed', err);
    return res.status(500).json({ error: 'Could not send right now. Please try again in a minute.' });
  }
}
