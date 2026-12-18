import { getContent, saveContent, checkPassword, readBody, sleep } from './_store.js';
import { cleanContent } from '../public/assets/core.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    try {
      return res.status(200).json(await getContent());
    } catch (err) {
      console.error('content read failed', err);
      return res.status(500).json({ error: 'Could not load content.' });
    }
  }
  if (req.method === 'POST') {
    if (!checkPassword(req.headers['x-owner-password'])) {
      await sleep(600);
      return res.status(401).json({ error: 'That password did not work.' });
    }
    const data = cleanContent(await readBody(req));
    if (!data.menu.length) return res.status(400).json({ error: 'The menu needs at least one section with one item.' });
    try {
      await saveContent(data);
      return res.status(200).json(data);
    } catch (err) {
      console.error('content save failed', err);
      return res.status(500).json({ error: 'Could not save right now. Try again in a minute.' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
