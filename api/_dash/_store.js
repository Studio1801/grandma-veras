// The database behind the login: tries, the owner's own login, approved devices and invites. The client's own data gets its own file and tables,
// and can share the connection with run().
const { Pool } = require('pg');
const { id } = require('./_client.js');
if (!/^[a-z]{2,12}$/.test(id)) throw new Error('_client.js: id must be 2 to 12 letters, a to z');
const T = { login: `${id}_login`, tries: `${id}_tries`, devices: `${id}_devices`, invites: `${id}_invites` };
const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const isOn = () => !!url();

let pool, ready;
const db = () => {
  if (!pool) {
    pool = new Pool({ connectionString: url(), max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000, statement_timeout: 8000 });
    pool.on('error', err => console.error('db', err.message));
  }
  return pool;
};
// makes the tables the first time. Two servers starting at once take turns
const setup = () => (ready = ready || (async () => {
  const c = await db().connect();
  try {
    await c.query('begin');
    await c.query('select pg_advisory_xact_lock(180105)');
    await c.query(`
      create table if not exists ${T.login} (who text primary key, name text not null, pass text not null, at timestamptz not null default now());
      create table if not exists ${T.tries} (ip text not null, at timestamptz not null default now());
      create table if not exists ${T.devices} (id bigserial primary key, code text not null unique, name text not null, at timestamptz not null default now(), seen timestamptz not null default now());
      create table if not exists ${T.invites} (id bigserial primary key, code text not null unique, name text not null, at timestamptz not null default now());`);
    await c.query('commit');
  } catch (err) { await c.query('rollback').catch(() => {}); throw err; } finally { c.release(); }
})().catch(err => { ready = null; throw err; }));
const run = async (sql, v) => { await setup(); return db().query(sql, v); };

// wrong tries in the last 15 minutes: from this address, and from everywhere.
// what: '' for passwords, 'dev' for invites, 'mail' for emails sent. Each is counted by itself, so one can't use up another
const tag = (ip, what) => (what ? `${what} ${ip}` : ip);
async function tries(ip, what = '') {
  await run(`delete from ${T.tries} where at < now() - interval '15 minutes'`);
  return (await run(`select count(*)::int as "all", count(*) filter (where ip = $1)::int as mine from ${T.tries} where case when $2 = '' then position(' ' in ip) = 0 else ip like $2 || ' %' end`, [tag(ip, what), what])).rows[0];
}
const missed = (ip, what = '') => run(`insert into ${T.tries} (ip) values ($1)`, [tag(ip, what)]);
const forgive = ip => run(`delete from ${T.tries} where ip = $1`, [ip]);

// the login the client chose, or nothing while they still have the starter one
const owner = async () => (await run(`select name, pass from ${T.login} where who = 'owner'`)).rows[0] || null;
// only: choosing for the first time, so it must not replace one that is there already
async function ownerSet({ name, pass }, only) {
  const r = await run(only ? `insert into ${T.login} (who, name, pass) values ('owner', $1, $2) on conflict (who) do nothing` : `update ${T.login} set name = $1, pass = $2, at = now() where who = 'owner'`, [name, pass]);
  return r.rowCount === 1;
}
const ownerClear = () => run(`delete from ${T.login} where who = 'owner'`);

// approved devices and invites. Only scrambled codes are kept
async function device(code) {
  const { rows: [d] } = await run(`select id::text, name, seen < now() - interval '1 hour' as old from ${T.devices} where code = $1`, [code]);
  if (d && d.old) await run(`update ${T.devices} set seen = now() where id = $1`, [d.id]);
  return d ? { id: d.id, name: d.name } : null;
}
const addDevice = (code, name) => run(`insert into ${T.devices} (code, name) values ($1, $2)`, [code, name]);
// one step in the database, so two people opening the same invite at once can't both get in
const useInvite = async (invite, code, days) => (await run(`with i as (delete from ${T.invites} where code = $1 and at > now() - make_interval(days => $3) returning name) insert into ${T.devices} (code, name) select $2, name from i`, [invite, code, days])).rowCount === 1;
const addInvite = (code, name) => run(`insert into ${T.invites} (code, name) values ($1, $2)`, [code, name]);
async function devices(days) {
  await run(`delete from ${T.invites} where at < now() - make_interval(days => $1)`, [days]);
  const [d, i] = await Promise.all([run(`select id::text, name, at, seen from ${T.devices} order by id`), run(`select id::text, name, at from ${T.invites} order by id`)]);
  return { devices: d.rows, invites: i.rows };
}
const dropDevice = i => run(`delete from ${T.devices} where id = $1`, [i]);
const dropInvite = i => run(`delete from ${T.invites} where id = $1`, [i]);
module.exports = { isOn, run, tries, missed, forgive, owner, ownerSet, ownerClear, device, addDevice, useInvite, addInvite, devices, dropDevice, dropInvite };
