// Square connection: placeholder only. Not built, and it may never ship.
//
// The idea, if Nathaniel wants it later:
// 1. Menu and prices read from his Square catalog (Catalog API), so he changes them in Square
//    instead of our Menu tab. getMenu() below would map catalog items and variations into
//    our { group, blurb, items: [{ id, name, desc, sizes: [{ id, label, price }] }] } shape.
// 2. Online orders sent into his Square (Orders API), so they sit next to his in-person sales.
//    Card payment through Square would be a separate step after that.
//
// Rules for a real connection:
// - Never ask for or store his Square password. Use his own authorization: OAuth, or an
//   access token he creates himself in the Square Developer dashboard.
// - Test everything in Square's sandbox first.
// - Square card payments carry normal card processing fees.
//
// Not yet confirmed (do not guess):
// - How a new online order alerts him inside Square (POS app, dashboard, or a printer ticket).
// - Whether item photos and sold out switches sync cleanly both ways through Square.

export function isConnected() {
  return false;
}

export async function getMenu() {
  throw new Error('Square is not connected yet.');
}

export async function createOrder() {
  throw new Error('Square is not connected yet.');
}
