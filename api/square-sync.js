import { requireOwner, readBody, getContent } from './_store.js';
import * as square from './_square.js';
import { pushMenu, squareChanges } from './_catalog.js';

// Owner only. GET: how Square's item list compares with the dashboard menu.
// POST { op: 'push' }: send the live menu's names and prices to Square now.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireOwner(req, res))) return;
  if (!square.isConnected() || square.mode() === 'mock') return res.status(200).json({ connected: false, changes: [] });
  try {
    if (req.method === 'GET') return res.status(200).json(await squareChanges((await getContent()).menu));
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (body.op !== 'push') return res.status(400).json({ error: 'Unknown action.' });
      const done = await pushMenu((await getContent()).menu);
      return res.status(200).json({ ...done, ...(await squareChanges((await getContent()).menu)) });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('square sync failed', err.message);
    return res.status(502).json({ error: 'Could not reach Square. Try again in a minute.', ...(process.env.VERCEL_ENV !== 'production' ? { detail: err.message } : {}) });
  }
}
