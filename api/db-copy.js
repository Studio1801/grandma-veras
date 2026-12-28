import { checkPassword, copyFromSheet, compareWithSheet } from './_store.js';
import { hasDb, overview } from './_db.js';

// Studio only. GET: what is in the database (?compare=1 also checks it against the Google Sheet). POST { op: 'copy' }: copies the live site's data from the Google Sheet into it.
// The sheet is only read, never changed, so it stays as a full backup.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if ((await checkPassword(req.headers['x-owner-password'])) !== 'studio') return res.status(401).json({ error: 'Studio only.' });
  if (!hasDb()) return res.status(503).json({ error: 'No database connected here.' });
  try {
    if (req.method === 'GET') return res.status(200).json({ ...(req.query && req.query.compare ? { checks: await compareWithSheet() } : {}), ...(await overview()) });
    if (req.method === 'POST') {
      // Once the live site runs on the database, copying the old sheet over it would undo newer changes.
      if (process.env.VERCEL_ENV === 'production') return res.status(409).json({ error: 'The live site already uses the database.' });
      const checks = await copyFromSheet();
      return res.status(200).json({ checks, ...(await overview()) });
    }
  } catch (err) { console.error('db copy failed', err); return res.status(500).json({ error: err.message }); }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
