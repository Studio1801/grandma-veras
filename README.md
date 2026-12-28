# Grandma Vera's Bakery

Website for Grandma Vera's Bakery in Rockville, MD. Pickup ordering from the menu, and an owner dashboard at `/owner`.

- `scripts/build.mjs` builds the pages into `public/` (Vercel runs it on every deploy).
- `public/assets/core.js` holds the default menu, words, photos and hours, and the cleaning rules for saved content.
- `public/assets/owner.js` and `owner.css` are the owner dashboard.
- `api/_store.js` stores hours, content, photos and orders in a private Vercel Blob store.
- `api/_data.js` is the one door for menu and orders (`getMenu()`, `createOrder()`), so the source can switch later.
- `scripts/dev.mjs` runs everything locally with in-memory storage: `node scripts/dev.mjs` (the dashboard needs a database and the three settings under Owner sign in).

## Draft, preview and publish

Owner edits to the menu, words, photos and hours save on their own to `draft/content/` and `draft/hours/`.
The live site reads `content/` and `hours/`. Preview shows the site with `?preview=1`, which reads the draft.
Publish copies the draft live. Discard deletes the draft.
Exceptions that go live right away: sold out switches, and order status changes.

## Square (placeholder, not built)

See `api/_square.js`. Nothing connects to Square today. If it happens:
- Menu and prices from Square's Catalog API, orders into Square's Orders API, possibly card payment.
- Use Nathaniel's own authorization (OAuth or an access token he creates). Never store his Square password.
- Test in Square's sandbox first. Square card payments carry normal card fees.
- Not yet confirmed: how new online orders alert him inside Square, and whether photos and sold out switches sync cleanly.

Environment variables on Vercel: see Owner sign in. Optional later: `MENU_SOURCE=square`.

## Ordering rules (Dec 2026)

- **Order ahead**: each menu item has "Order ahead" (1 to 7 days). The website only offers pickup days far enough out for the item that needs the most notice, and `/api/order` checks it again.
- **Pickup times**: Hours has "Time choices every" (none, 15, 30 or 60 minutes) and "Most orders per time". Customers pick a time; full times are greyed out (`GET /api/order?date=&spot=`) and the server re-checks the limit. Default is 30 minutes, no limit.
- **Hot or frozen**: each item can be "Not needed", "Hot only", "Frozen only" or "Customer picks". The choice shows on the customer's ticket, the owner's ticket and the To bake list.
- **Alerts**: "Turn on alerts" on the Orders tab plays a chime and shows a desktop notice for new orders on that device. The tab title shows a count while he is away. Email or text alerts would need a mail or SMS provider, not set up.
- **Download menu**: Menu tab, one row per size. A general spreadsheet, not DoorDash's official import template.
- **Most per day**: each item can have a daily limit. `/api/order` adds up what is already promised for that pickup day (cancelled orders don't count) and refuses orders over it. The cart warns before checkout.
- **Daily stock calendar**: Menu tab, the number beside each item opens it. Every-day number plus single days on a month calendar (own number, or none). Saved live right away through `op: 'stock'`, like sold out.
- **Same day and item pickup hours**: Order ahead can be Same day (pickup at least 60 minutes out). Each item can have every-day pickup hours and per-date hours (`window`, `windows`), set on the stock calendar and saved live with `op: 'times'`. The customer's days and times are narrowed to fit every item in the cart.
- **Live preview panel**: on screens 1200px and wider, Menu and Website show the site beside the editor in a desktop, iPad or phone frame. Edits are posted to the iframe (`gv-content`) as he types, and it scrolls to the part being edited (`gv-focus`). Hide or show it with the buttons; the choice is remembered on the device.

## Storage: Google Sheet (Dec 2026)

Data lives in the Google Sheet "Grandma Vera's Bakery - Website Data" (tabs Orders, Ratings, Store), through its Apps Script web app (`sheets/Code.gs`, with the secret filled in).
- Env: `SHEETS_URL` (the web app's /exec link) and `SHEETS_SECRET` (must match `SECRET` in the script).
- Orders are rows; changing the Status column in the sheet shows in the dashboard. Ratings are rows. Menu, words, photos and hours are JSON in the Store tab.
- Photos go to the Drive folder "Grandma Vera's website photos", shared view-only.
- Without `SHEETS_URL` the server keeps data in memory (local testing only). Demo mode (`public/assets/local.js`) is off.

## Owner sign in

Studio 1801's standard dashboard login, unchanged, in `api/_dash/` and `public/assets/dash-login.*`. Only `_client.js` belongs to this site.

- `/owner` only opens on approved devices. Everyone else gets the normal not found page. A username and password come after that.
- Vercel settings, Production and Preview: `ADMIN_PASSWORD`, `OWNER_PASSWORD`, `DEVICE_KEY` (20 characters or more). Never in code or chat.
- First device: type `DEVICE_KEY` at `/join`, then sign in as `admin`. Others get a link from "Approved devices" at the bottom of the dashboard.
- Nathaniel starts with the username `grandmaveras123` and `OWNER_PASSWORD`, then chooses his own.
- The test site has its own devices and logins (tables `gvt_*`; the live ones are `gvb_*`).
- Private routes use `api/_private.js`.

## Online ordering switch

- Website tab, "Online ordering": "Coming soon: menu only" (the default) or "Taking orders online". It is saved with the content and goes live on Publish.
- Coming soon hides the + buttons, the order bar and checkout, swaps "Order for pickup" links to "See the menu", and shows a call or text line above the menu. `/api/order` also refuses orders while it is off.
- Turn it on once payments are sorted (Square is planned; see `api/_data.js` and `api/_square.js`).

## Square online payments (built, not live)

- Plan: the "Grandma Vera's: Square checkout plan" doc. Code: `api/_square.js`, `api/_payments.js`, `api/order-status.js`, `api/square-webhook.js`, `public/assets/thanks.js`.
- Settings: `SQUARE_ENV` (sandbox or production), `SQUARE_ACCESS_TOKEN` (secret), `SQUARE_LOCATION_ID`, later `SQUARE_WEBHOOK_KEY` (secret). Local testing: `SQUARE_MOCK=1`.
- Dashboard, Website tab: "How customers pay" = their choice, online through Square, or at pickup.
- An online order is saved as `awaiting` and holds its stock and slot for 15 minutes. It becomes `new` once Square says it is paid (thank-you page, webhook, or the dashboard's once-a-minute check), or `expired` and its link is deleted.
- Test mode: anyone signed in to the dashboard on a browser can order on the site while it still says "coming soon" to customers.

## Square item list (dashboard is the master)

- `api/_catalog.js`: each menu item is a Square item, each size a price option ("Regular" when there is one size). Only names and prices go to Square; fillings, hot or frozen, notice, pickup hours, stock and photos stay in the dashboard.
- Publishing sends names and prices to Square. Menu tab, Square panel: "Send to Square", "Check Square", and prices changed in Square listed with "Use $X", which puts them in the draft for the owner to publish.
- The link between menu items and Square items is the Store key `square_map`.
- Test link (branch `square-checkout`) uses `STORE_PREFIX=test_`, so its menu, drafts and Square link never touch the live site. Orders are shared: name test orders "Test Order ..." until this branch is live.
