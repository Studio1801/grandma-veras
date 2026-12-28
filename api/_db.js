import { neon } from '@neondatabase/serverless';

// The site's data in a Neon Postgres database ("grandma-veras-db", connected in Vercel under Storage).
// Tables:
//   gv_docs     one row per saved part: the menu and words (content), hours, drafts, review settings, password
//   gv_history  older versions of the menu, words and hours, for undo (last 300 of each)
//   gv_orders   one row per order; status is the column the dashboard changes, data is the whole order
//   gv_ratings  one row per rating from the review page
//   gv_counters counts order changes, so an open dashboard knows when to refresh
// Orders and ratings carry a site ('live' or 'test'), so the test link never mixes with real orders.
//
// run() answers the same actions the Google Sheet's script did, so nothing else in the code had to change.

const URL_ = process.env.DATABASE_URL || '';
export const hasDb = () => Boolean(URL_ || injected);
export const SITE = process.env.STORE_PREFIX ? 'test' : 'live';
const KEEP = 300;
const KEEPS_HISTORY = /(^|_)(content|hours|reviews)$/;

let injected = null; // local tests hand in their own database
export function useDb(db) { injected = db; ready = null; }

let client = null;
function db() {
  if (injected) return injected;
  if (!client) {
    const sql = neon(URL_);
    client = {
      query: (text, params = []) => sql.query(text, params),
      tx: list => sql.transaction(list.map(([text, params = []]) => sql.query(text, params)))
    };
  }
  return client;
}

const TABLES = [
  `create table if not exists gv_docs (k text primary key, data json not null, ver integer not null default 1, updated_at timestamptz not null default now())`,
  `create table if not exists gv_history (id bigserial primary key, k text not null, ver integer not null, data json not null, saved_at timestamptz not null)`,
  `create index if not exists gv_history_k on gv_history (k, id desc)`,
  `create table if not exists gv_orders (id text primary key, site text not null, placed_at timestamptz not null, status text not null, name text, phone text, email text, pickup_at text, pickup_date text, pickup_time text, items text, total numeric(10,2), notes text, data json not null)`,
  `create index if not exists gv_orders_day on gv_orders (site, pickup_date)`,
  `create table if not exists gv_ratings (id text not null, site text not null, stars integer not null, note text, received_at timestamptz not null, primary key (site, id))`,
  `create table if not exists gv_counters (name text primary key, n bigint not null default 0)`
];
let ready = null;
function ensure() {
  if (!ready) {
    const make = () => db().tx(TABLES.map(t => [t]));
    // Two servers starting at once can trip over each other the very first time; the second try always finds the tables.
    ready = make().catch(make).catch(err => { ready = null; throw err; });
  }
  return ready;
}

const bump = site => [`insert into gv_counters (name, n) values ($1, 1) on conflict (name) do update set n = gv_counters.n + 1`, [`orders_${site}`]];

function saveDoc(k, text) {
  const list = [];
  if (KEEPS_HISTORY.test(k)) {
    list.push([`insert into gv_history (k, ver, data, saved_at) select k, ver, data, updated_at from gv_docs where k = $1 and data::text <> $2`, [k, text]]);
    list.push([`delete from gv_history where k = $1 and id <= coalesce((select id from gv_history where k = $1 order by id desc offset ${KEEP} limit 1), 0)`, [k]]);
  }
  list.push([`insert into gv_docs (k, data) values ($1, $2::json) on conflict (k) do update set data = excluded.data, ver = gv_docs.ver + 1, updated_at = now() where gv_docs.data::text <> excluded.data::text`, [k, text]]);
  return list;
}

const lineText = i => `${i.qty} x ${i.name}${i.size ? ` (${i.size})` : ''}${i.serve ? `, ${i.serve}` : ''}`;
function orderRow(o, site) {
  const p = o.pickup || {}, c = o.customer || {};
  return [o.id, site, o.createdAt || new Date().toISOString(), o.status || 'new', c.name || '', c.phone || '', c.email || '', p.place || '', p.date || '', p.timeLabel || p.window || '', (o.items || []).map(lineText).join('; '), Number(o.total) || 0, o.notes || '', JSON.stringify(o)];
}
const ORDER_IN = `insert into gv_orders (id, site, placed_at, status, name, phone, email, pickup_at, pickup_date, pickup_time, items, total, notes, data) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::json)`;

