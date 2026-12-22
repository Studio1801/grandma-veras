// Square item list kept in step with the dashboard menu, both ways.
//
// What syncs, for every item on both sides:
//   name, description, photo, section (Square: category), sizes (Square: variations) with their names
//   and prices, sold out, stock on hand per size, and the item itself (added or removed on either side).
// What stays in the dashboard only, because Square has no place for it:
//   fillings and flavors, hot or frozen, days of notice, pickup hours, daily limits for future days, section blurbs.
//
// Stock on hand (size.onHand) is the count right now, for same-day pickup. Square counts it per size the same way.
// A website order picked up today takes from it (and from Square); an unpaid or cancelled one gives it back.
//
// Dashboard to Square: pushMenu() runs when the owner publishes (and on Send to Square).
//   The sold out switch and stock on hand go right away (pushSoldOut, pushOnHand), like they do on the website.
// Square to dashboard: pullFromSquare() runs when the dashboard is open (about once a minute) and when
//   Square's webhook says the item list changed. Whatever changed in Square since we last sent it goes
//   straight onto the live menu and the draft.
// Items that were already in Square before we linked (other things sold in the shop) are left alone:
//   only items added in Square after the first link come onto the website.
//
// The link lives in the sheet's Store tab (key square_map). For each item it keeps what we last sent or saw,
// so a change made in Square can be told apart from one made here:
//   { linkedAt, categories: { <catId>: <section name> },
//     items: { <itemId>: { id, name, desc, cat, photo, imageId, soldOut, sizes: { <sizeId>: { id, cents, name, onHand } } } },
//     removed: { <itemId>: <the item as it was> }, pushedAt }

import * as square from './_square.js';
import { getSquareMap, saveSquareMap, patchMenus, getContent, savePhoto } from './_store.js';
import { slug } from '../public/assets/core.js';

const SITE = process.env.SITE_ORIGIN || 'https://www.grandmaveras.com';
const IMAGE_BUDGET_MS = 15000; // photo uploads per publish; the rest go with the next one
const cents = d => Math.round(Number(d) * 100);
const live = () => square.isConnected() && square.mode() !== 'mock';
const itemName = item => (item.sub ? `${item.name} (${item.sub})` : item.name).slice(0, 255);
const optionName = (item, size) => (item.sizes.length > 1 || size.label !== 'Each' ? size.label : 'Regular');
const labelFromOption = (name, count) => (count === 1 && (!name || name === 'Regular') ? 'Each' : String(name || 'Each').slice(0, 24));
const menuItems = menu => menu.flatMap(g => g.items).filter(it => it && it.id && Array.isArray(it.sizes) && it.sizes.length);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = c => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;

const descOf = o => String((o.item_data && (o.item_data.description_plaintext ?? o.item_data.description)) || '').trim().slice(0, 240);
const catOf = o => {
  const d = o.item_data || {};
  return (d.categories && d.categories[0] && d.categories[0].id) || (d.reporting_category && d.reporting_category.id) || d.category_id || null;
};
const imageOf = o => (o.item_data && o.item_data.image_ids && o.item_data.image_ids[0]) || null;
const priceOf = v => (v.item_variation_data && v.item_variation_data.price_money ? v.item_variation_data.price_money.amount : null);

// Stock tracking at our location: on while a size is counted or the item is sold out (count 0), off otherwise.
function availability(current, tracked) {
  const loc = square.locationId();
  const all = (current && current.item_variation_data && current.item_variation_data.location_overrides) || [];
  const others = all.filter(o => o.location_id !== loc);
  const { sold_out, sold_out_valid_until, ...keep } = all.find(o => o.location_id === loc) || {};
  return { location_overrides: [...others, { ...keep, location_id: loc, track_inventory: Boolean(tracked) }] };
}

