// Shared by the browser and the API. Hours, markets and menu live here.
// Default hours are only used until Nathaniel saves his own from /owner.

export const TZ = 'America/New_York';

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const DAY_NAMES = {
  sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday',
  thu: 'Thursday', fri: 'Friday', sat: 'Saturday'
};

export const DEFAULT_HOURS = {
  slots: { minutes: 30, max: 0 },
  kitchen: {
    name: 'Our kitchen',
    address: '416 N Stonestreet Ave, Rockville, MD 20850',
    days: {
      mon: { open: true, from: '09:00', to: '14:00' },
      tue: { open: true, from: '09:00', to: '14:00' },
      wed: { open: true, from: '09:00', to: '14:00' },
      thu: { open: true, from: '09:00', to: '14:00' },
      fri: { open: true, from: '09:00', to: '14:00' },
      sat: { open: false, from: '09:00', to: '14:00' },
      sun: { open: false, from: '09:00', to: '14:00' }
    }
  },
  markets: [
    {
      id: 'kensington',
      name: 'Kensington Farmers Market',
      day: 'sat',
      from: '09:00',
      to: '13:00',
      place: 'Historic Train Station',
      address: '3701 Howard Ave, Kensington, MD 20895',
      note: 'Year round.',
      confirmed: false
    },
    {
      id: 'bethesda',
      name: 'Bethesda Central Farm Market',
      day: 'sun',
      from: '09:00',
      to: '13:30',
      place: 'Bethesda Elementary School lot',
      address: '7600 Arlington Rd, Bethesda, MD 20814',
      note: 'Year round. Closes at 1 PM from January to March.',
      confirmed: false
    }
  ],
  notice: '',
  updatedAt: null
};

// Menu, from Grandma Vera's printed menus (December 2026).
const one = price => [{ id: 'each', label: 'Each', price }];
const smLg = (sm, lg) => [{ id: 'small', label: 'Small', price: sm }, { id: 'large', label: 'Large', price: lg }];
const juice = (s, m, l, j) => [{ id: 'small', label: 'Small', price: s }, { id: 'medium', label: 'Medium', price: m }, { id: 'large', label: 'Large', price: l }, { id: 'jumbo', label: 'Jumbo', price: j }];

// Real photos from the bakery, shown next to these items on the menu.
const ITEM_PHOTO = {
  empanadas: { src: '/photos/goods-empanadas.jpg', alt: 'Empanadas stacked in the warmer with handwritten flavor labels' },
  scones: { src: '/photos/goods-scones.jpg', alt: 'Mixed berry and lemon ginger scones' },
  churros: { src: '/photos/goods-churros.jpg', alt: 'Fresh churros on paper' },
  'chocolate-chip-cookie': { src: '/photos/goods-cookies.jpg', alt: 'Chocolate chip cookies in a tray' },
  'coffee-cake': { src: '/photos/goods-coffee-cake.jpg', alt: 'A square of blueberry coffee cake with crumb topping' },
  'turkish-sunrise': { src: '/photos/goods-juice.jpg', alt: 'A cup of fresh pressed orange and carrot juice' }
};