export async function run(action, p = {}, site = SITE) {
  await ensure();
  const { query, tx } = db();
  switch (action) {
    case 'get': {
      const rows = await query(`select k, data::text as data from gv_docs where k = any($1::text[])`, [p.keys]);
      const got = Object.fromEntries(rows.map(r => [r.k, r.data]));
      return Object.fromEntries(p.keys.map(k => [k, got[k] ?? null]));
    }
    case 'set': {
      const list = [];
      for (const [k, v] of Object.entries(p.values)) list.push(...(v === null ? [[`delete from gv_docs where k = $1`, [k]]] : saveDoc(k, v)));
      if (list.length) await tx(list);
      return true;
    }
    case 'del': await query(`delete from gv_docs where k = any($1::text[])`, [p.keys]); return true;
    case 'orders.version': { const [r] = await query(`select n from gv_counters where name = $1`, [`orders_${site}`]); return r ? Number(r.n) : 0; }
    case 'orders.list': {
      const rows = await query(`select status, data::text as data from gv_orders where site = $1 and pickup_date >= $2 order by placed_at`, [site, p.from || '']);
      return rows.map(r => ({ ...JSON.parse(r.data), status: r.status })); // the status column wins
    }
    case 'orders.add': await tx([[ORDER_IN, orderRow(p.order, site)], bump(site)]); return p.order;
    case 'orders.status': {
      const [rows] = await tx([[`update gv_orders set status = $1 where id = $2 and site = $3 returning id`, [p.status, p.id, site]], bump(site)]);
      return rows.length > 0;
    }
    case 'orders.delete': {
      const [rows] = await tx([[`delete from gv_orders where id = $1 and site = $2 returning id`, [p.id, site]], bump(site)]);
      return rows.length > 0;
    }
    case 'ratings.add': {
      const r = p.rating;
      const rows = await query(`insert into gv_ratings (id, site, stars, note, received_at) values ($1,$2,$3,$4,$5) on conflict do nothing returning id`, [p.id, site, r.stars, r.note || '', r.at || new Date().toISOString()]);
      return rows.length > 0;
    }
    case 'ratings.list': {
      const rows = await query(`select id, stars, note, received_at from gv_ratings where site = $1 order by received_at`, [site]);
      return rows.map(r => ({ id: r.id, stars: Number(r.stars), note: r.note || '', at: new Date(r.received_at).toISOString() }));
    }
    default: throw new Error(`db: ${action}`);
  }
}

// Copies orders and ratings in as they are. Running it again only updates what changed, never doubles.
export async function copyIn({ orders = [], ratings = [] }, siteOf) {
  await ensure();
  const list = orders.map(o => [`${ORDER_IN} on conflict (id) do update set site = excluded.site, status = excluded.status, data = excluded.data`, orderRow(o, siteOf(o))]);
  for (const r of ratings) list.push([`insert into gv_ratings (id, site, stars, note, received_at) values ($1,'live',$2,$3,$4) on conflict do nothing`, [r.id, r.stars, r.note || '', r.at]]);
  list.push(bump('live'), bump('test'));
  await db().tx(list);
}

// How many rows each table holds, and the version of each saved part.
export async function overview() {
  await ensure();
  const { query } = db();
  const docs = await query(`select k, ver, updated_at, length(data::text) as size from gv_docs order by k`);
  const orders = await query(`select site, count(*)::int as n from gv_orders group by site`);
  const ratings = await query(`select site, count(*)::int as n from gv_ratings group by site`);
  const [h] = await query(`select count(*)::int as n from gv_history`);
  return { docs, orders, ratings, history: h.n };
}
