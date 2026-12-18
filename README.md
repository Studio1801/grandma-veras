# Grandma Vera's Bakery

Website for Grandma Vera's Bakery in Rockville, MD. Pickup ordering from the menu, and an owner page (`/owner`) for hours, markets, menu, words and photos.

- `scripts/build.mjs` builds the pages into `public/` (Vercel runs it on every deploy).
- `public/assets/core.js` holds the default menu, words, photos and hours.
- `api/` stores hours, content, photos and orders in a private Vercel Blob store.
- `scripts/preview.mjs` makes a single-file preview with everything stubbed in the browser.

Environment variables on Vercel: `OWNER_PASSWORD`, `BLOB_READ_WRITE_TOKEN`.
