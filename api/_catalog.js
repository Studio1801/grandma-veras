// Square item list kept in step with the dashboard menu. The dashboard is the master.
//
// - Each menu item becomes one Square item, and each size one of its price options (Square: "variation").
//   An item sold in one size gets a single option named "Regular".
// - Sold out follows the dashboard switch: a sold out item tracks stock in Square with a count of 0,
//   an available one stops tracking stock, so Square shows it as available again.
// - Only names, prices and sold out go to Square. Fillings and flavors, hot or frozen, days of notice, pickup hours,
//   daily stock and photos stay in the dashboard only.
// - pushMenu() runs when the owner publishes: Square gets the dashboard's names and prices.
// - squareChanges() compares Square with the dashboard: a price changed in Square shows up in the dashboard
//   as a change he can take into his draft, then publish. Nothing on the website changes until he publishes.
//
// The link between them lives in the sheet's Store tab (key square_map):
//   { items: { <itemId>: { id, version, sizes: { <sizeId>: { id, cents } } } }, pushedAt }
// `cents` is the price we last sent, so we can tell a change made in Square from one made here.

import * as square from './_square.js';
import { getSquareMap, saveSquareMap, applySquareChanges, getContent } from './_store.js';

const cents = d => Math.round(Number(d) * 100);
const optionName = (item, size) => (item.sizes.length > 1 ? size.label : 'Regular');
const itemName = item => (item.sub ? `${item.name} (${item.sub})` : item.name).slice(0, 255);
// Stock tracking at our location: on while sold out (count 0), off while available.
function availability(current, soldOut) {
  const loc = square.locationId();
  const others = ((current && current.item_variation_data && current.item_variation_data.location_overrides) || []).filter(o => o.location_id !== loc);
  const ours = ((current && current.item_variation_data && current.item_variation_data.location_overrides) || []).find(o => o.location_id === loc) || {};
  const { sold_out, sold_out_valid_until, ...keep } = ours;
  return { location_overrides: [...others, { ...keep, location_id: loc, track_inventory: Boolean(soldOut) }] };
}

const menuItems = menu => menu.flatMap(g => g.items).filter(it => it && it.id && Array.isArray(it.sizes) && it.sizes.length);

function variation(id, itemId, item, size, current) {
  return {
    type: 'ITEM_VARIATION',
    id,
    ...(current ? { version: current.version } : {}),
    present_at_all_locations: true,
    item_variation_data: {
      ...(current ? current.item_variation_data : {}),
      ...availability(current, item.hidden),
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
      return variation(sv ? sv.id : `#var-${it.id}-${z.id}`, itemId, it, z, sv);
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

  // Sold out items: 0 in stock, so Square shows them sold out.
  const soldOutVars = items.filter(it => it.hidden).flatMap(it => it.sizes.map(z => {
    const old = map.items[it.id] && map.items[it.id].sizes && map.items[it.id].sizes[z.id];
    return (old && current.get(old.id) && old.id) || idMappings[`#var-${it.id}-${z.id}`];
  })).filter(Boolean);
  await square.setStockCounts(soldOutVars, 0);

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
    next.items[it.id] = { id, version: byId.get(id) ? byId.get(id).version : undefined, name: itemName(it), soldOut: Boolean(it.hidden), sizes };
  }
  await saveSquareMap(next);
  return { items: Object.keys(next.items).length, created: Object.keys(idMappings).filter(k => k.startsWith('#item-')).length };
}

// The sold out switch for one item: sent to Square right away, like it goes live on the website right away.
export async function pushSoldOut(menu, itemId) {
  if (!square.isConnected() || square.mode() === 'mock') return { skipped: true };
  const it = menuItems(menu).find(i => i.id === itemId);
  const map = await getSquareMap();
  const m = it && map.items[it.id];
  if (!m) return { skipped: true };
  const ids = Object.values(m.sizes || {}).map(s => s.id);
  const current = await square.getCatalogObjects(ids);
  if (!current.length) return { skipped: true };
  await square.upsertCatalog(current.map(v => ({
    type: 'ITEM_VARIATION', id: v.id, version: v.version, present_at_all_locations: v.present_at_all_locations,
    item_variation_data: { ...v.item_variation_data, ...availability(v, it.hidden) }
  })));
  if (it.hidden) await square.setStockCounts(current.map(v => v.id), 0);
  map.items[it.id] = { ...m, soldOut: Boolean(it.hidden) };
  await saveSquareMap(map);
  return { ok: true, soldOut: Boolean(it.hidden) };
}

// True when Square shows every price option of the item as sold out at our location.
function soldOutInSquare(vars) {
  const loc = square.locationId();
  return vars.length > 0 && vars.every(v => ((v.item_variation_data && v.item_variation_data.location_overrides) || []).some(o => o.location_id === loc && o.sold_out));
}

// Square to dashboard. Anything changed in Square since we last sent it (name, a price, sold out) is put
// straight onto the dashboard's live menu and draft. Returns what changed, in plain words.
export async function pullFromSquare() {
  if (!square.isConnected() || square.mode() === 'mock') return [];
  const map = await getSquareMap();
  const linked = Object.entries(map.items || {});
  if (!linked.length) return [];
  const ids = linked.flatMap(([, m]) => [m.id, ...Object.values(m.sizes || {}).map(z => z.id)]);
  const current = new Map((await square.getCatalogObjects(ids)).map(o => [o.id, o]));
  const menu = menuItems((await getContent()).menu);
  const changes = [], said = [];
  let mapChanged = false;
  for (const [itemId, m] of linked) {
    const it = menu.find(i => i.id === itemId);
    const sq = current.get(m.id);
    if (!it || !sq) continue;
    const ch = { itemId };
    // Name
    const sqName = sq.item_data && sq.item_data.name;
    if (m.name === undefined) { m.name = sqName; mapChanged = true; }
    else if (sqName && sqName !== m.name) {
      const parts = sqName.match(/^(.*\S)\s*\((.+)\)$/);
      if (parts && it.sub !== undefined) { ch.name = parts[1]; ch.sub = parts[2]; } else { ch.name = sqName; if (it.sub) ch.sub = null; }
      said.push(`${it.name} is now called ${sqName}`);
      m.name = sqName; mapChanged = true;
    }
    // Prices
    const vars = [];
    for (const z of it.sizes) {
      const ms = m.sizes && m.sizes[z.id];
      const v = ms && current.get(ms.id);
      if (!v) continue;
      vars.push(v);
      const c = v.item_variation_data && v.item_variation_data.price_money ? v.item_variation_data.price_money.amount : null;
      if (c !== null && c !== ms.cents) {
        (ch.prices = ch.prices || {})[z.id] = c / 100;
        said.push(`${it.name}${it.sizes.length > 1 ? `, ${z.label.toLowerCase()}` : ''} is now $${(c / 100).toFixed(2).replace(/\.00$/, '')}`);
        ms.cents = c; mapChanged = true;
      }
    }
    // Sold out
    const sold = soldOutInSquare(vars);
    if (m.soldOut === undefined) { m.soldOut = sold; mapChanged = true; }
    else if (sold !== m.soldOut) {
      ch.hidden = sold;
      said.push(`${it.name} is ${sold ? 'sold out' : 'available again'}`);
      m.soldOut = sold; mapChanged = true;
    }
    if (Object.keys(ch).length > 1) changes.push(ch);
  }
  if (changes.length) await applySquareChanges(changes);
  if (mapChanged) await saveSquareMap(map);
  return said;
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
