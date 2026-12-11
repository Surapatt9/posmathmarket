import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = import.meta.dirname;
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const TIME_ZONE = 'Asia/Bangkok';
const MAX_BODY = 4 * 1024 * 1024;
const MAX_MONEY = 100_000_000; // 1,000,000 บาท (หน่วยเป็นสตางค์)
const CATEGORIES = ['วัตถุดิบ', 'บรรจุภัณฑ์', 'ค่าแรง', 'ค่าเช่าที่', 'ค่าน้ำ ไฟ แก๊ส', 'อื่นๆ'];
mkdirSync(UPLOADS, { recursive: true });

// เงินทุกช่องเก็บเป็นจำนวนเต็มหน่วยสตางค์ เพื่อไม่ให้ทศนิยมคลาดเคลื่อน
const db = new DatabaseSync(path.join(DATA, 'pos.db'));
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0),
    image TEXT, available INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL UNIQUE,
    day TEXT NOT NULL, hour INTEGER NOT NULL, created_at TEXT NOT NULL,
    total INTEGER NOT NULL, received INTEGER NOT NULL, voided_at TEXT
  );
  CREATE INDEX IF NOT EXISTS sales_day ON sales(day);
  CREATE TABLE IF NOT EXISTS sale_items (
    sale_id INTEGER NOT NULL REFERENCES sales(id), product_id INTEGER NOT NULL REFERENCES products(id),
    name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0),
    PRIMARY KEY (sale_id, product_id)
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY, day TEXT NOT NULL, category TEXT NOT NULL, note TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0), created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS expenses_day ON expenses(day);
`);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (message, status = 400) => { throw new HttpError(status, message); };
const all = (sql, ...a) => db.prepare(sql).all(...a);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function localNow() {
  const now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { iso: now.toISOString(), day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const text = (v, label, max, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail(`กรุณากรอก${label}`);
  if (s.length > max) fail(`${label}ยาวเกิน ${max} ตัวอักษร`);
  return s;
};
const money = (v, label, min = 0) => {
  if (!Number.isInteger(v) || v < min || v > MAX_MONEY) fail(`${label}ไม่ถูกต้อง`);
  return v;
};
const day = (v) => {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(v))
    && new Date(v).toISOString().slice(0, 10) === v;
  return ok ? v : fail('วันที่ไม่ถูกต้อง');
};
const range = (q) => {
  const from = day(q.get('from')), to = day(q.get('to'));
  if (from > to) fail('วันเริ่มต้นต้องไม่เกินวันสิ้นสุด');
  return [from, to];
};

/* ---------- รูปเมนู ---------- */
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
function saveImage(dataUrl) {
  const m = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  const buf = m && Buffer.from(m[1], 'base64');
  const ext = !buf ? null
    : buf.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg'
    : buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
    : buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
  if (!ext) fail('ไฟล์รูปไม่ถูกต้อง รองรับ JPG, PNG และ WebP');
  const file = `${randomUUID()}.${ext}`;
  writeFileSync(path.join(UPLOADS, file), buf);
  return file;
}
const dropImage = (file) => { if (file) rmSync(path.join(UPLOADS, file), { force: true }); };

/* ---------- API ---------- */
const productOut = (p) => ({
  id: p.id, name: p.name, price: p.price, available: !!p.available, image: p.image ? `/uploads/${p.image}` : null,
});
const findProduct = (id) => get('SELECT * FROM products WHERE id = ? AND archived = 0', id) ?? fail('ไม่พบเมนูนี้', 404);

function withItems(sales) {
  const items = db.prepare('SELECT name, price, qty FROM sale_items WHERE sale_id = ? ORDER BY rowid');
  return sales.map((s) => ({
    id: s.id, createdAt: s.created_at, total: s.total, received: s.received,
    change: s.received - s.total, voided: !!s.voided_at, items: items.all(s.id),
  }));
}

const routes = {
  'GET /api/health': () => ({ ok: !!get('SELECT 1 AS ok') }),

  'GET /api/products': () => all('SELECT * FROM products WHERE archived = 0 ORDER BY id').map(productOut),

  'POST /api/products': ({ body }) => {
    const name = text(body.name, 'ชื่อเมนู', 80), price = money(body.price, 'ราคา');
    const image = body.image ? saveImage(body.image) : null;
    const { lastInsertRowid } = run('INSERT INTO products (name, price, image, available, created_at) VALUES (?,?,?,?,?)',
      name, price, image, body.available === false ? 0 : 1, localNow().iso);
    return productOut(findProduct(lastInsertRowid));
  },

  // image: ไม่ส่งมา = ใช้รูปเดิม, null = ลบรูป, data URL = เปลี่ยนรูป
  'PUT /api/products/:id': ({ body, id }) => {
    const old = findProduct(id);
    const name = text(body.name, 'ชื่อเมนู', 80), price = money(body.price, 'ราคา');
    const image = body.image === undefined ? old.image : body.image ? saveImage(body.image) : null;
    run('UPDATE products SET name=?, price=?, image=?, available=? WHERE id=?', name, price, image, body.available === false ? 0 : 1, id);
    if (image !== old.image) dropImage(old.image);
    return productOut(findProduct(id));
  },

  // ซ่อนแทนการลบจริง เพื่อให้รายงานย้อนหลังยังครบ
  'DELETE /api/products/:id': ({ id }) => {
    const old = findProduct(id);
    run('UPDATE products SET archived = 1, image = NULL WHERE id = ?', id);
    dropImage(old.image);
    return { ok: true };
  },

  'POST /api/sales': ({ body }) => tx(() => {
    const clientId = text(body.clientId, 'รหัสรายการ', 64);
    // กดซ้ำหรือเน็ตหลุดแล้วส่งใหม่ จะได้บิลเดิม ไม่บันทึกซ้ำ
    const dup = get('SELECT * FROM sales WHERE client_id = ?', clientId);
    if (dup) return withItems([dup])[0];
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) fail('ยังไม่มีรายการในตะกร้า');
    const seen = new Set();
    const lines = body.items.map((it) => {
      if (!Number.isInteger(it?.id) || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > 999 || seen.has(it.id)) fail('รายการในตะกร้าไม่ถูกต้อง');
      seen.add(it.id);
      const p = get('SELECT * FROM products WHERE id = ? AND archived = 0 AND available = 1', it.id);
      if (!p) fail('มีเมนูที่ปิดขายหรือถูกลบไปแล้ว กรุณาตรวจตะกร้าอีกครั้ง', 409);
      if (p.price !== it.price) fail(`ราคา "${p.name}" เปลี่ยนไปแล้ว กรุณาตรวจตะกร้าอีกครั้ง`, 409);
      return { id: p.id, name: p.name, price: p.price, qty: it.qty };
    });
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const received = body.received;
    if (!Number.isSafeInteger(received) || received < 0) fail('จำนวนเงินที่รับไม่ถูกต้อง');
    if (received < total) fail('เงินที่รับมายังไม่พอ');
    const now = localNow();
    const { lastInsertRowid: id } = run('INSERT INTO sales (client_id, day, hour, created_at, total, received) VALUES (?,?,?,?,?,?)',
      clientId, now.day, now.hour, now.iso, total, received);
    const ins = db.prepare('INSERT INTO sale_items (sale_id, product_id, name, price, qty) VALUES (?,?,?,?,?)');
    for (const l of lines) ins.run(id, l.id, l.name, l.price, l.qty);
    return withItems([get('SELECT * FROM sales WHERE id = ?', id)])[0];
  }),

  'POST /api/sales/:id/void': ({ id }) => {
    const { changes } = run('UPDATE sales SET voided_at = ? WHERE id = ? AND voided_at IS NULL', localNow().iso, id);
    if (!changes) fail('ไม่พบบิลนี้ หรือยกเลิกไปแล้ว', 404);
    return { ok: true };
  },

  'GET /api/expenses': ({ query }) => {
    const [from, to] = range(query);
    return all('SELECT id, day, category, note, amount FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day DESC, id DESC', from, to);
  },
  'POST /api/expenses': ({ body }) => {
    const e = expenseIn(body);
    run('INSERT INTO expenses (day, category, note, amount, created_at) VALUES (?,?,?,?,?)', e.day, e.category, e.note, e.amount, localNow().iso);
    return { ok: true };
  },
  'PUT /api/expenses/:id': ({ body, id }) => {
    const e = expenseIn(body);
    const { changes } = run('UPDATE expenses SET day=?, category=?, note=?, amount=? WHERE id=?', e.day, e.category, e.note, e.amount, id);
    if (!changes) fail('ไม่พบรายการนี้', 404);
    return { ok: true };
  },
  'DELETE /api/expenses/:id': ({ id }) => {
    if (!run('DELETE FROM expenses WHERE id = ?', id).changes) fail('ไม่พบรายการนี้', 404);
    return { ok: true };
  },

  'GET /api/report': ({ query }) => {
    const [from, to] = range(query);
    const ok = 'day BETWEEN ? AND ? AND voided_at IS NULL';
    const s = get(`SELECT COALESCE(SUM(total),0) AS income, COUNT(*) AS bills FROM sales WHERE ${ok}`, from, to);
    const e = get('SELECT COALESCE(SUM(amount),0) AS expense FROM expenses WHERE day BETWEEN ? AND ?', from, to);
    return {
      income: s.income, bills: s.bills, expense: e.expense, profit: s.income - e.expense,
      incomeByDay: all(`SELECT day, SUM(total) AS amount FROM sales WHERE ${ok} GROUP BY day`, from, to),
      expenseByDay: all('SELECT day, SUM(amount) AS amount FROM expenses WHERE day BETWEEN ? AND ? GROUP BY day', from, to),
      incomeByHour: from === to ? all(`SELECT hour, SUM(total) AS amount FROM sales WHERE ${ok} GROUP BY hour`, from, to) : [],
      products: all(`SELECT COALESCE(p.name, i.name) AS name, SUM(i.qty) AS qty, SUM(i.qty * i.price) AS amount
        FROM sale_items i JOIN sales s ON s.id = i.sale_id LEFT JOIN products p ON p.id = i.product_id
        WHERE s.day BETWEEN ? AND ? AND s.voided_at IS NULL GROUP BY i.product_id ORDER BY amount DESC, qty DESC`, from, to),
      categories: all('SELECT category AS name, SUM(amount) AS amount FROM expenses WHERE day BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC', from, to),
      sales: withItems(all('SELECT * FROM sales WHERE day BETWEEN ? AND ? ORDER BY id DESC LIMIT 100', from, to)),
      salesCount: get('SELECT COUNT(*) AS n FROM sales WHERE day BETWEEN ? AND ?', from, to).n,
    };
  },
};

function expenseIn(b) {
  if (!CATEGORIES.includes(b.category)) fail('กรุณาเลือกหมวดต้นทุน');
  return { day: day(b.day), category: b.category, note: text(b.note, 'รายละเอียด', 120, false), amount: money(b.amount, 'จำนวนเงิน', 1) };
}

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const FONT_DIR = path.join(ROOT, 'node_modules/@fontsource-variable/anuphan');

async function readJson(req) {
  // บังคับ application/json เพื่อให้เว็บอื่นยิงคำสั่งข้ามโดเมนเข้ามาไม่ได้
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) fail('ต้องส่งข้อมูลเป็น JSON', 415);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > MAX_BODY) fail('ข้อมูลมีขนาดใหญ่เกินไป', 413);
    chunks.push(c);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* ตกไปที่ fail ด้านล่าง */ }
  return fail('รูปแบบข้อมูลไม่ถูกต้อง');
}

function matchRoute(method, pathname) {
  const m = /^(\/api\/[a-z]+)\/(\d{1,12})(\/[a-z]+)?$/.exec(pathname);
  return m
    ? [routes[`${method} ${m[1]}/:id${m[3] ?? ''}`], Number(m[2])]
    : [routes[`${method} ${pathname}`], null];
}

function sendFile(res, file, type, cache) {
  if (!type || !existsSync(file)) fail('ไม่พบหน้านี้', 404);
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
  res.end(readFileSync(file));
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://pos');
    const p = url.pathname;
    if (p.startsWith('/api/')) {
      const [handler, id] = matchRoute(req.method, p);
      if (!handler) fail('ไม่พบคำสั่งนี้', 404);
      const body = req.method === 'GET' ? null : await readJson(req);
      const out = JSON.stringify(handler({ body, id, query: url.searchParams }));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(out);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') fail('ไม่รองรับคำสั่งนี้', 405);
    const forever = 'public, max-age=31536000, immutable';
    let m;
    if ((m = /^\/uploads\/([0-9a-f-]{36}\.(jpg|png|webp))$/.exec(p))) return sendFile(res, path.join(UPLOADS, m[1]), IMAGE_TYPES[m[2]], forever);
    if ((m = /^\/font\/(index\.css|files\/[a-z0-9-]+\.woff2)$/.exec(p))) return sendFile(res, path.join(FONT_DIR, m[1]), MIME[path.extname(m[1])], forever);
    if ((m = /^\/([a-z-]+\.(?:html|css|js|svg|webmanifest))?$/.exec(p))) {
      const f = m[1] ?? 'index.html';
      return sendFile(res, path.join(ROOT, 'public', f), MIME[path.extname(f)], 'no-cache');
    }
    fail('ไม่พบหน้านี้', 404);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' });
    res.end(JSON.stringify({ error: status === 500 ? 'ระบบขัดข้อง กรุณาลองใหม่' : e.message }));
  }
});

server.listen(Number(process.env.PORT || 3000), () => console.log('POS พร้อมใช้งาน'));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.closeAllConnections(); server.close(() => { db.close(); process.exit(0); }); });
