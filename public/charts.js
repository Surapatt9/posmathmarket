import { h, baht, axisBaht } from './lib.js';

const H = 260, TOP = 12, BOTTOM = 30;

/** เลือกช่วงแกน Y ให้เป็นเลขกลมๆ */
function ticks(min, max) {
  const span = Math.max(max - min, 100) / 4, p = 10 ** Math.floor(Math.log10(span));
  const step = Math.max(100, [1, 2, 2.5, 5, 10].find((m) => m * p >= span) * p);
  const lo = Math.floor(min / step) * step, out = [];
  for (let v = lo; v < max + step * 0.999; v += step) out.push(v);
  if (out.length < 2) out.push(lo + step);
  return out;
}

/** โครงกราฟ: วาดใหม่ตามความกว้างจริง มีแกน เส้นกริด และ tooltip */
function frame(rows, values, label, series, paint) {
  const tip = h('div', { class: 'tip', hidden: true });
  const el = h('div', { class: 'chart', tabindex: 0, role: 'group', 'aria-label': `${label} ใช้ปุ่มลูกศรซ้ายขวาเพื่อดูค่า` });
  const live = h('span', { class: 'sr', 'aria-live': 'polite' });
  const ys = ticks(Math.min(0, ...values), Math.max(0, ...values));
  let geo, at = -1;

  function show(i) {
    at = i;
    el.querySelectorAll('[data-i]').forEach((m) => m.classList.toggle('on', Number(m.dataset.i) === i));
    if (i < 0) { tip.hidden = true; return; }
    const r = rows[i];
    tip.replaceChildren(h('span', { class: 'tip-title' }, r.full), ...series.map((s) =>
      h('span', { class: 'tip-row' }, h('i', { style: `background:${s.color}` }), h('b', {}, baht(r[s.key])), s.name)));
    tip.hidden = false;
    const x = geo.x(i), w = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(geo.w - w, x > geo.w / 2 ? x - w - 16 : x + 16))}px`;
  }

  function draw() {
    const w = el.clientWidth;
    if (!w || w === geo?.w) return;
    const left = Math.max(...ys.map((v) => axisBaht(v).length)) * 7.5 + 12;
    const band = (w - left) / rows.length;
    const y = (v) => TOP + (H - TOP - BOTTOM) * (1 - (v - ys[0]) / (ys.at(-1) - ys[0]));
    geo = { w, left, band, y, x: (i) => left + band * (i + 0.5) };
    const every = Math.max(1, Math.ceil(rows.length / ((w - left) / 58)));
    const svg = h('svg', { width: w, height: H, 'aria-hidden': 'true' },
      ys.map((v) => [h('line', { x1: left, x2: w, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'gridline' }),
        h('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, axisBaht(v))]),
      rows.map((r, i) => i % every === 0 && h('text', { x: geo.x(i), y: H - 8, 'text-anchor': 'middle' }, r.label)),
      paint(geo));
    svg.addEventListener('pointermove', (e) => {
      const i = Math.floor((e.clientX - svg.getBoundingClientRect().left - left) / band);
      show(i >= 0 && i < rows.length ? i : -1);
    });
    svg.addEventListener('pointerleave', () => show(-1));
    el.replaceChildren(svg, tip, live);
    show(-1);
  }
  el.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    show(Math.max(0, Math.min(rows.length - 1, at + d)));
    live.textContent = `${rows[at].full} ${series.map((s) => `${s.name} ${baht(rows[at][s.key])}`).join(' ')}`;
  });
  el.addEventListener('blur', () => show(-1));
  const ro = new ResizeObserver(draw);
  ro.observe(el);
  return { el, stop: () => ro.disconnect() };
}

/** แท่งปลายมน ฐานเหลี่ยม */
const bar = (x, w, y0, y1) => {
  const r = Math.min(4, w / 2, y0 - y1);
  return `M${x},${y0}V${y1 + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y0}z`;
};

export function columns(rows, series) {
  return frame(rows, rows.flatMap((r) => series.map((s) => r[s.key])), `กราฟแท่ง ${series.map((s) => s.name).join(' และ ')}`, series, ({ x, y, band }) => {
    const n = series.length, w = Math.max(1.5, Math.min(24, (band * 0.72 - 2 * (n - 1)) / n));
    return rows.map((r, i) => h('g', { 'data-i': i, class: 'mark' }, series.map((s, j) => r[s.key] > 0
      && h('path', { d: bar(x(i) - (n * w + 2 * (n - 1)) / 2 + j * (w + 2), w, y(0), y(r[s.key])), style: `fill:${s.color}` }))));
  });
}

export function area(rows) {
  const series = [{ key: 'value', name: 'กำไรสะสม', color: 'var(--income)' }];
  return frame(rows, rows.map((r) => r.value), 'กราฟเส้นกำไรสะสม', series, ({ x, y }) => {
    const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r.value)}`).join('');
    const last = rows.length - 1;
    return [
      h('path', { d: `${line}L${x(last)},${y(0)}L${x(0)},${y(0)}z`, class: 'area' }),
      h('path', { d: line, class: 'line' }),
      h('circle', { cx: x(last), cy: y(rows[last].value), r: 5, class: 'pt end' }),
      rows.map((r, i) => h('g', { 'data-i': i, class: 'hover' },
        h('line', { x1: x(i), x2: x(i), y1: TOP, y2: H - BOTTOM, class: 'cross' }), h('circle', { cx: x(i), cy: y(r.value), r: 5, class: 'pt' }))),
    ];
  });
}

export function hbars(items, color) {
  const max = Math.max(...items.map((i) => i.amount), 1);
  return h('ol', { class: 'hbars' }, items.map((i) => h('li', {},
    h('span', { class: 'hb-name' }, i.name, i.note && h('span', { class: 'muted' }, ` ${i.note}`)),
    h('span', { class: 'line-sum' }, baht(i.amount)),
    h('span', { class: 'hb-track' }, h('i', { style: `width:${(i.amount / max) * 100}%;background:${color}` })))));
}

export const legend = (series) => h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.name)));
