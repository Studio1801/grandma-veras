import { checkPassword, readBody, sleep } from './_store.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const body = await readBody(req);
  if (!checkPassword(body.password)) {
    await sleep(600);
    return res.status(401).json({ error: 'That password did not work.' });
  }
  return res.status(200).json({ ok: true });
}