// True when Square shows every price option of the item as sold out at our location.
function soldOutInSquare(vars) {
  const loc = square.locationId();
  return vars.length > 0 && vars.every(v => ((v.item_variation_data && v.item_variation_data.location_overrides) || []).some(o => o.location_id === loc && o.sold_out));
}

function variation(id, itemId, item, size, current) {
  return {
    type: 'ITEM_VARIATION',
    id,
    ...(current ? { version: current.version } : {}),
    present_at_all_locations: true,
    item_variation_data: {
      ...(current ? current.item_variation_data : {}),
      ...availability(current, item.hidden || size.onHand !== undefined),
      item_id: itemId,
      name: optionName(item, size),
      pricing_type: 'FIXED_PRICING',
      price_money: { amount: cents(size.price), currency: 'USD' }
    }
  };
}

// The bytes of a dashboard photo, ready to send to Square.
async function photoBytes(src) {
  const d = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(src);
  if (d) return { buf: Buffer.from(d[2], 'base64'), type: d[1] };
  const r = await fetch(src.startsWith('/') ? SITE + src : src, { headers: { Accept: 'image/jpeg,image/png;q=0.9' } });
  if (!r.ok) throw new Error(`photo ${r.status}`);
  const type = (r.headers.get('content-type') || '').split(';')[0];
  if (!/^image\/(jpeg|png|gif)$/.test(type)) throw new Error(`photo type ${type}`);
  return { buf: Buffer.from(await r.arrayBuffer()), type };
}

// A Square photo saved into our own photo storage. Returns a src the website accepts.
async function savedFromSquare(url, name) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`square photo ${r.status}`);
  const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const ext = { 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg';
  const saved = await savePhoto(`square-${slug(name) || 'item'}-${Date.now()}.${ext}`, Buffer.from(await r.arrayBuffer()), ext === 'jpg' ? 'image/jpeg' : type);
  return saved.src;
}

/* ---------- Dashboard to Square ---------- */

