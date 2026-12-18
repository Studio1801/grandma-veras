import { readPhoto } from './_store.js';

// Serves uploaded photos from the private store. Each upload has its own name, so it can be cached for good.
export default async function handler(req, res) {
  const p = String((req.query && req.query.p) || '');
  if (!/^photos\/[A-Za-z0-9._-]+$/.test(p)) return res.status(404).end('Not found');
  try {
    const photo = await readPhoto(p);
    if (!photo) return res.status(404).end('Not found');
    res.setHeader('Content-Type', photo.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).end(photo.buffer);
  } catch (err) {
    console.error('photo read failed', err);
    return res.status(500).end('Error');
  }
}
