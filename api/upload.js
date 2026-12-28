import { randomBytes } from 'node:crypto';
import { savePhoto, readBody } from './_store.js';
import { requireOwner } from './_private.js';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// The owner page shrinks photos before sending, so they arrive well under the size limit.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!(await requireOwner(req, res))) return;
  const body = await readBody(req);
  const ext = TYPES[body.type];
  if (!ext || typeof body.data !== 'string') return res.status(400).json({ error: 'Please choose a JPG, PNG or WebP photo.' });
  const buffer = Buffer.from(body.data, 'base64');
  if (buffer.length < 100 || buffer.length > 3.5 * 1024 * 1024) return res.status(400).json({ error: 'That photo is too large. Try a smaller one.' });
  const name = `${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
  try {
    const saved = await savePhoto(name, buffer, body.type);
    return res.status(200).json({ src: saved.src });
  } catch (err) {
    console.error('photo upload failed', err);
    return res.status(500).json({ error: 'Could not upload right now. Try again in a minute.' });
  }
}