export const MENU = [
  {
    group: 'Savory',
    blurb: 'Baked in our Rockville kitchen.',
    items: [
      {
        id: 'empanadas', name: 'Empanadas', one: 'Empanada', sizes: smLg(3, 8), photo: ITEM_PHOTO.empanadas,
        flavors: [
          { id: 'beef', name: 'Ground beef and potato' },
          { id: 'chicken', name: 'Shredded chicken and sun-dried tomato' },
          { id: 'chorizo', name: 'Chorizo and rice' },
          { id: 'spinach', name: 'Spinach, cheese and potato' },
          { id: 'corn', name: 'Sweet corn and cheese' },
          { id: 'bacon', name: 'Bacon, egg and cheese' },
          { id: 'mushroom', name: 'Shiitake, bella and porcini mushroom' }
        ]
      },
      { id: 'pao-de-queijo', name: 'Pão de queijo', sub: 'Brazilian cheese bread', desc: 'Crisp outside, soft and chewy inside.', sizes: one(2) }
    ]
  },
  {
    group: 'Soups and stews',
    blurb: 'Seasonal soups and specials. Ask what is on this week.',
    items: [
      { id: 'moqueca', name: 'Brazilian fish stew', sub: 'Moqueca', desc: 'The large serves two to three.', sizes: smLg(14, 24) },
      { id: 'lentil', name: 'Red and yellow lentil soup', desc: 'Vegan, with dried apricots and spices.', sizes: smLg(12, 20) },
      { id: 'black-beans', name: 'Brazilian black beans with stewed beef', desc: '', sizes: smLg(14, 24) },
      { id: 'butternut', name: 'Roasted butternut squash soup', desc: 'Seasonal.', sizes: smLg(12, 24) }
    ]
  },
  {
    group: 'Sweets',
    blurb: '',
    items: [
      {
        id: 'scones', name: 'Scones', one: 'Scone', sizes: one(3), photo: ITEM_PHOTO.scones,
        flavors: [
          { id: 'blueberry', name: 'Blueberry' },
          { id: 'mixed-berry', name: 'Mixed berry' },
          { id: 'cranberry-orange', name: 'Cranberry orange' },
          { id: 'raspberry-walnut', name: 'Raspberry walnut' },
          { id: 'lemon-ginger', name: 'Lemon ginger' },
          { id: 'chocolate-oreo', name: 'Chocolate chip Oreo' },
          { id: 'dark-chocolate-espresso', name: 'Dark chocolate espresso' }
        ]
      },
      { id: 'churros', name: 'Churros', desc: '', sizes: one(3), photo: ITEM_PHOTO.churros },
      { id: 'apple-turnover', name: 'Apple turnover', desc: '', sizes: one(4) },
      { id: 'chocolate-chip-cookie', name: 'Chocolate chip cookie', desc: '', sizes: one(3), photo: ITEM_PHOTO['chocolate-chip-cookie'] },
      { id: 'coffee-cake', name: 'Blueberry coffee cake', desc: '', sizes: one(3), photo: ITEM_PHOTO['coffee-cake'] }
    ]
  },
  {
    group: 'Fresh pressed juice',
    blurb: 'Add kale, ginger, beet or carrot to any juice for $1 each.',
    items: [
      { id: 'morning-kick', name: 'Morning Kick', desc: 'Orange, apple, lemon and ginger.', sizes: juice(5, 8, 10, 15) },
      { id: 'green-machine', name: 'Green Machine', desc: 'Apple, kale, lemon and ginger.', sizes: juice(5, 8, 10, 15) },
      { id: 'pure-orange', name: 'Pure Orange', desc: 'Just oranges.', sizes: juice(6, 9, 11, 16) },
      { id: 'boosted', name: 'Boosted', desc: 'Orange, carrot, beet and lemon.', sizes: juice(6, 9, 11, 16) },
      { id: 'turkish-sunrise', name: 'Turkish Sunrise', desc: 'Orange and carrot. Add lemon and ginger at no charge.', sizes: juice(6, 9, 11, 16), photo: ITEM_PHOTO['turkish-sunrise'] }
    ]
  }
];

export const money = n => '$' + (Number.isInteger(n) ? n : n.toFixed(2));

export function priceText(item) {
  return item.sizes.length === 1 ? money(item.sizes[0].price) : item.sizes.map(s => `${s.label} ${money(s.price)}`).join(' · ');
}

// Everything a customer can put in the order form, one line per item or flavor.
export function orderLines(menu = MENU) {
  const out = [];
  for (const g of menu) for (const item of g.items) {
    if (item.hidden) continue;
    if (item.flavors) for (const f of item.flavors) out.push({ key: `${item.id}.${f.id}`, group: g.group, item, flavor: f.name, name: item.one || item.name, sizes: item.sizes });
    else out.push({ key: item.id, group: g.group, item, flavor: '', name: item.name, sizes: item.sizes });
  }
  return out;
}

