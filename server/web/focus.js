// Keeps the place of somebody who works with the keys. When the element with the focus goes away, because its line was deleted,
// a list was drawn again or the menu closed, browsers forget the place: Tab starts at the top of the page and a screen reader falls silent.
const $ = id => document.getElementById(id);

let byKeys = false; // a mouse or a finger needs no place, and must not open the keyboard of a phone
let held = null; // {element, label, list, index}: what had the focus last

const labelOf = element => element.textContent.trim();
const menuAway = () => $('menu').checkVisibility() && !document.body.classList.contains('menu-open');
const usable = element => Boolean(element?.isConnected && element !== document.body && !element.disabled
  && element.checkVisibility({visibilityProperty: true}) && !(menuAway() && $('sidebar').contains(element)));

function place() {
  const {element, label, list, index} = held;
  if (usable(element)) return element; // it was only switched off for a moment
  if (usable(list) && list.children.length) { // the same button in the line that has taken its place
    const lines = [...list.children], line = lines.slice(index).find(usable) ?? lines.findLast(usable); // a search can have hidden some
    const same = [...line?.querySelectorAll('button, a[href], select') ?? []].filter(usable);
    if (same.length) return same.find(e => labelOf(e) === label) ?? same[0];
  }
  const title = [...document.querySelectorAll('dialog[open] h2')].at(-1);
  if (title) title.tabIndex = -1;
  return title ?? [$('menu'), $('input'), document.querySelector('#auth-form [name=email]')].find(usable);
}

function keep() {
  const now = document.activeElement;
  if (!byKeys || !held || !document.hasFocus() || usable(now) || (now !== document.body && now?.disabled)) return;
  if (held.element.isConnected && held.element.disabled && held.element.checkVisibility()) return; // it comes back when the work is done
  const next = place();
  next?.focus({preventScroll: next === held.element}); // what the page shows now, such as a reason further up, stays in sight
}

export function keepFocus() {
  document.addEventListener('keydown', () => { byKeys = true; }, true);
  document.addEventListener('pointerdown', () => { byKeys = false; }, true);
  document.addEventListener('focusin', ({target: element}) => {
    const line = element.closest('ul[id] > li'), list = line?.parentElement ?? null;
    held = {element, label: labelOf(element), list, index: list ? [...list.children].indexOf(line) : 0};
  });
  // It runs after the code that made the change, so a place which that code has chosen stays.
  new MutationObserver(keep).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'disabled']});
}