export async function pushMenu(menu) {
  if (!live()) return { skipped: true };
  const started = Date.now();
  const map = await getSquareMap();
  map.items = map.items || {};
  map.categories = map.categories || {};
  const items = menuItems(menu);
  const sectionOf = new Map(menu.flatMap(g => g.items.map(it => [it.id, g.group])));
  const catalog = await square.listCatalog('ITEM,CATEGORY');
  const byId = new Map(catalog.flatMap(o => [o, ...((o.item_data && o.item_data.variations) || [])]).map(o => [o.id, o]));

  // Sections become Square categories.
  const objects = [];
  const catFor = {};
  menu.forEach((g, gi) => {
    let id = Object.keys(map.categories).find(cid => map.categories[cid] === g.group && byId.has(cid));
    if (!id) { const same = catalog.find(o => o.type === 'CATEGORY' && o.category_data && o.category_data.name === g.group); id = same && same.id; }
    if (!id) { id = `#cat-${gi}`; objects.push({ type: 'CATEGORY', id, present_at_all_locations: true, category_data: { name: g.group } }); }
    catFor[g.group] = id;
  });

  for (const it of items) {
    const m = map.items[it.id];
    const sq = m && byId.get(m.id);
    const itemId = sq ? sq.id : `#item-${it.id}`;
    const variations = it.sizes.map(z => {
      const ms = sq && m.sizes && m.sizes[z.id];
      const sv = ms && byId.get(ms.id);
      return variation(sv ? sv.id : `#var-${it.id}-${z.id}`, itemId, it, z, sv);
    });
    const cat = catFor[sectionOf.get(it.id)];
    const data = { ...(sq ? sq.item_data : {}), name: itemName(it), variations, is_archived: false, categories: [{ id: cat }], reporting_category: { id: cat } };
    delete data.description; delete data.description_plaintext; delete data.category_id;
    if (it.desc) data.description_html = `<p>${esc(it.desc)}</p>`; else delete data.description_html;
    objects.push({ type: 'ITEM', id: itemId, ...(sq ? { version: sq.version } : {}), present_at_all_locations: true, item_data: data });
  }

  // Removed from the dashboard: archived in Square (it can be brought back there).
  const gone = Object.keys(map.items).filter(id => !items.some(it => it.id === id));
  for (const id of gone) {
    const sq = byId.get(map.items[id].id);
    if (sq && !(sq.item_data && sq.item_data.is_archived)) objects.push({ ...sq, item_data: { ...sq.item_data, is_archived: true } });
  }

  const { objects: saved, idMappings } = await square.upsertCatalog(objects);
  const real = id => (String(id).startsWith('#') ? idMappings[id] : id);
  const savedById = new Map(saved.flatMap(o => [o, ...((o.item_data && o.item_data.variations) || [])]).map(o => [o.id, o]));

  // Record the link and what we sent.
  const next = { ...map, linkedAt: map.linkedAt || new Date().toISOString(), categories: {}, items: {}, pushedAt: new Date().toISOString() };
  for (const g of menu) if (real(catFor[g.group])) next.categories[real(catFor[g.group])] = g.group;
  for (const it of items) {
    const m = map.items[it.id];
    const id = real((m && byId.has(m.id)) ? m.id : `#item-${it.id}`);
    if (!id) continue;
    const sizes = {};
    for (const z of it.sizes) {
      const old = m && m.sizes && m.sizes[z.id];
      const vid = real((old && byId.has(old.id)) ? old.id : `#var-${it.id}-${z.id}`);
      if (vid) sizes[z.id] = { id: vid, cents: cents(z.price), name: optionName(it, z) };
    }
    const s = savedById.get(id);
    next.items[it.id] = {
      id, name: itemName(it), desc: it.desc || '', cat: real(catFor[sectionOf.get(it.id)]),
      photo: m ? m.photo : undefined, imageId: s ? imageOf(s) : (m ? m.imageId : undefined),
      soldOut: Boolean(it.hidden), sizes
    };
  }

  // Sold out items: 0 in stock, so Square shows them sold out.
  const soldOutVars = items.filter(it => it.hidden && next.items[it.id]).flatMap(it => Object.values(next.items[it.id].sizes).map(z => z.id));
  await square.setStockCounts(soldOutVars, 0);

  // Photos that changed here go up to Square, as many as fit in the time.
  let images = 0, imagesLeft = 0;
  const notes = [];
  for (const it of items) {
    const e = next.items[it.id];
    const src = it.photo && it.photo.src;
    if (!e || !src || e.photo === src) continue;
    if (Date.now() - started > IMAGE_BUDGET_MS) { imagesLeft++; continue; }
    try {
      const { buf, type } = await photoBytes(src);
      e.imageId = await square.uploadItemImage(e.id, buf, type, it.name);
      e.photo = src;
      images++;
    } catch (err) { notes.push(`${it.name} photo: ${err.message}`); }
  }
  await saveSquareMap(next);
  return { items: Object.keys(next.items).length, created: Object.keys(idMappings).filter(k => k.startsWith('#item-')).length, archived: gone.length, images, imagesLeft, notes };
}

// Sets stock tracking (and counts, where given) for some sizes of one item. counts: { sizeId: n | null }.
async function setSizesInSquare(map, it, counts) {
  const m = map.items[it.id];
  const pairs = Object.entries(counts).map(([sid, n]) => [sid, n, m.sizes && m.sizes[sid]]).filter(p => p[2]);
  if (!pairs.length) return;
  const current = new Map((await square.getCatalogObjects(pairs.map(p => p[2].id))).map(v => [v.id, v]));
  const vars = pairs.filter(p => current.has(p[2].id));
  await square.upsertCatalog(vars.map(([, n, ms]) => {
    const v = current.get(ms.id);
    return { type: 'ITEM_VARIATION', id: v.id, version: v.version, present_at_all_locations: v.present_at_all_locations, item_variation_data: { ...v.item_variation_data, ...availability(v, n !== null) } };
  }));
  const withCount = vars.filter(([, n]) => n !== null);
  for (const n of new Set(withCount.map(p => p[1]))) await square.setStockCounts(withCount.filter(p => p[1] === n).map(p => p[2].id), n);
  for (const [, n, ms] of vars) ms.onHand = n;
}

