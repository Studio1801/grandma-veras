// GET /api/me   who is signed in. The dashboard asks this first
module.exports = require('./_guard.js')(async (req, res, me) => res.status(200).json({ me }));
