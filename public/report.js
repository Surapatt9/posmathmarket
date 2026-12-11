import { h, api, baht, num, toast, confirmBox, today, addDays, dayShort, dayLong, monthShort, time } from './lib.js';
import { columns, area, hbars, legend } from './charts.js';

const PRESETS = [
  ['today', 'วันนี้', () => [today(), today()]],
  ['7', '7 วัน', () => [addDays(today(), -6), today()]],
  ['30', '30 วัน', () => [addDays(today(), -29), today()]],
  ['month', 'เดือนนี้', () => [`${today().slice(0, 7)}-01`, today()]],
];
let current = '7', custom = null;

export async function reportView(root) {
  const from = h('input', { type: 'date', 'aria-label': 'ตั้งแต่วันที่' }), to = h('input', { type: 'date', 'aria-label': 'ถึงวันที่' });
  const body = h('div', { class: 'report' });
  const buttons = PRESETS.map(([id, label]) => h('button', { 'data-id': id, onclick: () => { current = id; go(); } }, label));
  const pick = () => { if (from.value && to.value) { current = 'custom'; custom = [from.value, to.value]; go(); } };
  from.addEventListener('change', pick); to.addEventListener('change', pick);
  let seq = 0, stops = [];

  async function load() {
    const [a, b] = current === 'custom' ? custom : PRESETS.find((p) => p[0] === current)[2]();
    from.value = a; to.value = b;
    buttons.forEach((x) => x.setAttribute('aria-pressed', x.dataset.id === current));
    const mine = ++seq;
    body.classList.add('loading');
    try {
      const r = await api('GET', `/api/report?from=${a}&to=${b}`);
      if (mine !== seq) return;
      stops.forEach((f) => f()); stops = [];
      body.replaceChildren(...draw(r, a, b));
    } finally { if (mine === seq) body.classList.remove('loading'); }
  }
  const go = () => load().catch((x) => toast(x.message, true));

  function draw(r, a, b) {
    const series = buildSeries(r, a, b), single = a === b;
    const unit = single ? 'ชั่วโมง' : series.monthly ? 'เดือน' : 'วัน';
    const chart = (fn) => { const { el, stop } = fn; stops.push(stop); return el; };
    const empty = !r.income && !r.expense;
    const margin = r.profit < 0 ? 'ต้นทุนมากกว่ารายรับในช่วงนี้' : r.income ? `คิดเป็น ${num((r.profit / r.income) * 100)}% ของรายรับ` : 'ยังไม่มีรายรับในช่วงนี้';

    const summary = h('section', { class: 'summary', 'aria-label': 'สรุปกำไร' },
      h('div', { class: 'profit' }, h('span', {}, r.profit < 0 ? 'ขาดทุน' : 'กำไร'), h('strong', {}, baht(Math.abs(r.profit))), h('small', {}, margin)),
      h('dl', {},
        stat('รายรับ', baht(r.income), 'income'), stat('ต้นทุน', baht(r.expense), 'expense'),
        stat('จำนวนบิล', num(r.bills)), stat('เฉลี่ยต่อบิล', r.bills ? baht(Math.round(r.income / r.bills / 100) * 100) : '–')));
    if (empty && !r.salesCount) {
      return [summary, h('div', { class: 'empty' }, h('h2', {}, 'ช่วงนี้ยังไม่มีข้อมูล'), h('p', {}, 'ขายของหรือกรอกต้นทุน แล้วกราฟจะขึ้นที่นี่'), h('a', { class: 'btn primary', href: '#sell' }, 'ไปหน้าขายของ'))];
    }
    const two = [{ key: 'income', name: 'รายรับ', color: 'var(--income)' }, { key: 'expense', name: 'ต้นทุน', color: 'var(--expense)' }];
    const keys = single ? two.slice(0, 1) : two;
    const out = [summary,
      card(single ? 'รายรับรายชั่วโมง' : `รายรับและต้นทุนราย${unit}`, 'wide',
        !single && legend(two), chart(columns(series.rows, keys)),
        h('details', {}, h('summary', {}, 'ดูเป็นตาราง'), table(
          single ? ['ชั่วโมง', 'รายรับ'] : [unit, 'รายรับ', 'ต้นทุน', 'กำไร'],
          series.rows.filter((x) => x.income || x.expense).map((x) => (single ? [x.full, baht(x.income)] : [x.full, baht(x.income), baht(x.expense), baht(x.income - x.expense)])))))];
    if (!single && series.rows.length > 1) {
      let acc = 0;
      out.push(card('กำไรสะสม', 'wide', chart(area(series.rows.map((x) => ({ ...x, value: acc += x.income - x.expense }))))));
    }
    const top = r.products.slice(0, 8), rest = r.products.slice(8);
    if (rest.length) top.push({ name: `อีก ${rest.length} เมนู`, qty: rest.reduce((s, x) => s + x.qty, 0), amount: rest.reduce((s, x) => s + x.amount, 0) });
    out.push(
      card('เมนูขายดี', '', top.length ? hbars(top.map((p) => ({ name: p.name, note: `${num(p.qty)} ชิ้น`, amount: p.amount })), 'var(--income)') : h('p', { class: 'muted' }, 'ยังไม่มียอดขายในช่วงนี้')),
      card('ต้นทุนตามหมวด', '', r.categories.length ? hbars(r.categories, 'var(--expense)') : [h('p', { class: 'muted' }, 'ยังไม่ได้กรอกต้นทุนในช่วงนี้ กำไรที่เห็นจึงเท่ากับรายรับ'), h('a', { class: 'btn', href: '#costs' }, 'กรอกต้นทุน')]),
      card('บิลขาย', 'wide', bills(r)));
    return out;
  }

  function bills(r) {
    if (!r.sales.length) return h('p', { class: 'muted' }, 'ยังไม่มีบิลในช่วงนี้');
    return [h('ul', { class: 'bills' }, r.sales.map((s) => h('li', { class: s.voided ? 'voided' : '' }, h('details', {},
      h('summary', {}, h('span', { class: 'bill-no' }, `#${s.id}`), h('span', { class: 'muted' }, time(s.createdAt)),
        s.voided && h('span', { class: 'tag' }, 'ยกเลิกแล้ว'), h('span', { class: 'line-sum' }, baht(s.total))),
      table(['เมนู', 'จำนวน', 'รวม'], s.items.map((i) => [i.name, num(i.qty), baht(i.qty * i.price)])),
      h('div', { class: 'bill-foot' }, h('span', { class: 'muted' }, `รับมา ${baht(s.received)} ทอน ${baht(s.change)}`),
        !s.voided && h('button', { class: 'btn danger-text', onclick: async () => {
          if (!await confirmBox('ยกเลิกบิล', `ยกเลิกบิล #${s.id} ยอด ${baht(s.total)} ยอดนี้จะไม่นับในรายรับอีก และกู้คืนไม่ได้`, 'ยกเลิกบิล')) return;
          try { await api('POST', `/api/sales/${s.id}/void`); toast('ยกเลิกบิลแล้ว'); await load(); } catch (x) { toast(x.message, true); }
        } }, 'ยกเลิกบิล')))))),
    r.salesCount > r.sales.length && h('p', { class: 'muted' }, `แสดง ${r.sales.length} บิลล่าสุดจากทั้งหมด ${num(r.salesCount)} บิล`)].filter(Boolean);
  }

  root.append(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, 'รายงาน')),
    h('div', { class: 'filters' }, h('div', { class: 'segmented', role: 'group', 'aria-label': 'ช่วงเวลา' }, buttons),
      h('div', { class: 'dates' }, from, h('span', {}, 'ถึง'), to)), body));
  await load();
  return () => { seq++; stops.forEach((f) => f()); };
}

