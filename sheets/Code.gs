/**
 * Grandma Vera's Bakery: website data, kept in this spreadsheet.
 *
 * The website talks to this script. It reads and saves:
 *   Orders   one row per order (the Status column can be changed here or in the dashboard)
 *   Ratings  one row per rating from the review page
 *   Store    the menu, words, photos and hours (edited from the dashboard)
 * Photos uploaded in the dashboard go into a Drive folder named "Grandma Vera's website photos".
 *
 * Setup: Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * Keep SECRET private. The website sends it with every request.
 */
const SECRET = 'PASTE_SECRET_HERE';
const CHUNK = 45000; // a cell holds about 50,000 characters, so long values are split across columns

function doGet() {
  return json({ ok: true, name: "Grandma Vera's website data" });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json({ error: 'Bad request' }); }
  if (req.secret !== SECRET) return json({ error: 'Not allowed' });
  try {
    return json({ ok: true, result: run(req) });
  } catch (err) {
    return json({ error: String(err && err.message || err) });
  }
}

function run(req) {
  switch (req.action) {
    case 'get': return getKeys(req.keys || []);
    case 'set': return withLock(() => setKeys(req.values || {}));
    case 'del': return withLock(() => delKeys(req.keys || []));
    case 'orders.version': return Number(PropertiesService.getScriptProperties().getProperty('ordersV') || 0);
    case 'orders.list': return listOrders(req.from || '');
    case 'orders.add': return withLock(() => addOrder(req.order));
    case 'orders.status': return withLock(() => setStatus(req.id, req.status));
    case 'orders.delete': return withLock(() => deleteOrder(req.id));
    case 'ratings.add': return withLock(() => addRating(req.id, req.rating));
    case 'ratings.list': return listRatings();
    case 'photo.save': return savePhoto(req.name, req.type, req.data);
    default: throw new Error('Unknown action');
  }
}

/* Store tab: key | updated | value split over columns C onward */
function store() { return sheet('Store', ['Key', 'Updated', 'Value (website settings, edit from the dashboard)']); }

function getKeys(keys) {
  const cache = CacheService.getScriptCache();
  const out = {};
  const missing = [];
  keys.forEach(k => { const c = cache.get('k:' + k); if (c !== null) out[k] = c === '' ? null : c; else missing.push(k); });
  if (missing.length) {
    const rows = store().getDataRange().getValues();
    missing.forEach(k => {
      const row = rows.find(r => r[0] === k);
      const val = row ? row.slice(2).join('') : '';
      out[k] = val || null;
      if (val.length < 90000) cache.put('k:' + k, val, 21600);
    });
  }
  return out;
}

function setKeys(values) {
  const sh = store();
  const rows = sh.getDataRange().getValues();
  const cache = CacheService.getScriptCache();
  Object.keys(values).forEach(k => {
    const val = values[k] === null ? '' : String(values[k]);
    const parts = [];
    for (let i = 0; i < val.length; i += CHUNK) parts.push(val.slice(i, i + CHUNK));
    if (!parts.length) parts.push('');
    let r = rows.findIndex(x => x[0] === k);
    if (r < 0) { sh.appendRow([k]); r = sh.getLastRow() - 1; rows.push([k]); }
    const rowNum = r + 1;
    if (sh.getMaxColumns() < parts.length + 2) sh.insertColumnsAfter(sh.getMaxColumns(), parts.length + 2 - sh.getMaxColumns());
    sh.getRange(rowNum, 3, 1, sh.getMaxColumns() - 2).clearContent();
    sh.getRange(rowNum, 1, 1, parts.length + 2).setValues([[k, new Date()].concat(parts)]);
    if (val.length < 90000) cache.put('k:' + k, val, 21600); else cache.remove('k:' + k);
  });
  return true;
}

