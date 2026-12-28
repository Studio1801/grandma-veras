// The rating page a customer reaches from the thank-you text: /review?o=GV-XXXXX&n=Maria
// Stars and a note go to the bakery. Everyone, whatever they rated, also gets the button to post on Google.
import './local.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const q = new URLSearchParams(location.search);
const id = q.get('o') || '';
const name = (q.get('n') || '').replace(/[^\p{L}' -]/gu, '').slice(0, 30);
const WORDS = ['', 'Not good', 'Could be better', 'Good', 'Really good', 'Loved it'];
const box = $('[data-review]');
let stars = 0;
let link = '';
let note = '';
// A bare Google Place ID becomes the link that opens Google's write-a-review box directly.
const googleLink = v => (/^ChIJ[\w-]{10,}$/.test(v) ? `https://search.google.com/local/writereview?placeid=${v}` : v);

const star = n => `<button type="button" class="rv-star" data-star="${n}" role="radio" aria-checked="false" tabindex="${n === 1 ? 0 : -1}" aria-label="${n} ${n === 1 ? 'star' : 'stars'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg></button>`;

function thanks() {
  box.innerHTML = `<h1>Thank you${name ? `, ${esc(name)}` : ''}.</h1>
    <p class="rv-lede">Nathaniel reads every one of these.</p>
    ${link ? `<div class="rv-google"><p>Would you share it on Google too? For a small family bakery, it helps more than you know.</p>
      <a class="btn" href="${esc(googleLink(link))}" target="_blank" rel="noopener" data-google>Post a review on Google</a>
      ${note ? '<p class="rv-copied" data-copied>We\u2019ll copy your comment, so you can paste it there.</p>' : ''}</div>` : ''}
    <p class="rv-back"><a href="/">Back to Grandma Vera's</a></p>`;
}

function form() {
  box.innerHTML = `<h1>How was your order${name ? `, ${esc(name)}` : ''}?</h1>
    <p class="rv-lede">Thank you for picking up from Grandma Vera's. Tap the stars.</p>
    <div class="rv-stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map(star).join('')}</div>
    <p class="rv-word" data-word aria-live="polite">&nbsp;</p>
    <label class="rv-note-lbl" for="rv-note">Anything you'd like to tell us? <span>Only the bakery sees this</span></label>
    <textarea id="rv-note" rows="3" maxlength="600" placeholder="The empanadas were still warm when we got home."></textarea>
    <p class="rv-err" data-err role="alert"></p>
    <button type="button" class="btn rv-send" data-send>Send</button>`;
}

function paint(n, hover = false) {
  document.querySelectorAll('[data-star]').forEach(b => {
    const on = Number(b.dataset.star) <= n;
    b.classList.toggle('on', on);
    if (hover) return;
    b.setAttribute('aria-checked', String(Number(b.dataset.star) === n));
    b.tabIndex = Number(b.dataset.star) === (n || 1) ? 0 : -1;
  });
  $('[data-word]').textContent = WORDS[n] || '\u00a0';
}

box.addEventListener('click', async e => {
  const s = e.target.closest('[data-star]');
  if (s) { stars = Number(s.dataset.star); paint(stars); s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); $('[data-err]').textContent = ''; return; }
  if (e.target.closest('[data-send]')) {
    if (!stars) { $('[data-err]').textContent = 'Tap a star first.'; $('[data-star="1"]').focus(); return; }
    const btn = $('[data-send]'); btn.disabled = true; btn.textContent = 'Sending\u2026';
    try {
      const r = await fetch('/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ o: id, stars, note: $('#rv-note').value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not send. Please try again.');
      note = $('#rv-note').value.trim();
      thanks();
      const h = $('h1'); h.tabIndex = -1; h.focus();
    } catch (err) { $('[data-err]').textContent = err.message; btn.disabled = false; btn.textContent = 'Send'; }
  }
});
// Arrow keys move through the stars, like any set of choices.
box.addEventListener('keydown', e => {
  const s = e.target.closest('[data-star]');
  const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (!s || !d) return;
  e.preventDefault();
  stars = (Number(s.dataset.star) - 1 + d + 5) % 5 + 1;
  paint(stars);
  $(`[data-star="${stars}"]`).focus();
});
// Copy their comment on the way to Google, so they only need to paste it.
box.addEventListener('click', e => {
  if (!e.target.closest('[data-google]') || !note) return;
  try { navigator.clipboard.writeText(note).then(() => { const c = $('[data-copied]'); if (c) c.textContent = 'Your comment is copied. Paste it into the review box on Google.'; }).catch(() => {}); } catch {}
});
box.addEventListener('mouseover', e => { const s = e.target.closest('[data-star]'); if (s) paint(Number(s.dataset.star), true); });
box.addEventListener('mouseleave', () => { if ($('[data-word]')) paint(stars); });

fetch(`/api/review?o=${encodeURIComponent(id)}`).then(r => r.json()).catch(() => ({})).then(d => {
  link = d.link || '';
  if (d.rated) { note = d.rated.note || ''; thanks(); } else form();
});
