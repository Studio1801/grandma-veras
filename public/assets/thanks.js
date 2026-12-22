// Thank-you page after paying on Square: shows the pickup ticket once the payment is confirmed.
import { money, prettyDate, SERVE } from './core.js';

const box = document.querySelector('[data-thanks]');
const id = new URLSearchParams(location.search).get('o') || '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const row = (label, value, cls = '') => `<li class="${cls}"><span>${label}</span><span class="leader" aria-hidden="true"></span><span>${value}</span></li>`;
const call = '<a href="tel:+12409946434">240-994-6434</a>';

function waiting(text) {
  box.innerHTML = `<h1 class="ticket-hello" tabindex="-1">Almost there.</h1><p class="thanks-wait" role="status"><span class="thanks-dot" aria-hidden="true"></span>${text}</p>`;
}

function ticket(o) {
  try { sessionStorage.removeItem('gv-cart'); sessionStorage.removeItem('gv-pending-order'); } catch {}
  const when = `${esc(prettyDate(o.pickup.date, { weekday: 'long', month: 'short', day: 'numeric' }))}, ${esc(o.pickup.timeLabel || o.pickup.window)}`;
  box.innerHTML = `<h1 class="ticket-hello" tabindex="-1">Thank you, ${esc(o.name)}.</h1>
    <p class="ticket-sub">${o.paid ? "You're paid and all set. We'll have it ready for you." : "Your order is in. We'll have it ready for you."}</p>
    <article class="ticket" aria-label="Your pickup ticket">
      <p class="ticket-kicker">Pickup ticket</p>
      <p class="ticket-no">${esc(o.id)}</p>
      <svg class="orn" viewBox="0 0 120 12" aria-hidden="true"><path d="M0 6h50M70 6h50" stroke="currentColor" stroke-width=".8"/><path d="M60 1l8 5-8 5-8-5z" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="60" cy="6" r="2.2" fill="currentColor"/></svg>
      <ul class="ticket-rows">
        ${row('When', when)}
        ${row('Where', esc(o.pickup.place))}
      </ul>
      <p class="ticket-addr">${esc(o.pickup.address)}</p>
      <ul class="ticket-rows ticket-items">
        ${o.items.map(i => row(`${i.qty} \u00d7 ${esc(i.name)}${i.size ? ` <i>${esc(i.size.toLowerCase())}</i>` : ''}${i.serve && SERVE[i.serve] ? ` <i>${esc(SERVE[i.serve].toLowerCase())}</i>` : ''}`, money(i.total))).join('')}
        ${row(o.paid ? 'Paid online' : 'To pay at pickup', money(o.total), 'ticket-total')}
      </ul>
      <p class="ticket-note">Show this ticket or just give your name, ${esc(o.name)}.${o.paid ? ' Your receipt comes from Square.' : ''}</p>
    </article>
    <p class="ticket-help">Need to change something? Call us at ${call}.</p>
    <p class="ticket-links"><a class="text-btn" href="/">Back to the bakery</a></p>`;
  box.querySelector('h1').focus();
}

function notPaid() {
  box.innerHTML = `<h1 class="ticket-hello" tabindex="-1">This order wasn't paid.</h1>
    <p class="ticket-sub">We held it for 15 minutes, but no payment came through, so nothing was charged and the order was released.</p>
    <p><a class="btn" href="/#menu">Order again</a></p>
    <p class="ticket-help">Paid and still seeing this? Call us at ${call} with order ${esc(id)}.</p>`;
  box.querySelector('h1').focus();
}

function lost() {
  box.innerHTML = `<h1 class="ticket-hello" tabindex="-1">We couldn't find that order.</h1>
    <p class="ticket-sub">Please call us at ${call} and we'll sort it out.</p>`;
}

let tries = 0;
async function check() {
  tries++;
  try {
    const r = await fetch(`/api/order-status?o=${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (r.status === 404 || r.status === 400) return lost();
    const o = await r.json();
    if (o.status === 'expired') return notPaid();
    if (o.status !== 'awaiting') return ticket(o);
  } catch {}
  if (tries === 1) waiting('Confirming your payment with Square\u2026');
  if (tries > 40) return waiting(`Still confirming. If you paid, you're all set: Square will email your receipt. Questions? Call ${call}.`);
  setTimeout(check, tries < 10 ? 1500 : 3000);
}

if (!/^GV-[A-Z0-9]{5}$/.test(id)) lost(); else check();
