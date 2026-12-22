import { checkPassword, setOwnerPassword, STARTER_PASSWORD, readBody, sleep } from './_store.js';

// POST { password } signs in. The answer says whether he still has to pick his own password.
// POST { password, newPassword } sets his own password (signed in with the starter one, his current one, or Studio 1801's).
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const body = await readBody(req);
  let who;
  try { who = await checkPassword(body.password); } catch { return res.status(503).json({ error: 'Could not reach the website data. Try again.' }); }
  if (!who) {
    await sleep(600);
    return res.status(401).json({ error: 'That password did not work.' });
  }
  if (body.newPassword !== undefined) {
    const pw = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (pw.length < 8) return res.status(400).json({ error: 'Use at least 8 characters.' });
    if (pw.length > 100 || /[\u0000-\u001f\u007f]/.test(pw)) return res.status(400).json({ error: 'Please use a shorter password without line breaks.' });
    if (pw.toLowerCase() === STARTER_PASSWORD) return res.status(400).json({ error: 'Pick something other than the starter password.' });
    try { await setOwnerPassword(pw); } catch { return res.status(503).json({ error: 'Could not save it just now. Try again.' }); }
    return res.status(200).json({ ok: true });
  }
  return res.status(200).json({ ok: true, mustChange: who === 'setup' });
}
