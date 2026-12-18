// Builds the static pages into ../public. Run: node scripts/build.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { MENU, priceText, money, DEFAULT_COPY as C, DEFAULT_PHOTOS as P, fmtCopy, fmtParas } from '../public/assets/core.js';
import { ORNAMENT, sheetsHTML, goodsHTML } from '../public/assets/render.js';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const v = Date.now().toString(36);

const PHONE = '240-994-6434';
const EMAIL = 'GrandmaVeras@gmail.com';
const IG = 'https://www.instagram.com/veras_gvb/';
const FB = 'https://www.facebook.com/Verasbakery94';
const ADDRESS = '416 N Stonestreet Ave, Rockville, MD 20850';

const MARK = `<svg class="mark" viewBox="0 0 64 44" aria-hidden="true" focusable="false"><path d="M32 1.5 62.5 22 32 42.5 1.5 22Z" fill="none" stroke="#3f7350" stroke-width=".9"/><path d="M32 6 56 22 32 38 8 22Z" fill="none" stroke="#dccf45" stroke-width="2.4" stroke-linejoin="round"/><circle cx="32" cy="22" r="11.8" fill="#262b5e"/><path d="M21.5 26.5 Q30 22.5 41 16.5" stroke="#f4ecd2" stroke-width=".9" fill="none" stroke-linecap="round"/><ellipse cx="29.86" cy="21.50" rx="1.9" ry=".95" transform="rotate(-58.9 29.86 21.50)" fill="#e9d98f"/><ellipse cx="30.58" cy="22.92" rx="1.9" ry=".95" transform="rotate(5.1 30.58 22.92)" fill="#e9d98f"/><ellipse cx="31.78" cy="20.51" rx="1.9" ry=".95" transform="rotate(-59.2 31.78 20.51)" fill="#e9d98f"/><ellipse cx="32.51" cy="21.92" rx="1.9" ry=".95" transform="rotate(4.8 32.51 21.92)" fill="#e9d98f"/><ellipse cx="33.76" cy="19.48" rx="1.9" ry=".95" transform="rotate(-59.6 33.76 19.48)" fill="#e9d98f"/><ellipse cx="34.50" cy="20.89" rx="1.9" ry=".95" transform="rotate(4.4 34.50 20.89)" fill="#e9d98f"/><ellipse cx="35.79" cy="18.41" rx="1.9" ry=".95" transform="rotate(-59.9 35.79 18.41)" fill="#e9d98f"/><ellipse cx="36.53" cy="19.81" rx="1.9" ry=".95" transform="rotate(4.1 36.53 19.81)" fill="#e9d98f"/><ellipse cx="37.87" cy="17.29" rx="1.9" ry=".95" transform="rotate(-60.2 37.87 17.29)" fill="#e9d98f"/><ellipse cx="38.62" cy="18.70" rx="1.9" ry=".95" transform="rotate(3.8 38.62 18.70)" fill="#e9d98f"/><ellipse cx="40.00" cy="16.14" rx="1.9" ry=".95" transform="rotate(-60.4 40.00 16.14)" fill="#e9d98f"/><ellipse cx="40.75" cy="17.54" rx="1.9" ry=".95" transform="rotate(3.6 40.75 17.54)" fill="#e9d98f"/><path d="M41.0 16.5 l3.68 -3.39" stroke="#e9d98f" stroke-width=".5" stroke-linecap="round"/><path d="M41.0 16.5 l4.21 -2.69" stroke="#e9d98f" stroke-width=".5" stroke-linecap="round"/><path d="M41.0 16.5 l4.62 -1.92" stroke="#e9d98f" stroke-width=".5" stroke-linecap="round"/></svg>`;
const ARROW = `<svg class="hand-arrow" viewBox="0 0 40 34" aria-hidden="true"><path d="M3 4c9-2 19 0 25 7s7 13 6 19" /><path d="M27 24l7 7 4-9" /></svg>`;

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A photo slot. Drop a file at /photos/<file> and it replaces the note.
const slot = (file, alt, note, cls = '', opts = {}) => `<figure class="slot ${cls}">
  ${opts.video
    ? `<video src="/photos/${opts.video}" poster="/photos/${file}" autoplay muted loop playsinline preload="metadata" aria-label="${esc(alt)}"></video>`
    : `<img src="/photos/${file}" alt="${esc(alt)}" ${opts.eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${opts.pos ? ` style="object-position:${opts.pos}"` : ''} onerror="this.remove()">`}
  <figcaption class="slot-note" aria-hidden="true"><b>Photo needed</b>${esc(note)}</figcaption>
</figure>`;

const arrow = (href, text, cls = '') => `<a class="arrow-link ${cls}" href="${href}">${text}<span class="arrow" aria-hidden="true"></span></a>`;

const header = current => {
  const link = (href, text) => `<a href="${href}"${current === href ? ' aria-current="page"' : ''}>${text}</a>`;
  return `<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="wrap">
    <nav class="nav" aria-label="Main">
      ${link('/#menu', 'Menu')}
      ${link('/hours', 'Hours and markets')}
      ${link('/#story', 'Our story')}
      <a class="nav-order" href="/#menu">Order for pickup</a>
    </nav>
    <a class="brand" href="/" aria-label="Grandma Vera's Bakery, home">
      <img class="mark" src="/logo.png" width="290" height="238" alt="">
      <span class="brand-name">Grandma Vera's <span>Bakery</span></span>
    </a>
    ${arrow('/#menu', 'Order for pickup', 'head-order')}
  </div>
</header>`;
};

const footer = `<footer class="site-foot">
  <div class="wrap foot-grid">
    <figure class="foot-photo" data-photo="trailer">
      <img src="${P.trailer.src}" loading="lazy" decoding="async" alt="${esc(P.trailer.alt)}">
      <figcaption>${esc(P.trailer.caption)}</figcaption>
    </figure>
    <article class="sheet foot-card" aria-labelledby="find-us">
      <h2 class="sheet-title" id="find-us">Find us</h2>
      ${ORNAMENT}
      <ul class="foot-rows" data-foot-hours>
        <li><span>Kitchen pickup</span><span class="leader" aria-hidden="true"></span><span>Mon to Fri, 9 AM to 2 PM</span></li>
        <li><span>Kensington Farmers Market</span><span class="leader" aria-hidden="true"></span><span>Saturdays, 9 AM to 1 PM</span></li>
        <li><span>Bethesda Central Farm Market</span><span class="leader" aria-hidden="true"></span><span>Sundays, 9 AM to 1:30 PM</span></li>
      </ul>
      <ul class="foot-rows">
        <li><span>Call</span><span class="leader" aria-hidden="true"></span><a href="tel:+12409946434">${PHONE}</a></li>
        <li><span>Write</span><span class="leader" aria-hidden="true"></span><a href="mailto:${EMAIL}">${EMAIL}</a></li>
        <li><span>Instagram</span><span class="leader" aria-hidden="true"></span><a href="${IG}" rel="noopener">@veras_gvb</a></li>
        <li><span>Facebook</span><span class="leader" aria-hidden="true"></span><a href="${FB}" rel="noopener">Verasbakery94</a></li>
      </ul>
      <p class="foot-address"><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}" rel="noopener">416 N Stonestreet Ave, Rockville, MD 20850</a><br><i data-copy="footerNote">${fmtCopy(C.footerNote)}</i></p>
    </article>
  </div>
  <div class="wrap foot-base">
    <span class="foot-sign"><img class="mark" src="/logo.png" width="290" height="238" alt="" loading="lazy"><span>Grandma Vera's Bakery, family recipes since 1994</span></span>
    <nav aria-label="Legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/owner" rel="nofollow">Owner sign in</a></nav>
  </div>
</footer>`;

const page = ({ path, title, description, body, scripts = ['site.js'], noindex = false, bare = false }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex, nofollow">' : `<link rel="canonical" href="https://grandma-veras-bakery.vercel.app${path === '/' ? '' : path}">`}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#2f4b3c">
<link rel="icon" href="/favicon-64.png" sizes="64x64" type="image/png">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="preload" href="https://cdn.jsdelivr.net/npm/@fontsource/alegreya@5.3.1/files/alegreya-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="https://cdn.jsdelivr.net/npm/@fontsource/alegreya@5.3.1/files/alegreya-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css?v=${v}">
${scripts.map(s => `<script type="module" src="/assets/${s}?v=${v}"></script>`).join('\n')}
</head>
<body>
${bare ? '' : header(path)}
<main id="main">
${body}
</main>
${bare ? '' : footer}
</body>
</html>
`;

/* Home */

const home = page({
  path: '/',
  title: "Grandma Vera's Bakery | Rockville, MD",
  description: "Family recipes since 1994. Empanadas, Brazilian cheese bread, scones, soups and fresh pressed juice. Order online for pickup at our Rockville kitchen or at the Kensington and Bethesda farmers markets.",
  scripts: ['site.js', 'cart.js'],
  body: `<section class="hero" aria-labelledby="hero-title">
  <div class="hero-art" aria-hidden="true">
    <img class="illo desk" src="/illo/rolling-pin.webp" alt="" aria-hidden="true" style="--x:2.5%;--y:7%;--w:12.5%;--r:-22deg;">
    <img class="illo" src="/illo/empanada.webp" alt="" aria-hidden="true" style="--x:15%;--y:6%;--w:12.5%;--r:8deg;--mx:3%;--my:3%;--mw:36%;">
    <img class="illo" src="/illo/pao-de-queijo.webp" alt="" aria-hidden="true" style="--x:3%;--y:37%;--w:10.5%;--r:0deg;--mx:36%;--my:80%;--mw:27%;">
    <img class="illo desk" src="/illo/churros.webp" alt="" aria-hidden="true" style="--x:13.5%;--y:42%;--w:12.5%;--r:-12deg;">
    <img class="illo desk" src="/illo/blueberries.webp" alt="" aria-hidden="true" style="--x:5%;--y:70%;--w:9%;--r:6deg;">
    <img class="illo desk" src="/illo/coffee-cake.webp" alt="" aria-hidden="true" style="--x:16.5%;--y:71%;--w:9.5%;--r:-4deg;">
    <img class="illo" src="/illo/wheat.webp" alt="" aria-hidden="true" style="--x:89.5%;--y:3%;--w:7.5%;--r:16deg;--mx:87%;--my:7%;--mw:11%;">
    <img class="illo" src="/illo/orange.webp" alt="" aria-hidden="true" style="--x:74.5%;--y:8%;--w:10.5%;--r:-6deg;--mx:56%;--my:4%;--mw:25%;">
    <img class="illo" src="/illo/juice.webp" alt="" aria-hidden="true" style="--x:87%;--y:33%;--w:8.5%;--r:5deg;--mx:4%;--my:78%;--mw:21%;">
    <img class="illo desk" src="/illo/scone.webp" alt="" aria-hidden="true" style="--x:74%;--y:41%;--w:10.5%;--r:4deg;">
    <img class="illo" src="/illo/moqueca.webp" alt="" aria-hidden="true" style="--x:81%;--y:66%;--w:14%;--r:-3deg;--mx:66%;--my:79%;--mw:31%;">
    <img class="illo desk" src="/illo/ginger.webp" alt="" aria-hidden="true" style="--x:72.5%;--y:74%;--w:9%;--r:10deg;">
  </div>
  <div class="hero-copy">
    <p class="hand-note hero-since" data-copy="heroSince">${fmtCopy(C.heroSince)}</p>
    <h1 id="hero-title" data-copy="heroTitle">${fmtCopy(C.heroTitle)}</h1>
    <p class="hero-sub" data-copy="heroSub">${fmtCopy(C.heroSub)}</p>
    ${arrow('/#menu', 'Order for pickup')}
  </div>
  <a class="hero-down" href="/#story">how it all started ${ARROW}</a>
</section>

<section class="today" aria-live="polite">
  <div class="wrap">
    <div>
      <div class="today-label" data-today-label>Today</div>
      <p class="today-text" data-today-text>Kitchen pickup Monday to Friday, 9 AM to 2 PM.</p>
    </div>
    <a class="btn light" href="/#menu">Order for pickup</a>
  </div>
</section>

<section class="story" id="story">
  <div class="wrap">
    <div class="text">
      <h2 class="story-head" data-copy="storyTitle">${fmtCopy(C.storyTitle)}</h2>
      <p class="story-date" data-copy="storyDate">${fmtCopy(C.storyDate)}</p>
      <div class="body-copy story-copy" data-copy="storyBody" data-format="paras">${fmtParas(C.storyBody)}</div>
      <p class="signoff"><span class="sign-name" data-copy="signName">${fmtCopy(C.signName)}</span><span data-copy="signRole">${fmtCopy(C.signRole)}</span></p>
      ${arrow('/hours', 'Come find us at the market')}
    </div>
    <div class="story-photos">
      <figure class="story-photo" data-photo="story1">
        <img src="${P.story1.src}" loading="lazy" decoding="async" alt="${esc(P.story1.alt)}">
        <figcaption>${esc(P.story1.caption)}</figcaption>
      </figure>
      <figure class="story-clip" data-photo="story2">
        <img src="${P.story2.src}" loading="lazy" decoding="async" alt="${esc(P.story2.alt)}">
        <figcaption>${esc(P.story2.caption)}</figcaption>
      </figure>
    </div>
  </div>
</section>

<section class="menu-board" id="menu">
  <div class="wrap">
    <header class="board-head">
      <p class="board-kicker" data-copy="menuKicker">${fmtCopy(C.menuKicker)}</p>
      <h2 class="sec-head" data-copy="menuTitle">${fmtCopy(C.menuTitle)}</h2>
      <p data-copy="menuIntro">${fmtCopy(C.menuIntro)}</p>
      <ol class="how">
        <li><b>1</b>Tap <span class="plus-chip" aria-hidden="true">+</span> to add</li>
        <li><b>2</b>Pick a spot and a day</li>
        <li><b>3</b>Pay when you pick up</li>
      </ol>
      <p class="hand-note board-flag" data-copy="menuFlag">${fmtCopy(C.menuFlag)}</p>
    </header>
    <div class="sheets" data-sheets>${sheetsHTML(MENU)}</div>
  </div>
</section>



<section class="markets">
  <div class="wrap">
    <div class="text">
      <h2 class="sec-head" data-copy="marketsTitle">${fmtCopy(C.marketsTitle)}</h2>
      <ul class="market-lines" data-market-lines>
        <li><span class="day">Saturday</span><div><strong>Kensington Farmers Market</strong><span>9 AM to 1 PM, Historic Train Station</span></div></li>
        <li><span class="day">Sunday</span><div><strong>Bethesda Central Farm Market</strong><span>9 AM to 1:30 PM, Bethesda Elementary School lot</span></div></li>
      </ul>
      ${arrow('/hours', 'Hours and markets')}
    </div>
    <div class="goods" data-goods>
      ${goodsHTML(P.goods)}
    </div>
  </div>
</section>

<section class="ig">
  <div class="wrap">
    <p data-copy="igLine">${fmtCopy(C.igLine)}</p>
    ${arrow(IG, '@veras_gvb on Instagram')}
  </div>
</section>`
});

/* Hours */
const hoursBody = `<section class="page-head">
  <div class="wrap">
    <h1>Hours and markets</h1>
    <p>Weekdays we are in the kitchen in Rockville. Weekends you will find us at the farmers market.</p>
  </div>
</section>
<div class="wrap">
  <div data-notice></div>
  <div class="hours-grid">
    <section aria-labelledby="kitchen-h">
      <h2 class="block-title" id="kitchen-h">The kitchen</h2>
      <p class="block-sub">416 N Stonestreet Ave, Rockville. We are not a walk-in shop, so this is for picking up orders placed ahead.</p>
      <table class="hours-table" data-hours-table>
        <caption class="sr-only">Kitchen pickup hours</caption>
        <tbody>
          ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(d => `<tr><th scope="row">${d}</th><td>9 AM to 2 PM</td></tr>`).join('')}
          <tr class="is-closed"><th scope="row">Saturday</th><td>At the market</td></tr>
          <tr class="is-closed"><th scope="row">Sunday</th><td>At the market</td></tr>
        </tbody>
      </table>
      <p style="margin-top:22px">${arrow('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(ADDRESS), 'Directions to the kitchen')}</p>
    </section>
    <section aria-labelledby="markets-h">
      <h2 class="block-title" id="markets-h">At the market</h2>
      <p class="block-sub">Come say hello, or pre-order and skip the line.</p>
      <div data-markets></div>
    </section>
  </div>
</div>`;

const hours = page({
  path: '/hours', title: "Hours and markets | Grandma Vera's Bakery",
  description: "Kitchen pickup hours in Rockville, MD, and where to find Grandma Vera's at the Kensington and Bethesda farmers markets on weekends.",
  scripts: ['site.js'], body: hoursBody
});

/* Owner */
const ownerBody = `<div class="dash-app" data-owner>
  <div class="dash-login" data-login-wrap>
    <form class="dash-login-card" data-login>
      <img class="dash-login-logo" src="/logo.png" width="290" height="238" alt="">
      <h1>Grandma Vera's</h1>
      <p class="dash-login-sub">Sign in to manage orders, the menu and the website.</p>
      <div class="field">
        <label for="pw">Password</label>
        <input id="pw" type="password" autocomplete="current-password" required>
        <p class="err" data-login-err></p>
      </div>
      <button class="btn wide" type="submit">Sign in</button>
      <a class="dash-login-back" href="/">Back to the website</a>
    </form>
  </div>
  <div class="dash" data-dash hidden>
    <aside class="dash-side">
      <a class="dash-brand" href="/" target="_blank" rel="noopener"><img src="/logo.png" width="290" height="238" alt=""><span>Grandma Vera's<small>Owner</small></span></a>
      <nav class="dash-nav" aria-label="Dashboard">
        <button type="button" data-view="today">Today</button>
        <button type="button" data-view="orders">Orders <span class="dash-badge" data-new-count hidden></span></button>
        <button type="button" data-view="menu">Menu</button>
        <button type="button" data-view="hours">Hours and markets</button>
        <button type="button" data-view="words">Words</button>
        <button type="button" data-view="photos">Photos</button>
      </nav>
      <div class="dash-side-foot">
        <a href="/" target="_blank" rel="noopener">View website <span aria-hidden="true">\u2197</span></a>
        <button type="button" data-signout>Sign out</button>
      </div>
    </aside>
    <div class="dash-main" id="dash-main" tabindex="-1">
      <section class="dash-view" data-v="today"></section>
      <section class="dash-view" data-v="orders" hidden></section>
      <section class="dash-view" data-v="menu" hidden></section>
      <section class="dash-view" data-v="hours" hidden>
        <header class="dash-head"><div><h1>Hours and markets</h1><p>Kitchen pickup hours, a short note for customers, and your weekend markets.</p></div></header>
        <form data-editor novalidate></form>
      </section>
      <section class="dash-view" data-v="words" hidden>
        <header class="dash-head"><div><h1>Words</h1><p>The main text on the home page. Changes show as soon as you save.</p></div></header>
        <form data-words-editor novalidate></form>
      </section>
      <section class="dash-view" data-v="photos" hidden>
        <header class="dash-head"><div><h1>Photos</h1><p>Swap any photo on the home page. Big phone photos are fine, they get shrunk before upload.</p></div></header>
        <form data-photos-editor novalidate></form>
      </section>
    </div>
  </div>
  <aside class="dash-panel" data-panel hidden aria-modal="true" role="dialog" aria-labelledby="panel-title"></aside>
  <div class="dash-shade" data-panel-shade hidden></div>
  <p class="dash-toast" data-toast role="status" aria-live="polite"></p>
</div>`;

const owner = page({
  path: '/owner', title: "Owner | Grandma Vera's Bakery", description: 'Owner dashboard.',
  scripts: ['owner.js'], noindex: true, bare: true, body: ownerBody
});

/* Legal */
const privacy = page({
  path: '/privacy', title: "Privacy | Grandma Vera's Bakery", description: "How Grandma Vera's Bakery handles the details you give us when you order.",
  body: `<section class="page-head"><div class="wrap"><h1>Privacy</h1><p>Last updated December 2026. Draft for review.</p></div></section>
<div class="wrap prose">
  <p>Grandma Vera's Bakery is a small family business in Rockville, Maryland. This page explains what we collect when you order through this website and what we do with it.</p>
  <h2>What we collect</h2>
  <ul>
    <li>Your name and phone number, so we know whose order it is and can reach you about it.</li>
    <li>What you ordered, where and when you plan to pick it up, and any note you add.</li>
  </ul>
  <p>We do not take payment on this website, so we never see your card details here.</p>
  <h2>How we use it</h2>
  <p>Only to prepare your order and contact you about it. We do not sell or share your details, and we do not send marketing messages unless you ask us to.</p>
  <h2>How long we keep it</h2>
  <p>We keep order records for up to a year so we can help with any question about a past order, then delete them.</p>
  <h2>Cookies</h2>
  <p>This website does not use tracking or advertising cookies.</p>
  <h2>Questions</h2>
  <p>Call us at <a href="tel:+12409946434">${PHONE}</a> or email <a href="mailto:${EMAIL}">${EMAIL}</a> and we will update or delete your details.</p>
</div>`
});

const terms = page({
  path: '/terms', title: "Terms | Grandma Vera's Bakery", description: "Terms for ordering from Grandma Vera's Bakery.",
  body: `<section class="page-head"><div class="wrap"><h1>Terms</h1><p>Last updated December 2026. Draft for review.</p></div></section>
<div class="wrap prose">
  <h2>Ordering</h2>
  <p>Orders placed on this website are for pickup only. We do not deliver. Please order at least one day ahead.</p>
  <h2>Paying</h2>
  <p>You pay when you pick up your order. Prices are those listed on the day you collect.</p>
  <h2>Changes and cancellations</h2>
  <p>If you need to change or cancel an order, call us at <a href="tel:+12409946434">${PHONE}</a> as early as you can. If we cannot fill an order, we will call you.</p>
  <h2>Pickup</h2>
  <p>Please collect your order during the hours shown for your pickup spot. Orders not picked up by the end of that day may not be held.</p>
  <h2>Allergies</h2>
  <p>Our kitchen handles common allergens, including wheat, dairy and eggs. If you have an allergy, call us before you order.</p>
  <h2>Contact</h2>
  <p>Grandma Vera's Bakery, ${ADDRESS}. <a href="tel:+12409946434">${PHONE}</a>.</p>
</div>`
});

/* 404 */
const notFound = page({
  path: '/404', title: "Page not found | Grandma Vera's Bakery", description: 'Page not found.', noindex: true,
  body: `<section class="lost"><div class="wrap">
  <h1>This one didn't rise.</h1>
  <p>We could not find that page. It may have moved, or the link has a typo.</p>
  <a class="btn" href="/">Back to the bakery</a>
  <p style="margin-top:22px">${arrow('/#menu', 'Or start an order')}</p>
</div></section>`
});

const pages = { 'index.html': home, 'hours.html': hours, 'owner.html': owner, 'privacy.html': privacy, 'terms.html': terms, '404.html': notFound };
for (const [name, html] of Object.entries(pages)) writeFileSync(join(out, name), html);
console.log('built', Object.keys(pages).join(', '));
