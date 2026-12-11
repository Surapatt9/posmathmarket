import { h } from './lib.js';
import { sellView } from './sell.js';
import { menuView } from './menu.js';
import { costsView } from './costs.js';
import { reportView } from './report.js';

const VIEWS = { sell: sellView, menu: menuView, costs: costsView, report: reportView };
const main = document.getElementById('view');
let cleanup, seq = 0;

async function route() {
  const name = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'sell';
  const mine = ++seq;
  cleanup?.(); cleanup = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  document.querySelectorAll('.nav a').forEach((a) => {
    if (a.hash === `#${name}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const root = h('div', { class: 'view' });
  main.replaceChildren(root);
  scrollTo(0, 0);
  try {
    const c = await VIEWS[name](root);
    if (mine === seq) cleanup = c; else c?.();
  } catch (x) {
    if (mine === seq) root.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'เปิดหน้านี้ไม่ได้'), h('p', {}, x.message), h('button', { class: 'btn primary', onclick: route }, 'ลองใหม่')));
  }
}
addEventListener('hashchange', route);
route();
