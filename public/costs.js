import { h, api, baht, toSatang, toast, dialog, confirmBox, onSubmit, today, addDays, dayLong } from './lib.js';

const CATEGORIES = ['วัตถุดิบ', 'บรรจุภัณฑ์', 'ค่าแรง', 'ค่าเช่าที่', 'ค่าน้ำ ไฟ แก๊ส', 'อื่นๆ'];

function costForm(e, saved) {
  const amount = h('input', { id: 'amount', required: true, inputmode: 'decimal', autocomplete: 'off', value: e ? String(e.amount / 100) : '' });
  const category = h('select', { id: 'category' }, CATEGORIES.map((c) => h('option', { value: c }, c)));
  if (e) category.value = e.category;
  const note = h('input', { id: 'note', maxlength: 120, autocomplete: 'off', placeholder: 'เช่น นมสด 5 ลิตร', value: e?.note ?? '' });
  const date = h('input', { id: 'date', type: 'date', required: true, value: e?.day ?? today() });
  const form = h('form', { class: 'cost-form' },
    h('div', {}, h('label', { for: 'amount' }, 'จำนวนเงิน (บาท)'), amount),
    h('div', {}, h('label', { for: 'category' }, 'หมวด'), category),
    h('div', {}, h('label', { for: 'note' }, 'รายละเอียด (ไม่ใส่ก็ได้)'), note),
    h('div', {}, h('label', { for: 'date' }, 'วันที่จ่าย'), date),
    h('p', { class: 'form-error', role: 'alert' }),
    h('button', { class: 'btn primary', type: 'submit' }, 'บันทึกต้นทุน'));
  onSubmit(form, async () => {
    const satang = toSatang(amount.value);
    if (!satang) { amount.focus(); throw new Error('จำนวนเงินต้องเป็นตัวเลขมากกว่า 0'); }
    await api(e ? 'PUT' : 'POST', e ? `/api/expenses/${e.id}` : '/api/expenses', { amount: satang, category: category.value, note: note.value, day: date.value });
    if (!e) { amount.value = ''; note.value = ''; amount.focus(); }
    toast('บันทึกต้นทุนแล้ว');
    await saved();
  });
  return form;
}

export async function costsView(root) {
  const month = h('input', { type: 'month', value: today().slice(0, 7), 'aria-label': 'เดือนที่แสดง', onchange: () => load().catch((x) => toast(x.message, true)) });
  const sum = h('strong'), list = h('ul', { class: 'ledger' });
  async function load() {
    if (!/^\d{4}-\d{2}$/.test(month.value)) month.value = today().slice(0, 7);
    const from = `${month.value}-01`, to = addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1);
    const rows = await api('GET', `/api/expenses?from=${from}&to=${to}`);
    sum.textContent = baht(rows.reduce((s, r) => s + r.amount, 0));
    const out = [];
    let last;
    for (const r of rows) {
      if (r.day !== last) out.push(h('li', { class: 'day' }, dayLong(last = r.day)));
      out.push(h('li', {}, h('button', { class: 'row-btn', onclick: () => edit(r) },
        h('span', { class: 'line-main' }, h('span', { class: 'line-name' }, r.note || r.category), r.note && h('span', { class: 'muted' }, r.category)),
        h('span', { class: 'line-sum' }, baht(r.amount)), h('span', { class: 'edit' }, 'แก้ไข'))));
    }
    if (!rows.length) out.push(h('li', { class: 'empty' }, h('p', {}, 'เดือนนี้ยังไม่มีรายการต้นทุน กรอกรายการแรกได้จากฟอร์มด้านบน')));
    list.replaceChildren(...out);
  }
  function edit(r) {
    const form = costForm(r, async () => { d.close(); toast('แก้ไขต้นทุนแล้ว'); await load(); });
    form.classList.add('dlg-body');
    form.append(h('button', { type: 'button', class: 'btn danger-text', onclick: async () => {
      if (!await confirmBox('ลบรายการต้นทุน', `ลบ "${r.note || r.category}" ${baht(r.amount)} การลบนี้ย้อนกลับไม่ได้`, 'ลบรายการ')) return;
      try { await api('DELETE', `/api/expenses/${r.id}`); d.close(); toast('ลบรายการแล้ว'); await load(); } catch (x) { toast(x.message, true); }
    } }, 'ลบรายการ'));
    const d = dialog('แก้ไขต้นทุน', form);
  }
  await load();
  root.append(h('div', { class: 'page narrow' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'ต้นทุน'), h('p', { class: 'muted' }, 'ยอดที่กรอกจะไปหักกับรายรับในหน้ารายงาน'))),
    h('section', { class: 'panel', 'aria-label': 'เพิ่มต้นทุน' }, costForm(null, load)),
    h('div', { class: 'ledger-head' }, month, h('span', {}, 'รวม ', sum)), list));
}
