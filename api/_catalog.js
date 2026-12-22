// Square item list kept in step with the dashboard menu. The dashboard is the master.
//
// - Each menu item becomes one Square item, and each size one of its price options (Square: "variation").
//   An item sold in one size gets a single option named "Regular".
// - Only names and prices go to Square. Fillings and flavors, hot or frozen, days of notice, pickup hours,
//   daily stock and photos stay in the dashboard only.
// - pushMenu() runs when the owner publishes: Square gets the dashboard's names and prices.
// - squareChanges() compares Square with the dashboard: a price changed in Square shows up in the dashboard
//   as a change he can take into his draft, then publish. Nothing on the website changes until he publishes.
//
// The link between them lives in the sheet's Store tab (key square_map):
//   { items: { <itemId>: { id, version, sizes: { <sizeId>: { id, cents } } } }, pushedAt }
// `cents` is the price we last sent, so we can tell a change made in Square from one made here.

import * as square from './_square.js';
import { getSquareMap, saveSquareMap } from './_store.js';

const cents = d => Math.round(Number(d) * 100);
const optionName = (item, size) => (item.sizes.length > 1 ? size.label : 'Regular');
const itemName = item => (item.sub ? `${item.name} (${item.sub})` : item.name).slice(0, 255);
const menuItems = menu => menu.flatMap(g => g.items).filter(it => it && it.id && Array.isArray(it.sizes) && it.sizes.length);

function variation(id, itemId, item, size, version) {
  return {
    type: 'ITEM_VARIATION',
    id,
    ...(version ? { version } : {}),
    present_at_all_locations: true,
    item_variation_data: {
      item_id: itemId,
      name: optionName(item, size),
      pricing_type: 'FIXED_PRICING',
      price_money: { amount: cents(size.price), currency: 'USD' }
    }
  };
}

// Sends the dashboard's names and prices to Square. Creates items it has not linked yet.
export async function pushMenu(menu) {
  if (!square.isConnected() || square.mode() === 'mock') return { skipped: true };
  const map = await getSquareMap();
  const items = menuItems(menu);
  const linkedIds = items.flatMap(it => {
    const m = map.items[it.id];
    return m ? [m.id, ...Object.values(m.sizes || {}).map(s => s.id)] : [];
  });
  const current = new Map((linkedIds.length ? await square.getCatalogObjects(linkedIds) : []).map(o => [o.id, o]));

  const objects = [];
  for (const it of items) {
    const m = map.items[it.id];
    const sq = m && current.get(m.id);
    const itemId = sq ? sq.id : `#item-${it.id}`;
    const variations = it.sizes.map(z => {
      const ms = sq && m.sizes && m.sizes[z.id];
      const sv = ms && current.get(ms.id);
      return variation(sv ? sv.id : `#var-${it.id}-${z.id}`, itemId, it, z, sv && sv.version);
    });
    objects.push({
      type: 'ITEM',
      id: itemId,
      ...(sq ? { version: sq.version } : {}),
      present_at_all_locations: true,
      item_data: { ...(sq ? sq.item_data : {}), name: itemName(it), variations }
    });
  }
  const { objects: saved, idMappings } = await square.upsertCatalog(objects);

  // Record the link and the prices we sent.
  const byId = new Map(saved.flatMap(o => [o, ...((o.item_data && o.item_data.variations) || [])]).map(o => [o.id, o]));
  const next = { items: {}, pushedAt: new Date().toISOString() };
  for (const it of items) {
    const m = map.items[it.id];
    const id = (m && current.get(m.id) && m.id) || idMappings[`#item-${it.id}`];
    if (!id) continue;
    const sizes = {};
    for (const z of it.sizes) {
      const old = m && m.sizes && m.sizes[z.id];
      const vid = (old && current.get(old.id) && old.id) || idMappings[`#var-${it.id}-${z.id}`];
      if (vid) sizes[z.id] = { id: vid, cents: cents(z.price) };
    }
    next.items[it.id] = { id, version: byId.get(id) ? byId.get(id).version : undefined, sizes };
  }
  await saveSquareMap(next);
  return { items: Object.keys(next.items).length, created: Object.keys(idMappings).filter(k => k.startsWith('#item-')).length };
}

// Price differences between Square and the dashboard's live menu.
// source 'square': changed in Square since our last push (he can take it into the dashboard).
// source 'dashboard': the dashboard differs from what Square has (the next publish sends it).
export async function squareChanges(menu) {
  if (!square.isConnected() || square.mode() === 'mock') return { connected: false, changes: [] };
  const map = await getSquareMap();
  const items = menuItems(menu);
  const ids = items.flatMap(it => Object.values((map.items[it.id] || {}).sizes || {}).map(s => s.id));
  const current = new Map((ids.length ? await square.getCatalogObjects(ids) : []).map(o => [o.id, o]));
  const changes = [];
  let linked = 0;
  for (const it of items) {
    const m = map.items[it.id];
    if (!m) { changes.push({ itemId: it.id, name: it.name, source: 'dashboard', kind: 'new' }); continue; }
    linked++;
    for (const z of it.sizes) {
      const ms = m.sizes && m.sizes[z.id];
      const sv = ms && current.get(ms.id);
      if (!sv) { changes.push({ itemId: it.id, sizeId: z.id, name: it.name, size: it.sizes.length > 1 ? z.label : '', source: 'dashboard', kind: 'missing' }); continue; }
      const sqCents = sv.item_variation_data && sv.item_variation_data.price_money ? sv.item_variation_data.price_money.amount : null;
      if (sqCents === null || sqCents === cents(z.price)) continue;
      changes.push({
        itemId: it.id, sizeId: z.id, name: it.name, size: it.sizes.length > 1 ? z.label : '',
        site: Number(z.price), square: sqCents / 100,
        source: sqCents !== ms.cents ? 'square' : 'dashboard', kind: 'price'
      });
    }
  }
  return { connected: true, env: square.mode(), linked, pushedAt: map.pushedAt || null, changes };
}