// The sold out switch for one item: sent to Square right away, like it goes live on the website right away.
// Sold out: every size counted at 0. Available again: sizes with stock keep it; the rest stop being counted.
export async function pushSoldOut(menu, itemId) {
  if (!live()) return { skipped: true };
  const it = menuItems(menu).find(i => i.id === itemId);
  const map = await getSquareMap();
  const m = it && map.items && map.items[it.id];
  if (!m) return { skipped: true };
  const counts = {};
  for (const z of it.sizes) counts[z.id] = it.hidden ? 0 : (z.onHand > 0 ? z.onHand : null);
  await setSizesInSquare(map, it, counts);
  // The dashboard matches: sold out means 0 on hand, available again clears empty counts.
  await patchMenus(c => {
    let hit = false;
    for (const g of c.menu) for (const x of g.items) if (x.id === it.id) for (const z of x.sizes) {
      if (counts[z.id] === null) { if (z.onHand !== undefined) { delete z.onHand; hit = true; } }
      else if (z.onHand !== counts[z.id]) { z.onHand = counts[z.id]; hit = true; }
    }
    return hit;
  });
  m.soldOut = Boolean(it.hidden);
  await saveSquareMap(map);
  return { ok: true, soldOut: m.soldOut };
}

// Stock on hand for one size, set in the dashboard: Square gets the same count right away.
export async function pushOnHand(menu, itemId, sizeId) {
  if (!live()) return { skipped: true };
  const it = menuItems(menu).find(i => i.id === itemId);
  const map = await getSquareMap();
  const m = it && map.items && map.items[it.id];
  const z = it && it.sizes.find(x => x.id === sizeId);
  if (!m || !z) return { skipped: true };
  await setSizesInSquare(map, it, { [sizeId]: z.onHand === undefined ? (it.hidden ? 0 : null) : z.onHand });
  m.soldOut = Boolean(it.hidden);
  await saveSquareMap(map);
  return { ok: true };
}

// A website order picked up today takes its sizes off the stock on hand (sign -1), or gives them back (+1).
// Only sizes that are being counted change. Returns true if anything changed.
export async function takeStock(order, sign) {
  const lines = (order.items || []).filter(i => i.itemId && i.sizeId);
  if (!lines.length) return false;
  const want = {};
  for (const i of lines) { const k = `${i.itemId}|${i.sizeId}`; want[k] = (want[k] || 0) + i.qty; }
  const changed = {};
  await patchMenus(c => {
    let hit = false;
    for (const [k, qty] of Object.entries(want)) {
      const [itemId, sizeId] = k.split('|');
      for (const g of c.menu) for (const x of g.items) if (x.id === itemId) {
        const z = x.sizes.find(y => y.id === sizeId);
        if (!z || z.onHand === undefined) continue;
        z.onHand = Math.max(0, z.onHand + sign * qty);
        changed[k] = z.onHand;
        hit = true;
      }
    }
    return hit;
  });
  if (!Object.keys(changed).length || !live()) return Object.keys(changed).length > 0;
  const map = await getSquareMap();
  const adj = [];
  for (const k of Object.keys(changed)) {
    const [itemId, sizeId] = k.split('|');
    const ms = map.items && map.items[itemId] && map.items[itemId].sizes && map.items[itemId].sizes[sizeId];
    if (!ms) continue;
    adj.push({ id: ms.id, qty: sign * want[k] });
    ms.onHand = changed[k];
  }
  await square.adjustStock(adj);
  await saveSquareMap(map);
  return true;
}