// How an item can be picked up: hot and ready, frozen to heat at home, or either.
export const SERVE = { hot: 'Hot', frozen: 'Frozen' };
export const SERVE_LONG = { hot: 'Hot, ready to eat', frozen: 'Frozen, to heat at home' };
export const serveOptions = item => (Array.isArray(item && item.serve) ? item.serve.filter(s => SERVE[s]) : []);
// Days of notice an item needs. 1 means order by the day before, the standard.
// Most of an item the bakery can make for one pickup day. 0 means no limit.
export const maxPerDay = item => Math.min(999, Math.max(0, Number.parseInt(item && item.maxPerDay, 10) || 0));
// Stock for one pickup day: a number set for that date, else the every-day number. null means no limit.
export function stockFor(item, ymd) {
  const o = item && item.stock && item.stock[ymd];
  if (o !== undefined && o !== null) return Math.max(0, Number.parseInt(o, 10) || 0);
  return maxPerDay(item) || null;
}
export const itemIdOf = key => String(key).split('.')[0];
// 0 means same day, 1 means order by the day before (the standard).
export const prepDays = item => {
  const n = Number.parseInt(item && item.prepDays, 10);
  return n === 0 ? 0 : Math.min(7, Math.max(1, n || 1));
};
// Same-day orders need this much time before pickup.
export const SAME_DAY_LEAD = 60;
// The hours an item can be picked up on a day: its own hours for that date, else its every-day hours. null means all opening hours.
export function itemWindow(item, ymd) {
  const own = item && item.windows && item.windows[ymd];
  const w = own || (item && item.window);
  return w && w.from && w.to ? [w.from, w.to] : null;
}

export function priceLine(key, sizeId, qty, menu = MENU, serve = '') {
  const line = orderLines(menu).find(l => l.key === key);
  if (!line) return null;
  const size = line.sizes.find(s => s.id === sizeId) || (line.sizes.length === 1 ? line.sizes[0] : null);
  const n = Number.parseInt(qty, 10);
  if (!size || !(n > 0 && n <= 50)) return null;
  const opts = serveOptions(line.item);
  let how = '';
  if (opts.length === 1) how = opts[0];
  else if (opts.length > 1) { if (!opts.includes(serve)) return null; how = serve; }
  const label = line.flavor ? `${line.name}, ${line.flavor}` : line.name;
  const out = { key, name: label, size: line.sizes.length > 1 ? size.label : '', qty: n, price: size.price, total: size.price * n };
  if (how) out.serve = how;
  out.prepDays = prepDays(line.item);
  out.itemId = line.item.id;
  out.sizeId = size.id;
  out.itemName = line.item.name;
  return out;
}

export function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = ((h + 11) % 12) + 1;
  return m ? `${h12}:${String(m).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`;
}

export function fmtRange(from, to) {
  return `${fmtTime(from)} to ${fmtTime(to)}`;
}

