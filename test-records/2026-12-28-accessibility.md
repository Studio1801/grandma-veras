# Accessibility check, December 28, 2026

Goal: WCAG 2.1, Level AA. This is a record of what we tested, not a promise that everything is perfect.

## How
- axe-core in Chrome, WCAG 2.0 and 2.1 A and AA rules (plus best practice rules on the public pages).
- Pages: home, hours, privacy, terms, accessibility, review, not found, approve a device, and the dashboard's five tabs and item editor.
- States: ordering on and off, filling picker, order panel, order form with errors, review with stars picked.
- Sizes: computer, phone, and the widths that match 200% and 400% zoom.
- Text contrast measured from real pixels, because axe can't judge text on textured backgrounds.
- Keyboard: every stop on each public page and up to 60 on each dashboard tab, looking for a visible focus ring.

## Fixed
- Order form: messages are tied to their boxes, and the first problem gets the focus.
- Order panel: the page behind it can't be reached while it is open. Focus stays in place after + and -. Adding and removing is announced.
- Review page: stars work with the arrow keys. Fits very narrow screens.
- Dashboard: faded orders, hint text, tabs and stars are darker. Boxes have a visible edge and focus ring. Phone overflow in Menu and Orders is gone.
- New page: /accessibility, linked in the footer.

## Result
axe: 0 problems. No sideways scrolling. No text under the contrast limit (pale "empty" stars are decoration, the rating is read out as words).

## WAVE on the live site, December 28, 2026
| Page | Errors | Contrast errors | Alerts |
|---|---|---|---|
| Home | 0 | 0 | 8 |
| Hours | 0 | 0 | 1 |
| Privacy | 0 | 0 | 1 |
| Terms | 0 | 0 | 3 |
| Accessibility | 0 | 0 | 1 |
| Review | 0 | 0 | 1 |
| Approve this device | 0 | 0 | 1 |

Alerts are things to look at, not failures: long photo descriptions, short lines that could be headings, a phone or map link that appears twice, and the note for browsers without JavaScript.
WAVE can't open the dashboard, because it needs an approved device. The dashboard was checked with axe.

## Still to do
- VoiceOver by a person, on an iPhone and a Mac.
- Check again after changes to the menu, photos or checkout.