const stat = (label, value, key) => h('div', {}, h('dt', {}, key && h('i', { class: `dot ${key}` }), label), h('dd', {}, value));
const card = (title, cls, ...c) => h('section', { class: `panel ${cls}` }, h('h2', {}, title), ...c);
const table = (head, rows) => h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col' }, x)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x)))))));

function buildSeries(r, a, b) {
  if (a === b) {
    const m = new Map(r.incomeByHour.map((x) => [x.hour, x.amount])), hours = [...m.keys()];
    const lo = Math.min(8, ...hours), hi = Math.max(18, ...hours);
    return { rows: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((x) => ({ label: `${x}`, full: `${x}.00–${x}.59 น.`, income: m.get(x) ?? 0, expense: 0 })) };
  }
  const inc = new Map(r.incomeByDay.map((x) => [x.day, x.amount])), exp = new Map(r.expenseByDay.map((x) => [x.day, x.amount]));
  const monthly = (Date.parse(b) - Date.parse(a)) / 864e5 > 62;
  const rows = new Map();
  for (let d = a; d <= b; d = addDays(d, 1)) {
    const k = monthly ? d.slice(0, 7) : d;
    if (!rows.has(k)) rows.set(k, { label: monthly ? monthShort(d) : dayShort(d), full: monthly ? monthShort(d) : dayLong(d), income: 0, expense: 0 });
    const x = rows.get(k);
    x.income += inc.get(d) ?? 0; x.expense += exp.get(d) ?? 0;
  }
  return { rows: [...rows.values()], monthly };
}