/* ---------- Square to dashboard ---------- */

// Everything changed in Square since we last sent or saw it goes onto the live menu and the draft.
// Returns what changed, in plain words.
export async function pullFromSquare() {
  if (!live()) return [];
  const map = await getSquareMap();
  if (!map.items || !Object.keys(map.items).length) return [];
  map.categories = map.categories || {};
  const catalog = await square.listCatalog();
  const byId = new Map(catalog.map(o => [o.id, o]));
  const catName = id => { const c = id && byId.get(id); return c && c.category_data ? c.category_data.name : null; };
  const imageUrl = id => { const i = id && byId.get(id); return i && i.image_data ? i.image_data.url : null; };
  const menu = (await getContent()).menu;
  const all = menuItems(menu);
  const ops = [], said = [];
  const loc = square.locationId();
  const tracked = v => {
    const d = v.item_variation_data || {};
    const o = (d.location_overrides || []).find(x => x.location_id === loc);
    return o && o.track_inventory !== undefined ? Boolean(o.track_inventory) : Boolean(d.track_inventory);
  };
  const allVars = catalog.filter(o => o.type === 'ITEM').flatMap(o => (o.item_data && o.item_data.variations) || []);
  const counts = await square.getStockCounts(allVars.filter(tracked).map(v => v.id));
  const onHandOf = v => (tracked(v) ? (counts[v.id] || 0) : null);
  let dirty = false;

  // Sections renamed in Square.
  for (const [cid, was] of Object.entries(map.categories)) {
    const now = catName(cid);
    if (now && now !== was) { ops.push({ op: 'rename', from: was, to: now.slice(0, 60) }); said.push(`the ${was} section is now ${now}`); map.categories[cid] = now; dirty = true; }
  }

  const linked = new Set();
  for (const [itemId, m] of Object.entries(map.items)) {
    linked.add(m.id);
    const it = all.find(i => i.id === itemId);
    if (!it) continue; // removed here; the next publish archives it in Square
    const sq = byId.get(m.id);
    if (!sq || sq.type !== 'ITEM' || (sq.item_data && sq.item_data.is_archived)) {
      ops.push({ op: 'remove', itemId });
      said.push(`${it.name} was removed`);
      map.removed = { ...(map.removed || {}), [itemId]: it };
      delete map.items[itemId];
      dirty = true;
      continue;
    }
    const ch = { op: 'item', itemId };

    // Name
    const sqName = sq.item_data.name;
    if (m.name === undefined) { m.name = sqName; dirty = true; }
    else if (sqName && sqName !== m.name) {
      const parts = sqName.match(/^(.*\S)\s*\((.+)\)$/);
      if (parts && it.sub !== undefined) { ch.name = parts[1]; ch.sub = parts[2]; } else { ch.name = sqName; if (it.sub) ch.sub = null; }
      said.push(`${it.name} is now called ${sqName}`);
      m.name = sqName; dirty = true;
    }
    // Description
    const d = descOf(sq);
    if (m.desc === undefined) { m.desc = d; dirty = true; }
    else if (d !== m.desc) { ch.desc = d; said.push(`${it.name} has a new description`); m.desc = d; dirty = true; }
    // Section
    const c = catOf(sq);
    if (m.cat === undefined) { m.cat = c; dirty = true; }
    else if (c && c !== m.cat && catName(c)) { ch.section = catName(c).slice(0, 60); said.push(`${it.name} moved to ${ch.section}`); m.cat = c; dirty = true; }
    // Photo
    const img = imageOf(sq);
    if (m.imageId === undefined) { m.imageId = img; dirty = true; }
    else if (img !== m.imageId) {
      try {
        if (img && imageUrl(img)) { const src = await savedFromSquare(imageUrl(img), it.name); ch.photo = { src, alt: it.name }; m.photo = src; said.push(`${it.name} has a new photo`); }
        else if (!img) { ch.photo = null; m.photo = undefined; said.push(`${it.name}'s photo was removed`); }
        m.imageId = img; dirty = true;
      } catch (err) { console.error('square photo pull failed', err.message); }
    }
    // Sizes and prices
    const sqVars = sq.item_data.variations || [];
    m.sizes = m.sizes || {};
    const keep = [];
    for (const z of it.sizes) {
      const ms = m.sizes[z.id];
      const v = ms && sqVars.find(x => x.id === ms.id);
      if (ms && !v) { (ch.dropSizes = ch.dropSizes || []).push(z.id); delete m.sizes[z.id]; dirty = true; continue; }
      if (!v) continue;
      keep.push(v);
      const p = priceOf(v);
      if (p !== null && p !== ms.cents) {
        (ch.prices = ch.prices || {})[z.id] = p / 100;
        said.push(`${it.name}${it.sizes.length > 1 ? `, ${z.label.toLowerCase()}` : ''} is now ${money(p)}`);
        ms.cents = p; dirty = true;
      }
      const n = onHandOf(v);
      if (ms.onHand === undefined) { ms.onHand = n; dirty = true; }
      else if (n !== ms.onHand) {
        (ch.onHand = ch.onHand || {})[z.id] = n;
        if (n !== null) said.push(`${it.name}${it.sizes.length > 1 ? `, ${z.label.toLowerCase()}` : ''}: ${n} in stock`);
        ms.onHand = n; dirty = true;
      }
      const vname = v.item_variation_data.name;
      if (ms.name === undefined) { ms.name = vname; dirty = true; }
      else if (vname && vname !== ms.name) {
        const label = labelFromOption(vname, sqVars.length);
        (ch.labels = ch.labels || {})[z.id] = label;
        said.push(`${it.name}: ${ms.name} is now ${vname}`);
        ms.name = vname; dirty = true;
        // The website names a size by its label, so the link moves with it.
        const nsid = slug(label) || 'each';
        if (nsid !== z.id && !m.sizes[nsid]) { m.sizes[nsid] = ms; delete m.sizes[z.id]; }
      }
    }
    if (ch.dropSizes && ch.dropSizes.length >= it.sizes.length) delete ch.dropSizes; // an item keeps at least one size
    const known = new Set(Object.values(m.sizes).map(s => s.id));
    const used = new Set(it.sizes.map(z => z.id));
    for (const v of sqVars) {
      if (known.has(v.id) || priceOf(v) === null) continue;
      const label = labelFromOption(v.item_variation_data.name, sqVars.length);
      let sid = slug(label) || 'each';
      while (used.has(sid)) sid += '-2';
      used.add(sid);
      const n = onHandOf(v);
      (ch.addSizes = ch.addSizes || []).push({ id: sid, label, price: priceOf(v) / 100, ...(n !== null ? { onHand: n } : {}) });
      m.sizes[sid] = { id: v.id, cents: priceOf(v), name: v.item_variation_data.name, onHand: n };
      said.push(`${it.name} has a new size, ${label}`);
      keep.push(v);
      dirty = true;
    }
    // Sold out
    const sold = soldOutInSquare(keep);
    if (m.soldOut === undefined) { m.soldOut = sold; dirty = true; }
    else if (sold !== m.soldOut) { ch.hidden = sold; said.push(`${it.name} is ${sold ? 'sold out' : 'available again'}`); m.soldOut = sold; dirty = true; }

    if (Object.keys(ch).length > 2) ops.push(ch);
  }

  // Items added in Square after we linked.
  const since = map.linkedAt || map.pushedAt;
  const ids = new Set(all.map(i => i.id));
  for (const sq of catalog) {
    if (sq.type !== 'ITEM' || linked.has(sq.id) || (sq.item_data && sq.item_data.is_archived)) continue;
    if (!since || !sq.created_at || sq.created_at <= since) continue;
    const name = String(sq.item_data.name || '').trim().slice(0, 80);
    const vars = (sq.item_data.variations || []).filter(v => priceOf(v) !== null);
    if (!name || !vars.length) continue;
    let id = slug(name) || 'item';
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const usedS = new Set();
    const sizes = [], sizeMap = {};
    for (const v of vars.slice(0, 6)) {
      const label = labelFromOption(v.item_variation_data.name, vars.length);
      let sid = slug(label) || 'each';
      while (usedS.has(sid)) sid += '-2';
      usedS.add(sid);
      const n = onHandOf(v);
      sizes.push({ id: sid, label, price: priceOf(v) / 100, ...(n !== null ? { onHand: n } : {}) });
      sizeMap[sid] = { id: v.id, cents: priceOf(v), name: v.item_variation_data.name, onHand: n };
    }
    const item = { id, name, sizes, desc: descOf(sq) };
    const img = imageOf(sq);
    if (img && imageUrl(img)) { try { item.photo = { src: await savedFromSquare(imageUrl(img), name), alt: name }; } catch (err) { console.error('square photo pull failed', err.message); } }
    const sold = soldOutInSquare(vars);
    if (sold) item.hidden = true;
    const section = (catName(catOf(sq)) || 'From Square').slice(0, 60);
    ops.push({ op: 'add', section, item });
    map.items[id] = { id: sq.id, name: sq.item_data.name, desc: item.desc, cat: catOf(sq), photo: item.photo ? item.photo.src : undefined, imageId: img, soldOut: sold, sizes: sizeMap };
    said.push(`${name} was added from Square`);
    dirty = true;
  }

  if (ops.length) await patchMenus(c => applyOps(c, ops));
  if (dirty) await saveSquareMap(map);
  return said;
}

