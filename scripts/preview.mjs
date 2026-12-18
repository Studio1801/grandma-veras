// Bundles every page into one self-contained HTML file for previewing and tweaking.
// The /api calls are answered in the browser, so ordering and the owner page work offline.
// Run after build: node scripts/build.mjs && node scripts/preview.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = p => readFileSync(join(root, 'public', p), 'utf8');

const routes = { '/': 'index.html', '/hours': 'hours.html', '/owner': 'owner.html', '/privacy': 'privacy.html', '/terms': 'terms.html', '/404': '404.html' };
const titles = {};
let sections = '';
for (const [route, file] of Object.entries(routes)) {
  const html = pub(file);
  titles[route] = html.match(/<title>([\s\S]*?)<\/title>/)[1].replace(/&#39;|&amp;#39;/g, "'");
  let main = html.match(/<main id="main">([\s\S]*?)<\/main>/)[1];
  if (route === '/owner') main = main.replace('<p class="dash-login-sub">Sign in to manage orders, the menu and the website.</p>', '<p class="dash-login-sub">Sign in to manage orders, the menu and the website.</p>\n      <p class="draft-note">Preview: the password is <strong>preview</strong>. Sample orders are filled in so you can see how it works.</p>');
  sections += `<div data-route="${route}" hidden>${main}</div>\n`;
}

const index = pub('index.html');
const header = index.match(/<a class="skip"[\s\S]*?<\/header>/)[0];
const footer = index.match(/<footer class="site-foot">[\s\S]*?<\/footer>/)[0];
// Fonts are embedded so the preview looks right anywhere, even offline.
const css = pub('assets/site.css').replace(/url\('https:\/\/cdn\.jsdelivr\.net\/npm\/@fontsource\/[a-z-]+@[0-9.]+\/files\/([a-z0-9-]+\.woff2)'\)/g, (m, f) => {
  const fp = join(root, 'scripts', 'fonts', f);
  return existsSync(fp) ? `url('data:font/woff2;base64,${readFileSync(fp).toString('base64')}')` : m;
});

const strip = src => src
  .split('\n').filter(l => !/^import /.test(l)).join('\n')
  .replace(/^export async function loadHours/m, 'loadHours = async function')
  .replace(/^export (async function|function|const)/gm, '$1');

const core = strip(pub('assets/core.js'));
const site = strip(pub('assets/site.js'))
  .replace("if (document.querySelector('[data-today-text], [data-hours-table], [data-markets], [data-foot-hours]')) {", 'window.__renderSite = data => { renderHome(data); renderHoursPage(data); renderFooter(data); };\nif (true) {');
const cart = strip(pub('assets/cart.js'));
const render = strip(pub('assets/render.js'));
const owner = strip(pub('assets/owner.js'));

const mock = `
// Stand-in for the live API, kept in this browser only.
const PREVIEW_PASSWORD = 'preview';
const store = {
  get() { try { const s = localStorage.getItem('gv-preview-hours'); if (s) return JSON.parse(s); } catch {} return JSON.parse(JSON.stringify(DEFAULT_HOURS)); },
  set(v) { try { localStorage.setItem('gv-preview-hours', JSON.stringify(v)); } catch {} this.mem = v; }
};
let previewHours = store.get();
const previewOrders = (() => {
  try { const s = localStorage.getItem('gv-preview-orders'); if (s) return JSON.parse(s); } catch {}
  // Sample orders so the dashboard is not empty in the preview.
  const h = previewHours;
  const kd = upcomingDates(h, 'kitchen', 1)[0];
  const sd = upcomingDates(h, h.markets[0] ? h.markets[0].id : 'kitchen', 1)[0];
  const mk = (id, name, phone, spot, date, lines, notes, status) => {
    const sp = pickupSpots(h).find(s => s.id === spot);
    const items = lines.map(([k, z, q]) => priceLine(k, z, q)).filter(Boolean);
    return { id, createdAt: new Date().toISOString(), status, customer: { name, phone }, pickup: { spot, place: sp.label, address: sp.market ? sp.market.address : h.kitchen.address, date, dateLabel: prettyDate(date), window: spotWindow(h, spot, date) }, items, total: items.reduce((s, i) => s + i.total, 0), notes };
  };
  return [
    mk('GV-SMPL1', 'Ana (sample)', '240-555-0101', 'kitchen', kd, [['empanadas.beef', 'small', 6], ['empanadas.chicken', 'small', 4], ['pao-de-queijo', 'each', 6]], '', 'new'),
    mk('GV-SMPL2', 'Priya (sample)', '240-555-0102', 'kitchen', kd, [['moqueca', 'large', 1], ['chocolate-chip-cookie', 'each', 3]], 'Running 10 minutes late, sorry!', 'ready'),
    mk('GV-SMPL3', 'Marcus (sample)', '240-555-0103', h.markets[0] ? h.markets[0].id : 'kitchen', sd, [['scones.blueberry', 'each', 2], ['boosted', 'jumbo', 1]], 'Add ginger to the juice please', 'new')
  ];
})();
const saveOrders = () => { try { localStorage.setItem('gv-preview-orders', JSON.stringify(previewOrders)); } catch {} };
let previewContent = (() => { try { const s = localStorage.getItem('gv-preview-content'); if (s) return JSON.parse(s); } catch {} return DEFAULT_CONTENT; })();
const PHOTO_MAP = {};
document.querySelectorAll('[data-orig]').forEach(el => { PHOTO_MAP[el.dataset.orig] = el.getAttribute('src'); });
const mapSrc = src => PHOTO_MAP[src] || src;
const mapPhotos = c => ({ ...c, photos: Object.fromEntries(Object.entries(c.photos).map(([k, v]) => [k, Array.isArray(v) ? v.map(p => ({ ...p, src: mapSrc(p.src) })) : { ...v, src: mapSrc(v.src) }])) });
const clean = (v, max = 200) => v == null ? '' : String(v).replace(/[\\u0000-\\u001f\\u007f]/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, max);
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const realFetch = window.fetch.bind(window);
window.fetch = async (url, opts = {}) => {
  const path = typeof url === 'string' ? url : url.url;
  if (!path.startsWith('/api/')) return realFetch(url, opts);
  await new Promise(r => setTimeout(r, 250));
  const body = opts.body ? JSON.parse(opts.body) : {};
  const headers = opts.headers || {};
  if (path === '/api/hours' && (!opts.method || opts.method === 'GET')) return reply(200, previewHours);
  if (path === '/api/owner-login') return body.password === PREVIEW_PASSWORD ? reply(200, { ok: true }) : reply(401, { error: 'That password did not work.' });
  if (path === '/api/hours') {
    if (headers['x-owner-password'] !== PREVIEW_PASSWORD) return reply(401, { error: 'That password did not work.' });
    const data = { kitchen: { name: body.kitchen.name, address: body.kitchen.address, days: body.kitchen.days }, markets: [], notice: clean(body.notice, 240), updatedAt: new Date().toISOString() };
    const seen = new Set();
    for (const m of body.markets.slice(0, 8)) {
      let id = clean(m.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'market';
      while (seen.has(id) || id === 'kitchen') id = id + '-2';
      seen.add(id);
      data.markets.push({ ...m, id, name: clean(m.name, 80), place: clean(m.place, 80), address: clean(m.address, 120), note: clean(m.note, 200), confirmed: !!m.confirmed });
    }
    if (!isValidHours(data)) return reply(400, { error: 'Something in the form is missing. Check each market has a name, day and times.' });
    previewHours = data; store.set(data);
    return reply(200, data);
  }
  if (path === '/api/orders') {
    if (headers['x-owner-password'] !== PREVIEW_PASSWORD) return reply(401, { error: 'That password did not work.' });
    if (!opts.method || opts.method === 'GET') return reply(200, { orders: [...previewOrders].sort((a, b) => (a.pickup.date + a.createdAt).localeCompare(b.pickup.date + b.createdAt)) });
    const o = previewOrders.find(x => x.id === body.id);
    if (!o) return reply(400, { error: 'Unknown order.' });
    o.status = body.status; saveOrders();
    return reply(200, { id: o.id, status: o.status });
  }
  if (path === '/api/content') {
    if (!opts.method || opts.method === 'GET') return reply(200, mapPhotos(previewContent));
    if (headers['x-owner-password'] !== PREVIEW_PASSWORD) return reply(401, { error: 'That password did not work.' });
    const data = cleanContent(body);
    if (!data.menu.length) return reply(400, { error: 'The menu needs at least one section with one item.' });
    previewContent = data;
    try { localStorage.setItem('gv-preview-content', JSON.stringify(data)); } catch { return reply(500, { error: 'This preview ran out of room for photos. Try a smaller photo.' }); }
    return reply(200, mapPhotos(data));
  }
  if (path === '/api/upload') {
    if (headers['x-owner-password'] !== PREVIEW_PASSWORD) return reply(401, { error: 'That password did not work.' });
    return reply(200, { src: 'data:image/jpeg;base64,' + body.data });
  }
  if (path === '/api/order') {
    const items = (body.items || []).map(l => priceLine(String(l.key || ''), String(l.size || ''), l.qty, previewContent.menu)).filter(Boolean);
    const spot = pickupSpots(previewHours).find(s => s.id === body.spot);
    const fields = {};
    if (!items.length) fields.items = 'Pick at least one item.';
    if (!spot) fields.spot = 'Choose where to pick up.';
    else if (!upcomingDates(previewHours, spot.id, 60, 60).includes(body.date)) fields.date = 'Choose one of the listed pickup days.';
    if (Object.keys(fields).length) return reply(400, { error: 'A few things need fixing.', fields });
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const order = {
      id: 'GV-' + Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''),
      createdAt: new Date().toISOString(), status: 'new', payment: 'Pay at pickup',
      customer: { name: clean(body.name, 80), phone: clean(body.phone, 30) },
      pickup: { spot: spot.id, place: spot.label, address: spot.market ? spot.market.address : previewHours.kitchen.address, date: body.date, dateLabel: prettyDate(body.date), window: spotWindow(previewHours, spot.id, body.date) },
      items, total: items.reduce((sum, i) => sum + i.total, 0), notes: clean(body.notes, 400)
    };
    previewOrders.push(order);
    saveOrders();
    return reply(200, order);
  }
  return reply(404, { error: 'Not found' });
};
`;

const router = `
// Page switching inside the single file.
const TITLES = ${JSON.stringify(titles)};
function go(target, push = true) {
  let [path, anchor] = target.split('#');
  path = path || '/';
  if (path === '/order' || path === '/menu') { path = '/'; anchor = 'menu'; }
  if (!TITLES[path]) path = '/404';
  document.querySelectorAll('[data-route]').forEach(s => { s.hidden = s.dataset.route !== path; });
  document.querySelectorAll('.site-head a[href]').forEach(a => {
    const h = a.getAttribute('href');
    if (h === path && path !== '/') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.title = TITLES[path];
  document.body.classList.toggle('is-dash', path === '/owner');
  if (push) history.pushState(null, '', '#' + path + (anchor ? '~' + anchor : ''));
  loadHours().then(d => { window.__renderSite && window.__renderSite(d); });
  if (path === '/' && window.__refreshCart) window.__refreshCart();
  if (anchor) { const el = document.getElementById(anchor); if (el) { el.scrollIntoView(); return; } }
  window.scrollTo(0, 0);
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (href.startsWith('/') && !href.startsWith('//')) { e.preventDefault(); go(href); }
  else if (href === '#main') { e.preventDefault(); document.getElementById('main').focus(); }
});
window.addEventListener('popstate', () => go((location.hash.slice(1) || '/').replace('~', '#'), false));
window.addEventListener('hashchange', () => go((location.hash.slice(1) || '/').replace('~', '#'), false));
const start = (location.hash.slice(1) || '/').replace('~', '#');
go(start, false);
`;

const inlinePhotos = h => h.replace(/(src|poster)="\/photos\/([a-z0-9-]+\.(jpg|mp4))"/g, (m, attr, f, ext) => {
  const fp = join(root, 'public', 'photos', f);
  return existsSync(fp) ? `${attr}="data:${ext === 'mp4' ? 'video/mp4' : 'image/jpeg'};base64,${readFileSync(fp).toString('base64')}" data-orig="/photos/${f}"` : m;
});
sections = inlinePhotos(sections).replaceAll('src="/logo.png"', `src="data:image/png;base64,${readFileSync(join(root, 'public', 'logo.png')).toString('base64')}"`).replace(/src="\/illo\/([a-z0-9-]+\.webp)"/g, (m, f) => {
  const fp = join(root, 'public', 'illo', f);
  return existsSync(fp) ? `src="data:image/webp;base64,${readFileSync(fp).toString('base64')}"` : m;
});
const LOGO = `data:image/png;base64,${readFileSync(join(root, 'public', 'logo.png')).toString('base64')}`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Grandma Vera's Bakery | Rockville, MD</title>
<meta name="robots" content="noindex">
<link rel="icon" href="data:image/png;base64,${readFileSync(join(root, 'public', 'favicon-64.png')).toString('base64')}">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<style>
${css}
</style>
</head>
<body>
${header.replace('src="/logo.png"', `src="${LOGO}"`)}
<main id="main" tabindex="-1">
${sections}
</main>
${inlinePhotos(footer.replace('src="/logo.png"', `src="${LOGO}"`))}
<script type="module">
let loadHours;
${core}
${render}
${mock}
{
${site}
}
{
${cart}
}
{
${owner}
}
${router}
</script>
</body>
</html>
`;

writeFileSync(join(root, 'preview', 'grandma-veras-preview.html'), html);
console.log('preview written', (html.length / 1024).toFixed(0) + ' KB');
