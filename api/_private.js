// Who may open private things. Every check goes through the standard lock (_dash/_guard.js):
// an approved device first, then a login. If the database or a setting is missing, the answer is no.
// The dashboard reads a 404 from a private route as "this device was removed", so use another number for anything else.
import guard from './_dash/_guard.js';

const pass = (req, res, allowed = () => true) => {
  let who = null;
  return guard((q, s, me) => { if (allowed(me)) who = me; else s.status(403).json({ error: 'Only Studio 1801 can do this.' }); })(req, res).then(() => who);
};

// Answers the request itself when the answer is no
export const requireOwner = async (req, res) => Boolean(await pass(req, res));
export const requireStudio = async (req, res) => Boolean(await pass(req, res, me => me.who === 'a'));

// Only asks, and sends nothing
const quiet = { headersSent: false, setHeader() {}, getHeader() {}, status() { return this; }, json() { return this; } };
export const isOwner = async req => Boolean(await pass(req, quiet));