function applyOps(c, ops) {
  const find = id => { for (const g of c.menu) { const i = g.items.findIndex(x => x.id === id); if (i >= 0) return { g, i, it: g.items[i] }; } return null; };
  const section = name => { let g = c.menu.find(x => x.group === name); if (!g) { g = { group: name, blurb: '', items: [] }; c.menu.push(g); } return g; };
  let hit = false;
  for (const o of ops) {
    if (o.op === 'rename') { for (const g of c.menu) if (g.group === o.from) { g.group = o.to; hit = true; } continue; }
    if (o.op === 'add') { if (!find(o.item.id)) { section(o.section).items.push(JSON.parse(JSON.stringify(o.item))); hit = true; } continue; }
    const f = find(o.itemId);
    if (!f) continue;
    hit = true;
    if (o.op === 'remove') { f.g.items.splice(f.i, 1); continue; }
    const it = f.it;
    if (o.name) it.name = o.name;
    if (o.sub === null) delete it.sub; else if (o.sub) it.sub = o.sub;
    if (o.desc !== undefined) it.desc = o.desc;
    if (o.photo === null) delete it.photo; else if (o.photo) it.photo = o.photo;
    for (const [sid, price] of Object.entries(o.prices || {})) { const z = it.sizes.find(x => x.id === sid); if (z) z.price = price; }
    for (const [sid, n] of Object.entries(o.onHand || {})) { const z = it.sizes.find(x => x.id === sid); if (z) { if (n === null) delete z.onHand; else z.onHand = n; } }
    for (const [sid, label] of Object.entries(o.labels || {})) { const z = it.sizes.find(x => x.id === sid); if (z) z.label = label; }
    if (o.dropSizes) it.sizes = it.sizes.filter(z => !o.dropSizes.includes(z.id));
    for (const z of o.addSizes || []) if (!it.sizes.some(x => x.id === z.id)) it.sizes.push({ ...z });
    if (o.hidden === true) it.hidden = true; else if (o.hidden === false) delete it.hidden;
    if (o.section && o.section !== f.g.group) { f.g.items.splice(f.i, 1); section(o.section).items.push(it); }
  }
  return hit;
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
