import { draftStatus, publishDrafts, discardDrafts, readBody, getContent } from './_store.js';
import * as square from './_square.js';
import { pushMenu } from './_catalog.js';
import { requireOwner } from './_private.js';

// Owner only. GET: is there a draft? POST { action: 'publish' } puts the draft live. POST { action: 'discard' } throws it away.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireOwner(req, res))) return;
  try {
    if (req.method === 'GET') return res.status(200).json(await draftStatus());
    if (req.method === 'POST') {
      const { action } = await readBody(req);
      if (action === 'publish') {
        const done = await publishDrafts();
        // The dashboard is the master for names and prices: publishing sends them to Square too.
        let squareNote = '';
        if (done.content && square.isConnected() && square.mode() !== 'mock') {
          try { await pushMenu((await getContent()).menu); }
          catch (err) { console.error('square push failed', err.message); squareNote = 'Published. Square did not update, so prices there may be old. Try "Send to Square" in the Menu tab.'; }
        }
        return res.status(200).json({ ...done, status: await draftStatus(), ...(squareNote ? { squareNote } : {}) });
      }
      if (action === 'discard') { await discardDrafts(); return res.status(200).json({ status: await draftStatus() }); }
      return res.status(400).json({ error: 'Unknown action.' });
    }
  } catch (err) {
    console.error('publish failed', err);
    return res.status(500).json({ error: 'Could not do that right now. Try again in a minute.' });
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