// Today's date in Rockville as YYYY-MM-DD.
export function todayYMD(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function dayKey(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function prettyDate(ymd, opts = { weekday: 'long', month: 'long', day: 'numeric' }) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

// Pickup spots built from the current hours data.
export function pickupSpots(data) {
  const spots = [{
    id: 'kitchen',
    label: 'Our kitchen in Rockville',
    detail: data.kitchen.address,
    days: DAYS.filter(k => data.kitchen.days[k] && data.kitchen.days[k].open)
  }];
  for (const m of data.markets) {
    spots.push({ id: m.id, label: m.name, detail: `${DAY_NAMES[m.day]}s, ${fmtRange(m.from, m.to)}`, days: [m.day], market: m });
  }
  return spots;
}

export function spotWindow(data, spotId, ymd) {
  if (spotId === 'kitchen') {
    const d = data.kitchen.days[dayKey(ymd)];
    return d && d.open ? fmtRange(d.from, d.to) : null;
  }
  const m = data.markets.find(x => x.id === spotId);
  return m && m.day === dayKey(ymd) ? fmtRange(m.from, m.to) : null;
}

// Next pickup dates for a spot. Starts tomorrow (one day notice), or later if an item needs more notice.
export function upcomingDates(data, spotId, count = 8, horizon = 42, now = new Date(), minDays = 1, items = []) {
  const out = [];
  const today = todayYMD(now);
  for (let i = Math.max(0, minDays); i <= horizon && out.length < count; i++) {
    const ymd = addDays(today, i);
    if (pickupRange(data, spotId, ymd, items, now)) out.push(ymd);
  }
  return out;
}

// Pickup time slots. minutes 0 means customers just get the whole window.
export function slotSettings(data) {
  const sl = (data && data.slots) || {};
  const minutes = [0, 15, 30, 60].includes(Number(sl.minutes)) ? Number(sl.minutes) : 30;
  const max = Math.min(20, Math.max(0, Number.parseInt(sl.max, 10) || 0));
  return { minutes, max };
}

function windowTimes(data, spotId, ymd) {
  if (spotId === 'kitchen') {
    const d = data.kitchen.days[dayKey(ymd)];
    return d && d.open ? [d.from, d.to] : null;
  }
  const m = data.markets.find(x => x.id === spotId);
  return m && m.day === dayKey(ymd) ? [m.from, m.to] : null;
}

const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toHHMM = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

function nowMinutes(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = t => Number(p.find(x => x.type === t).value);
  return g('hour') * 60 + g('minute');
}

// When pickup is possible that day: the spot's hours, narrowed by any item's own hours, and for today, from an hour from now.
export function pickupRange(data, spotId, ymd, items = [], now = new Date()) {
  const w = windowTimes(data, spotId, ymd);
  if (!w) return null;
  let a = toMin(w[0]); let b = toMin(w[1]);
  for (const it of items) { const r = itemWindow(it, ymd); if (r) { a = Math.max(a, toMin(r[0])); b = Math.min(b, toMin(r[1])); } }
  if (ymd === todayYMD(now)) a = Math.max(a, Math.ceil((nowMinutes(now) + SAME_DAY_LEAD) / 15) * 15);
  return b > a ? [toHHMM(a), toHHMM(b)] : null;
}
export const rangeLabel = r => (r ? fmtRange(r[0], r[1]) : '');

// The start times a customer can pick on that day, like 09:00, 09:30, ... up to the last slot that fits.
export function pickupSlots(data, spotId, ymd, items = [], now = new Date()) {
  const { minutes } = slotSettings(data);
  const w = windowTimes(data, spotId, ymd);
  const r = pickupRange(data, spotId, ymd, items, now);
  if (!minutes || !w || !r) return [];
  const out = [];
  for (let t = toMin(w[0]); t + minutes <= toMin(w[1]); t += minutes) if (t >= toMin(r[0]) && t + minutes <= toMin(r[1])) out.push(toHHMM(t));
  return out;
}

export function isValidHours(data) {
  if (!data || typeof data !== 'object' || !data.kitchen || !Array.isArray(data.markets)) return false;
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const k of DAYS) {
    const d = data.kitchen.days && data.kitchen.days[k];
    if (!d || typeof d.open !== 'boolean' || !t.test(d.from) || !t.test(d.to)) return false;
  }
  if (data.markets.length > 8) return false;
  for (const m of data.markets) {
    if (!m.id || !/^[a-z0-9-]{1,40}$/.test(m.id) || !m.name || !DAYS.includes(m.day) || !t.test(m.from) || !t.test(m.to)) return false;
  }
  return true;
}

/* Words and photos Nathaniel can change from the owner page */
export const COPY_FIELDS = [
  { key: 'announcement', group: 'Announcement', label: 'Announcement bar', type: 'text', hint: 'A thin bar across the very top of the website. Good for holiday hours or a new item. Leave it empty to hide it.' },
  { key: 'heroSince', group: 'Top of the home page', label: 'Small line above the headline', type: 'line' },
  { key: 'heroTitle', group: 'Top of the home page', label: 'Big headline', type: 'text', hint: 'A new line starts a new line. Put *stars* around a word to make it italic.' },
  { key: 'heroSub', group: 'Top of the home page', label: 'Line under the headline', type: 'text' },
  { key: 'storyTitle', group: 'Our story', label: 'Story heading', type: 'line' },
  { key: 'storyDate', group: 'Our story', label: 'Under the story heading', type: 'line' },
  { key: 'storyBody', group: 'Our story', label: 'The story', type: 'long', hint: 'Leave an empty line between paragraphs.' },
  { key: 'signName', group: 'Our story', label: 'Signed by', type: 'line' },
  { key: 'signRole', group: 'Our story', label: 'Under the name', type: 'line' },
  { key: 'menuKicker', group: 'The menu', label: 'Small line above the menu heading', type: 'line' },
  { key: 'menuTitle', group: 'The menu', label: 'Menu heading', type: 'line' },
  { key: 'menuIntro', group: 'The menu', label: 'Line under the menu heading', type: 'text' },
  { key: 'menuFlag', group: 'The menu', label: 'Handwritten note under the menu steps', type: 'line', hint: 'Shows in red, like a marker note. Leave it empty to hide it.' },
  { key: 'marketsTitle', group: 'Markets and Instagram', label: 'Markets heading', type: 'line' },
  { key: 'igLine', group: 'Markets and Instagram', label: 'Instagram line', type: 'line' },
  { key: 'hoursIntro', group: 'Hours page', label: 'Line under the page heading', type: 'text' },
  { key: 'kitchenNote', group: 'Hours page', label: 'About the kitchen', type: 'text' },
  { key: 'marketsNote', group: 'Hours page', label: 'About the markets', type: 'line' },
  { key: 'footerNote', group: 'Bottom of every page', label: 'Note on the Find us card', type: 'text' }
];

export const DEFAULT_COPY = {
  heroSince: 'since 1994',
  heroTitle: "Vera's recipes,\nstill baked by *family*.",
  heroSub: 'Empanadas, cheese bread, scones and fresh pressed juice. Order ahead and pick up in Rockville, or come find us at the market on the weekend.',
  storyTitle: "It started in Vera's kitchen.",
  storyDate: 'Severna Park, 1994',
  storyBody: 'My grandmother Vera opened her restaurant in Severna Park in 1994. For years it was a local favorite, known for her entrees and her European breads and pastries.\n\nI spent my summers in that kitchen, helping her and learning how she did things. When the restaurant closed, we kept baking.\n\nToday I bake from her recipes in Rockville, and you\'ll find us at the Kensington and Bethesda markets every weekend.',
  signName: 'Nathaniel',
  signRole: "Vera's grandson",
  menuKicker: 'The menu',
  menuTitle: 'Order ahead, pick up fresh.',
  menuIntro: "Choose what you'd like right here and collect it at our Rockville kitchen or at the market. You pay online when you order.",
  menuFlag: '',
  marketsTitle: "Weekends, we're at the market.",
  igLine: 'See what came out of the oven this week.',
  footerNote: "A kitchen, not a shop. Order ahead and we'll have it ready.",
  announcement: '',
  hoursIntro: 'Weekdays we are in the kitchen in Rockville. Weekends you will find us at the farmers market.',
  kitchenNote: '416 N Stonestreet Ave, Rockville. We are not a walk-in shop, so this is for picking up orders placed ahead.',
  marketsNote: 'Come say hello, or pre-order and skip the line.'
};

export const PHOTO_SLOTS = [
  { key: 'story1', label: 'Story, big photo' },
  { key: 'story2', label: 'Story, small photo' },
  { key: 'trailer', label: 'Bottom of the page' }
];

export const DEFAULT_PHOTOS = {
  story1: { src: '/photos/story-1.jpg', alt: "Two bakers in white coats behind a counter of bread rolls, baguettes and pastries in Grandma Vera's original bakery", caption: 'from the family album' },
  story2: { src: '/photos/story-2.jpg', alt: "Newspaper vendor spotlight on Grandma Vera's Bakery with a photo of Nathaniel at the market stand", caption: 'we made the paper!' },
  trailer: { src: '/photos/hero-right.jpg', alt: "Grandma Vera's black food trailer at the market, with the empanada warmer, scones and juice in the window", caption: 'Look for the black trailer on weekends.' },
  goods: [
    { src: '/photos/goods-empanadas.jpg', caption: 'Empanadas', alt: 'Empanadas stacked in the warmer with handwritten flavor labels' },
    { src: '/photos/goods-scones.jpg', caption: 'Scones', alt: 'Mixed berry and lemon ginger scones' },
    { src: '/photos/goods-coffee-cake.jpg', caption: 'Blueberry coffee cake', alt: 'A square of blueberry coffee cake with crumb topping' },
    { src: '/photos/goods-juice.jpg', caption: 'Fresh pressed juice', alt: 'A cup of fresh pressed juice with orange and carrot' },
    { src: '/photos/goods-churros.jpg', caption: 'Churros', alt: 'Fresh churros on paper' },
    { src: '/photos/goods-cookies.jpg', caption: 'Chocolate chip cookies', alt: 'Chocolate chip cookies in a tray' }
  ]
};

// ordering: 'soon' shows the menu with "online ordering coming soon"; 'on' turns on the order buttons and checkout.
// payment: 'online' (Square), 'pickup', or 'both' (customer picks).
// For now every order is paid online (Kevin, Dec 28, 2026). Set PAY_ONLY to '' to bring the choice back.
export const PAY_ONLY = 'online';
export const payModeOf = v => PAY_ONLY || (['online', 'pickup', 'both'].includes(v) ? v : 'both');
export const DEFAULT_CONTENT = { schema: 2, ordering: 'soon', payment: payModeOf(''), menu: MENU, copy: DEFAULT_COPY, photos: DEFAULT_PHOTOS, updatedAt: null };
export const MAX_GOODS = 12;

// Brings content saved by an older version of the site up to date.
export function upgradeContent(c) {
  if (!c || typeof c !== 'object') return DEFAULT_CONTENT;
  const out = JSON.parse(JSON.stringify(c));
  if (!out.copy) out.copy = {};
  if (out.ordering !== 'on') out.ordering = 'soon';
  out.payment = payModeOf(out.payment);
  if (out.payment === 'online' && out.copy && out.copy.menuIntro) out.copy = { ...out.copy, menuIntro: out.copy.menuIntro.replace('Nothing is charged online.', 'You pay online when you order.') };
  for (const f of COPY_FIELDS) if (out.copy[f.key] === undefined) out.copy[f.key] = DEFAULT_COPY[f.key];
  if (!out.photos) out.photos = JSON.parse(JSON.stringify(DEFAULT_PHOTOS));
  if (!Array.isArray(out.photos.goods)) out.photos.goods = JSON.parse(JSON.stringify(DEFAULT_PHOTOS.goods));
  if (!out.schema || out.schema < 2) {
    if (out.copy.menuFlag === 'which items can be pre-ordered: to confirm') out.copy.menuFlag = '';
    for (const g of out.menu || []) for (const it of g.items || []) if (!it.photo && ITEM_PHOTO[it.id]) it.photo = { ...ITEM_PHOTO[it.id] };
    out.schema = 2;
  }
  // Savory items and soups can be picked up hot or frozen; the customer chooses.
  if (out.schema < 3) {
    for (const g of out.menu || []) if (/savory|soup|stew/i.test(g.group || '')) for (const it of g.items || []) if (!it.serve) it.serve = ['hot', 'frozen'];
    out.schema = 3;
  }
  return out;
}

export const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

const htmlEsc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Owner text to safe HTML: *word* becomes italic, a new line becomes a line break.
export function fmtCopy(text) {
  return htmlEsc(text).replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');
}
export function fmtParas(text) {
  return String(text || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${fmtCopy(p)}</p>`).join('');
}

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const okSrc = v => typeof v === 'string' && (/^\/photos\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/.test(v) || /^\/api\/photo\?p=photos%2F[A-Za-z0-9._%-]+$/.test(v) || /^https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]+=w1600$/.test(v) || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v));

// Cleans whatever the owner page sends, so the public site never breaks.
export function cleanContent(input) {
  const out = { schema: 3, ordering: input && input.ordering === 'on' ? 'on' : 'soon', payment: payModeOf(input && input.payment), menu: [], copy: {}, photos: {}, updatedAt: new Date().toISOString() };
  const groups = Array.isArray(input && input.menu) ? input.menu.slice(0, 12) : [];
  const usedItems = new Set();
  for (const g of groups) {
    const group = { group: str(g.group, 60) || 'Menu', blurb: str(g.blurb, 200), items: [] };
    for (const it of (Array.isArray(g.items) ? g.items.slice(0, 40) : [])) {
      const name = str(it.name, 80);
      if (!name) continue;
      let id = slug(it.id || name) || 'item';
      while (usedItems.has(id)) id += '-2';
      usedItems.add(id);
      const sizes = [];
      const usedSizes = new Set();
      for (const z of (Array.isArray(it.sizes) ? it.sizes.slice(0, 6) : [])) {
        const price = Math.round(Number(z.price) * 100) / 100;
        if (!(price >= 0 && price <= 1000)) continue;
        const label = str(z.label, 24) || 'Each';
        let sid = slug(label) || 'each';
        while (usedSizes.has(sid)) sid += '-2';
        usedSizes.add(sid);
        const size = { id: sid, label, price };
        const oh = Number.parseInt(z.onHand, 10);
        if (z.onHand !== undefined && z.onHand !== null && z.onHand !== '' && oh >= 0 && oh <= 9999) size.onHand = oh; // in stock right now, matches Square
        sizes.push(size);
      }
      if (!sizes.length) continue;
      const item = { id, name, sizes };
      if (str(it.sub, 60)) item.sub = str(it.sub, 60);
      item.desc = str(it.desc, 240);
      if (str(it.one, 60)) item.one = str(it.one, 60);
      const flavors = [];
      const usedF = new Set();
      for (const f of (Array.isArray(it.flavors) ? it.flavors.slice(0, 30) : [])) {
        const fname = str(f.name, 80);
        if (!fname) continue;
        let fid = slug(f.id || fname) || 'flavor';
        while (usedF.has(fid)) fid += '-2';
        usedF.add(fid);
        flavors.push({ id: fid, name: fname });
      }
      if (flavors.length) item.flavors = flavors;
      if (it.hidden) item.hidden = true;
      const pd = Number.parseInt(it.prepDays, 10);
      if (pd === 0 || (pd > 1 && pd <= 7)) item.prepDays = pd;
      const okW = w => w && typeof w === 'object' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.from) && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.to) && w.from < w.to;
      if (okW(it.window)) item.window = { from: it.window.from, to: it.window.to };
      if (it.windows && typeof it.windows === 'object') {
        const from = addDays(todayYMD(), -1);
        const ws = {};
        for (const [d, w] of Object.entries(it.windows).sort().slice(-200)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && okW(w)) ws[d] = { from: w.from, to: w.to };
        if (Object.keys(ws).length) item.windows = ws;
      }
      const mp = Number.parseInt(it.maxPerDay, 10);
      if (mp > 0 && mp <= 999) item.maxPerDay = mp;
      if (it.stock && typeof it.stock === 'object') {
        const from = addDays(todayYMD(), -1);
        const st = {};
        for (const [d, n] of Object.entries(it.stock).sort().slice(-200)) {
          const v = Number.parseInt(n, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && v >= 0 && v <= 999) st[d] = v;
        }
        if (Object.keys(st).length) item.stock = st;
      }
      const serve = Array.isArray(it.serve) ? ['hot', 'frozen'].filter(x => it.serve.includes(x)) : [];
      if (serve.length) item.serve = serve;
      if (it.photo && okSrc(it.photo.src)) item.photo = { src: it.photo.src, alt: str(it.photo.alt, 200) || name };
      group.items.push(item);
    }
    out.menu.push(group);
  }
  const copy = (input && input.copy) || {};
  for (const f of COPY_FIELDS) out.copy[f.key] = str(copy[f.key] ?? DEFAULT_COPY[f.key], f.type === 'long' ? 2000 : 400);
  const photos = (input && input.photos) || {};
  const photo = (p, d) => ({ src: okSrc(p && p.src) ? p.src : d.src, alt: str(p && p.alt, 200) || d.alt, caption: str(p && p.caption, 120) });
  for (const slot of PHOTO_SLOTS) out.photos[slot.key] = photo(photos[slot.key], DEFAULT_PHOTOS[slot.key]);
  const goods = Array.isArray(photos.goods) ? photos.goods : DEFAULT_PHOTOS.goods;
  out.photos.goods = goods.filter(p => p && okSrc(p.src)).slice(0, MAX_GOODS).map(p => ({ src: p.src, alt: str(p.alt, 200) || str(p.caption, 120) || 'A photo from the bakery', caption: str(p.caption, 120) }));
  return out;
}