function delKeys(keys) {
  const sh = store();
  const rows = sh.getDataRange().getValues();
  const cache = CacheService.getScriptCache();
  for (let i = rows.length - 1; i >= 1; i--) if (keys.indexOf(rows[i][0]) >= 0) sh.deleteRow(i + 1);
  keys.forEach(k => cache.put('k:' + k, '', 21600));
  return true;
}

/* Orders tab */
const ORDER_HEAD = ['Order ID', 'Placed', 'Status', 'Name', 'Phone', 'Email', 'Pickup at', 'Pickup date', 'Pickup time', 'Items', 'Total ($)', 'Notes', 'Data (used by the website)'];
function orders() { return sheet('Orders', ORDER_HEAD); }
function bumpOrders() {
  const p = PropertiesService.getScriptProperties();
  p.setProperty('ordersV', String(Number(p.getProperty('ordersV') || 0) + 1));
}

function addOrder(o) {
  const items = (o.items || []).map(i => i.qty + ' x ' + i.name + (i.size ? ' (' + i.size + ')' : '') + (i.serve ? ', ' + i.serve : '')).join('; ');
  orders().appendRow([o.id, new Date(o.createdAt || Date.now()), o.status || 'new', o.customer.name, o.customer.phone, o.customer.email || '',
    o.pickup.place, o.pickup.date, o.pickup.timeLabel || o.pickup.window || '', items, o.total, o.notes || '', JSON.stringify(o)]);
  bumpOrders();
  return o;
}

function listOrders(from) {
  const rows = orders().getDataRange().getValues().slice(1);
  const out = [];
  rows.forEach(r => {
    if (!r[0] || !r[12]) return;
    let o;
    try { o = JSON.parse(r[12]); } catch (err) { return; }
    if (from && String(o.pickup && o.pickup.date) < from) return;
    o.status = String(r[2] || o.status || 'new'); // the Status column wins, so edits in the sheet show in the dashboard
    out.push(o);
  });
  return out;
}

function findOrderRow(id) {
  const ids = orders().getRange(1, 1, orders().getLastRow(), 1).getValues();
  for (let i = 1; i < ids.length; i++) if (ids[i][0] === id) return i + 1;
  return 0;
}

function setStatus(id, status) {
  const row = findOrderRow(id);
  if (!row) return false;
  orders().getRange(row, 3).setValue(status);
  bumpOrders();
  return true;
}

function deleteOrder(id) {
  const row = findOrderRow(id);
  if (!row) return false;
  orders().deleteRow(row);
  bumpOrders();
  return true;
}

// Editing the Status column by hand also tells the dashboard to refresh.
function onEdit(e) {
  if (e && e.range && e.range.getSheet().getName() === 'Orders' && e.range.getColumn() <= 3 && e.range.getLastColumn() >= 3) bumpOrders();
}

/* Ratings tab */
function ratings() { return sheet('Ratings', ['Order ID', 'Stars', 'Comment', 'Received']); }
function addRating(id, r) {
  const sh = ratings();
  const ids = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues().map(x => x[0]);
  if (ids.indexOf(id) > 0) return false;
  sh.appendRow([id, r.stars, r.note || '', new Date(r.at || Date.now())]);
  return true;
}
function listRatings() {
  return ratings().getDataRange().getValues().slice(1).filter(r => r[0]).map(r => ({
    id: String(r[0]), stars: Number(r[1]), note: String(r[2] || ''), at: r[3] instanceof Date ? r[3].toISOString() : String(r[3])
  }));
}

/* Photos go to a Drive folder and are shared as view-only so the website can show them */
function savePhoto(name, type, data) {
  const folders = DriveApp.getFoldersByName("Grandma Vera's website photos");
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("Grandma Vera's website photos");
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), type, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { id: file.getId(), src: 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1600' };
}

/* Helpers */
function sheet(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); sh.setFrozenRows(1); }
  return sh;
}
function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor (select "authorize" and press Run) to grant access before deploying.
function authorize() {
  sheet('Orders', ORDER_HEAD); ratings(); store();
  DriveApp.getRootFolder();
  Logger.log('Ready.');
}
