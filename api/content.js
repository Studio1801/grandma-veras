import { pushSoldOut, pushOnHand } from './_catalog.js';
import { getContent, getDraftContent, saveDraftContent, setSoldOut, setOnHand, setStock, setItemTimes, draftStatus, readBody, clean } from './_store.js';
import { requireOwner } from './_private.js';
import { cleanContent } from '../public/assets/core.js';

// GET: the live content for the website.
// GET ?draft=1 (owner): the draft if there is one, otherwise the live content, plus draft status.
// POST (owner): { op: 'save', content } saves to the draft. { op: 'soldout', id, hidden } changes the live menu right away.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    try {
      if (req.query && req.query.draft) {
        if (!(await requireOwner(req, res))) return;
        const [draft, live, status] = await Promise.all([getDraftContent(), getContent(), draftStatus()]);
        return res.status(200).json({ content: draft || live, status });
      }
      return res.status(200).json(await getContent());
    } catch (err) {
      console.error('content read failed', err);
      return res.status(500).json({ error: 'Could not load content.' });
    }
  }
  if (req.method === 'POST') {
    if (!(await requireOwner(req, res))) return;
    const body = await readBody(req);
    try {
      if (body.op === 'soldout') {
        const live = await setSoldOut(clean(body.id, 60), Boolean(body.hidden));
        if (!live) return res.status(409).json({ error: 'That item is not on the menu.' });
        let squareNote;
        try { await pushSoldOut((await getContent()).menu, clean(body.id, 60)); }
        catch (err) { console.error('square sold out failed', err); squareNote = 'Saved here, but Square did not update. Mark it in Square too.' + (process.env.VERCEL_ENV === 'production' ? '' : ` (${err.message})`); }
        return res.status(200).json({ ok: true, status: await draftStatus(), squareNote });
      }
      if (body.op === 'onhand') {
        // In stock right now for one size; Square gets the same count. null = stop counting.
        const v = body.value === null || body.value === '' ? null : Number.parseInt(body.value, 10);
        if (v !== null && !(v >= 0 && v <= 9999)) return res.status(400).json({ error: 'Use a number from 0 to 9999.' });
        const id = clean(body.id, 60), sizeId = clean(body.sizeId, 40);
        if (!(await setOnHand(id, sizeId, v))) return res.status(409).json({ error: 'That item is not on the menu.' });
        let squareNote;
        try { await pushOnHand((await getContent()).menu, id, sizeId); }
        catch (err) { console.error('square stock failed', err); squareNote = 'Saved here, but Square did not update. Change it in Square too.' + (process.env.VERCEL_ENV === 'production' ? '' : ` (${err.message})`); }
        return res.status(200).json({ ok: true, status: await draftStatus(), squareNote });
      }
      if (body.op === 'times') {
        const date = body.date ? clean(body.date, 10) : '';
        const t = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'That date is not valid.' });
        let win = null;
        if (body.from || body.to) {
          if (!t.test(body.from) || !t.test(body.to) || body.from >= body.to) return res.status(400).json({ error: 'The end time needs to be after the start time.' });
          win = { from: body.from, to: body.to };
        }
        const ok = await setItemTimes(clean(body.id, 60), date, win);
        if (!ok) return res.status(409).json({ error: 'That item is not on the menu.' });
        return res.status(200).json({ ok: true, status: await draftStatus() });
      }
      if (body.op === 'stock') {
        const date = body.date ? clean(body.date, 10) : '';
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'That date is not valid.' });
        const n = body.value === null || body.value === '' || body.value === undefined ? null : Number.parseInt(body.value, 10);
        if (n !== null && !(n >= 0 && n <= 999)) return res.status(400).json({ error: 'Use a number from 0 to 999.' });
        const ok = await setStock(clean(body.id, 60), date, date ? n : (n || null));
        if (!ok) return res.status(409).json({ error: 'That item is not on the menu.' });
        return res.status(200).json({ ok: true, status: await draftStatus() });
      }
      const data = cleanContent(body.content || body);
      if (!data.menu.some(g => g.items.length)) return res.status(400).json({ error: 'The menu needs at least one item.' });
      await saveDraftContent(data);
      return res.status(200).json({ content: data, status: await draftStatus() });
    } catch (err) {
      console.error('content save failed', err);
      return res.status(500).json({ error: 'Could not save right now. Try again in a minute.' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
