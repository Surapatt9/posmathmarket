import { h, api, baht, num, toSatang, toast, dialog, thumb } from './lib.js';

const KEY = 'pos-cart';
let cart = new Map(); // id -> จำนวน
try { cart = new Map(JSON.parse(localStorage.getItem(KEY)) ?? []); } catch { /* ตะกร้าเสีย เริ่มใหม่ */ }
const save = () => localStorage.setItem(KEY, JSON.stringify([...cart]));

export async function sellView(root) {
  let products = [];
  const load = async () => {
    products = (await api('GET', '/api/products')).filter((p) => p.available);
    const ids = new Set(products.map((p) => p.id));
    for (const id of cart.keys()) if (!ids.has(id)) cart.delete(id);
    save();
  };
  await load();

  const badges = new Map();
  const grid = h('div', { class: 'grid' });
  const search = h('input', { type: 'search', placeholder: 'ค้นหาเมนู', 'aria-label': 'ค้นหาเมนู', oninput: () => drawGrid() });
  const lines = h('ul', { class: 'lines' });
  const totalEl = h('output', { class: 'total' });
  const countEl = h('span', { class: 'muted' });
  const payBtn = h('button', { class: 'btn primary big', onclick: () => pay() }, 'รับเงินสด');
  const clearBtn = h('button', { class: 'link', onclick: () => { cart.clear(); drawCart(); } }, 'ล้างตะกร้า');
  const barInfo = h('span'), barTotal = h('strong');
  const bar = h('button', { class: 'cart-bar', onclick: () => openSheet(true) }, barInfo, barTotal);
  const aside = h('aside', { class: 'cart', 'aria-label': 'ตะกร้า' },
    h('div', { class: 'cart-head' }, h('h2', {}, 'ตะกร้า'), countEl, clearBtn,
      h('button', { class: 'icon-btn sheet-close', 'aria-label': 'กลับไปเลือกเมนู', onclick: () => openSheet(false) }, '✕')),
    lines,
    h('div', { class: 'cart-foot' }, h('div', { class: 'total-row' }, h('span', {}, 'ยอดรวม'), totalEl), payBtn));

  const openSheet = (on) => {
    aside.classList.toggle('open', on);
    document.body.classList.toggle('sheet-open', on);
    (on ? aside.querySelector('.sheet-close') : bar).focus();
  };

  const items = () => products.filter((p) => cart.has(p.id)).map((p) => ({ ...p, qty: cart.get(p.id) }));
  const total = () => items().reduce((s, i) => s + i.price * i.qty, 0);
  const change = (id, by) => {
    const q = Math.min(999, (cart.get(id) ?? 0) + by);
    if (q > 0) cart.set(id, q); else cart.delete(id);
    drawCart();
  };

  function drawGrid() {
    const q = search.value.trim().toLowerCase();
    const list = products.filter((p) => p.name.toLowerCase().includes(q));
    badges.clear();
    grid.replaceChildren(...list.map((p) => {
      const badge = h('span', { class: 'badge' });
      badges.set(p.id, badge);
      return h('button', { class: 'tile', onclick: () => change(p.id, 1) },
        thumb(p, 'photo'), badge,
        h('span', { class: 'tile-name' }, p.name), h('span', { class: 'tile-price' }, baht(p.price)));
    }));
    if (!list.length) {
      grid.append(h('div', { class: 'empty' }, products.length
        ? h('p', {}, `ไม่พบเมนูที่ชื่อมีคำว่า "${search.value.trim()}"`)
        : [h('h2', {}, 'ยังไม่มีเมนูให้ขาย'), h('p', {}, 'เพิ่มชื่อ ราคา และรูปของเมนูก่อน แล้วกลับมาหน้านี้เพื่อเริ่มขาย'), h('a', { class: 'btn primary', href: '#menu' }, 'เพิ่มเมนูแรก')]));
    }
    drawBadges();
  }

  function drawBadges() {
    for (const [id, b] of badges) {
      const q = cart.get(id);
      b.textContent = q ? num(q) : '';
      b.parentNode?.classList.toggle('in-cart', !!q);
    }
  }

  function drawCart() {
    save();
    const list = items(), n = list.reduce((s, i) => s + i.qty, 0);
    // จำปุ่มที่กดอยู่ เพื่อคืนโฟกัสหลังวาดใหม่
    const focused = document.activeElement?.dataset?.k;
    lines.replaceChildren(...list.map((i) => h('li', {}, thumb(i),
      h('div', { class: 'line-main' }, h('span', { class: 'line-name' }, i.name), h('span', { class: 'muted' }, `${baht(i.price)} ต่อชิ้น`)),
      h('div', { class: 'stepper' },
        h('button', { 'data-k': `-${i.id}`, 'aria-label': `ลด ${i.name}`, onclick: () => change(i.id, -1) }, '−'),
        h('span', {}, num(i.qty)),
        h('button', { 'data-k': `+${i.id}`, 'aria-label': `เพิ่ม ${i.name}`, onclick: () => change(i.id, 1) }, '+')),
      h('span', { class: 'line-sum' }, baht(i.price * i.qty)))));
    if (focused) lines.querySelector(`[data-k="${focused}"]`)?.focus();
    if (!n) lines.append(h('li', { class: 'cart-empty' }, 'แตะเมนูเพื่อใส่ตะกร้า'));
    countEl.textContent = n ? `${num(n)} ชิ้น` : '';
    totalEl.textContent = baht(total());
    payBtn.disabled = !n; clearBtn.hidden = !n; bar.hidden = !n;
    barInfo.textContent = `ดูตะกร้า (${num(n)} ชิ้น)`; barTotal.textContent = baht(total());
    if (!n && aside.classList.contains('open')) openSheet(false);
    drawBadges();
  }

  function pay() {
    const order = items(), due = total(), clientId = newId();
    const input = h('input', { id: 'received', inputmode: 'none', autocomplete: 'off', placeholder: '0', 'aria-describedby': 'change' });
    const changeEl = h('output', { id: 'change', class: 'change' });
    const ok = h('button', { class: 'btn primary big', type: 'submit' }, 'ยืนยันรับเงิน');
    const refresh = () => {
      const r = toSatang(input.value);
      const enough = r !== null && r >= due;
      ok.disabled = !enough;
      changeEl.className = `change${enough ? ' ok' : ''}`;
      changeEl.replaceChildren(...(r === null
        ? [input.value ? 'จำนวนเงินไม่ถูกต้อง' : 'ใส่จำนวนเงินที่ลูกค้าให้มา']
        : enough ? ['เงินทอน ', h('strong', {}, baht(r - due))] : ['ยังขาดอีก ', h('strong', {}, baht(due - r))]));
    };
    const set = (v) => { input.value = v; refresh(); };
    const asText = (s) => String(s / 100);
    let fresh = false; // หลังกดปุ่มธนบัตร เลขตัวถัดไปเริ่มพิมพ์ใหม่
    const key = (k) => {
      const cur = fresh ? '' : input.value;
      fresh = false;
      if (k === '⌫') set(input.value.slice(0, -1));
      else if (toSatang((cur || '0') + k) !== null) set(k === '.' && !cur ? '0.' : cur === '0' && k !== '.' ? k : cur + k);
    };
    const notes = [...new Set([20, 50, 100, 500, 1000].map((n) => Math.ceil(due / (n * 100)) * n * 100))].filter((v) => v > due).sort((a, b) => a - b);
    const form = h('form', { class: 'dlg-body pay' },
      h('div', { class: 'due' }, h('span', {}, 'ยอดที่ต้องเก็บ'), h('strong', {}, baht(due))),
      h('label', { for: 'received' }, 'รับเงินมา'), input,
      h('div', { class: 'notes' },
        h('button', { type: 'button', onclick: () => { set(asText(due)); fresh = true; } }, 'พอดี'),
        notes.map((v) => h('button', { type: 'button', onclick: () => { set(asText(v)); fresh = true; } }, baht(v)))),
      h('div', { class: 'keypad' }, ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map((k) =>
        h('button', { type: 'button', 'aria-label': k === '⌫' ? 'ลบหนึ่งตัว' : k === '.' ? 'จุดทศนิยม' : k, onclick: () => key(k) }, k))),
      changeEl, h('p', { class: 'form-error', role: 'alert' }), ok);
    input.addEventListener('input', () => { fresh = false; refresh(); });
    const d = dialog('รับเงินสด', form, 'pay-dlg');
    let sending = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending) return;
      sending = true; ok.disabled = true;
      try {
        const sale = await api('POST', '/api/sales', { clientId, received: toSatang(input.value), items: order.map(({ id, qty, price }) => ({ id, qty, price })) });
        cart.clear(); drawCart();
        done(d, sale);
      } catch (x) {
        if (x.status === 409) {
          d.close();
          await load().then(() => { drawGrid(); drawCart(); }).catch(() => {});
          return toast(x.message, true);
        }
        form.querySelector('.form-error').textContent = x.message;
        sending = false; refresh();
      }
    });
    refresh();
    input.focus();
  }

  function done(d, sale) {
    const next = h('button', { class: 'btn primary big', onclick: () => d.close() }, 'ขายรายการต่อไป');
    d.querySelector('h2').textContent = 'รับเงินแล้ว';
    d.setAttribute('aria-label', 'รับเงินแล้ว');
    d.querySelector('form').replaceWith(h('div', { class: 'dlg-body done' },
      h('span', {}, 'เงินทอน'), h('strong', { class: 'done-change' }, baht(sale.change)),
      h('p', { class: 'muted' }, `บิล #${sale.id} ยอด ${baht(sale.total)} รับมา ${baht(sale.received)}`), next));
    next.focus();
  }

  root.append(h('div', { class: 'sell' },
    h('section', { 'aria-label': 'เลือกเมนู' }, h('div', { class: 'page-head' }, h('h1', {}, 'ขายของ'), search), grid), aside), bar);
  drawGrid(); drawCart();
  return () => document.body.classList.remove('sheet-open');
}

// crypto.randomUUID ใช้ไม่ได้เมื่อเปิดผ่าน http จากมือถือ จึงสร้างจาก getRandomValues แทน
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
