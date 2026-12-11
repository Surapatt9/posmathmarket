// ตัวช่วยที่ทุกหน้าใช้ร่วมกัน

/** สร้าง element โดยข้อความทุกชิ้นเป็น text node เสมอ ชื่อเมนูจึงแทรก HTML ไม่ได้ */
export function h(tag, props = {}, ...children) {
  const svg = ['svg', 'g', 'path', 'rect', 'line', 'circle', 'text'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const n0 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
const n2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** สตางค์ -> ข้อความบาท แสดงทศนิยมเฉพาะเมื่อมีเศษสตางค์ */
export const baht = (s) => `${s < 0 ? '−' : ''}฿${(s % 100 ? n2 : n0).format(Math.abs(s) / 100)}`;
export const num = (n) => n0.format(n);
export const axisBaht = (s) => {
  const b = s / 100, a = Math.abs(b), sign = b < 0 ? '−' : '';
  return a >= 1e6 ? `${sign}${+(a / 1e6).toFixed(2)} ล้าน` : sign + n0.format(a);
};
/** ข้อความบาท -> สตางค์ คืน null ถ้าไม่ใช่ตัวเลขที่ใช้ได้ */
export function toSatang(v) {
  const s = String(v).replace(/[,\s฿]/g, '');
  return /^\d{1,7}(\.\d{0,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, method === 'GET' ? {} : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
    });
  } catch { throw new Error('ติดต่อระบบไม่ได้ กรุณาตรวจว่า Docker ยังเปิดอยู่'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'ระบบขัดข้อง กรุณาลองใหม่'), { status: res.status });
  return data;
}

let toastTimer;
export function toast(message, bad = false) {
  const t = document.getElementById('toast');
  // dialog แบบ modal อยู่ชั้นบนสุด จึงต้องย้าย toast เข้าไปข้างในเพื่อให้มองเห็น
  ([...document.querySelectorAll('dialog[open]')].pop() ?? document.body).append(t);
  t.textContent = message;
  t.className = bad ? 'show bad' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, bad ? 5000 : 2600);
}

export function dialog(title, content, cls = '') {
  const d = h('dialog', { class: cls, 'aria-label': title },
    h('div', { class: 'dlg-head' }, h('h2', {}, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ปิด', onclick: () => d.close() }, '✕')),
    content);
  d.addEventListener('close', () => { document.body.append(document.getElementById('toast')); d.remove(); });
  document.body.append(d);
  d.showModal();
  return d;
}

export function confirmBox(title, message, action) {
  return new Promise((resolve) => {
    let yes = false;
    const d = dialog(title, h('div', { class: 'dlg-body' }, h('p', {}, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', autofocus: true, onclick: () => d.close() }, 'ไม่ใช่ตอนนี้'),
        h('button', { class: 'btn danger', onclick: () => { yes = true; d.close(); } }, action))), 'small');
    d.addEventListener('close', () => resolve(yes));
  });
}

/** ผูกฟอร์มกับงานบันทึก: กันกดซ้ำ และแสดงข้อผิดพลาดในฟอร์ม */
export function onSubmit(form, fn) {
  const err = form.querySelector('.form-error'), btn = form.querySelector('[type=submit]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true; err.textContent = '';
    try { await fn(); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
}

/* ---------- วันที่ (เวลาไทยเสมอ) ---------- */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
export const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmt = (o) => { const f = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', ...o }); return (d) => f.format(new Date(`${d}T00:00:00Z`)); };
export const dayShort = fmt({ day: 'numeric', month: 'short' });
export const dayLong = fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const monthShort = fmt({ month: 'short', year: '2-digit' });
const timeF = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const time = (iso) => `${timeF.format(new Date(iso))} น.`;

export const thumb = (p, cls = 'thumb') => (p.image
  ? h('img', { class: cls, src: p.image, alt: '', loading: 'lazy' })
  : h('span', { class: `${cls} no-img`, 'aria-hidden': 'true' }, firstLetter(p.name)));
// ข้ามสระนำหน้า เช่น "เอสเปรสโซ" ให้ได้ "อ" แทน "เ"
const firstLetter = (name) => (/[ก-ฮA-Za-z0-9]/.exec(name)?.[0] ?? '•').toUpperCase();
