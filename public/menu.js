import { h, api, baht, toSatang, toast, dialog, confirmBox, onSubmit, thumb } from './lib.js';

export async function menuView(root) {
  const list = h('ul', { class: 'cards' });
  async function load() {
    const products = await api('GET', '/api/products');
    list.replaceChildren(...products.map((p) => h('li', {}, h('button', { class: 'row-btn', onclick: () => edit(p) },
      thumb(p, 'thumb lg'),
      h('span', { class: 'line-main' }, h('span', { class: 'line-name' }, p.name), h('span', { class: 'price' }, baht(p.price))),
      !p.available && h('span', { class: 'tag' }, 'ปิดขาย'),
      h('span', { class: 'edit' }, 'แก้ไข')))));
    if (!products.length) list.append(h('li', { class: 'empty' }, h('h2', {}, 'ยังไม่มีเมนู'), h('p', {}, 'กด "เพิ่มเมนู" แล้วใส่ชื่อ ราคา และรูป เมนูจะไปขึ้นที่หน้าขายของทันที')));
  }

  function edit(p) {
    let image; // undefined = ไม่เปลี่ยน, null = ลบรูป, ข้อความ = รูปใหม่
    const preview = h('div', { class: 'preview' });
    const file = h('input', { type: 'file', accept: 'image/*', id: 'photo', class: 'sr' });
    const remove = h('button', { type: 'button', class: 'link', onclick: () => { image = null; file.value = ''; draw(); } }, 'ลบรูป');
    const pick = h('label', { for: 'photo', class: 'btn' });
    const draw = () => {
      const src = image === undefined ? p?.image : image;
      preview.replaceChildren(src ? h('img', { src, alt: 'ตัวอย่างรูปเมนู' }) : h('span', {}, 'ยังไม่มีรูป'));
      pick.textContent = src ? 'เปลี่ยนรูป' : 'เลือกรูป';
      remove.hidden = !src;
    };
    const name = h('input', { id: 'name', required: true, maxlength: 80, value: p?.name ?? '', autocomplete: 'off' });
    const price = h('input', { id: 'price', required: true, inputmode: 'decimal', value: p ? String(p.price / 100) : '', autocomplete: 'off' });
    const avail = h('input', { type: 'checkbox' });
    avail.checked = p?.available ?? true;
    const submit = h('button', { class: 'btn primary', type: 'submit' }, 'บันทึกเมนู');
    const form = h('form', { class: 'dlg-body' },
      h('div', { class: 'photo-row' }, preview, h('div', {}, file, pick, remove)),
      h('label', { for: 'name' }, 'ชื่อเมนู'), name,
      h('label', { for: 'price' }, 'ราคาขาย (บาท)'), price,
      h('label', { class: 'check' }, avail, 'เปิดขายอยู่'),
      h('p', { class: 'form-error', role: 'alert' }),
      h('div', { class: 'actions' },
        p && h('button', { type: 'button', class: 'btn danger-text', onclick: async () => {
          if (!await confirmBox('ลบเมนู', `ลบ "${p.name}" ออกจากหน้าขาย ยอดขายเก่าในรายงานยังอยู่ครบ`, 'ลบเมนู')) return;
          try { await api('DELETE', `/api/products/${p.id}`); d.close(); toast('ลบเมนูแล้ว'); await load(); } catch (x) { toast(x.message, true); }
        } }, 'ลบเมนู'), submit));
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      submit.disabled = true;
      try { image = await shrink(file.files[0]); draw(); } catch { toast('เปิดไฟล์รูปนี้ไม่ได้ ลองใช้ไฟล์ JPG หรือ PNG', true); } finally { submit.disabled = false; }
    });
    onSubmit(form, async () => {
      const satang = toSatang(price.value);
      if (satang === null) { price.focus(); throw new Error('ราคาต้องเป็นตัวเลข เช่น 45 หรือ 45.50'); }
      await api(p ? 'PUT' : 'POST', p ? `/api/products/${p.id}` : '/api/products', { name: name.value, price: satang, available: avail.checked, image });
      d.close(); toast(p ? 'บันทึกเมนูแล้ว' : 'เพิ่มเมนูแล้ว'); await load();
    });
    draw();
    const d = dialog(p ? 'แก้ไขเมนู' : 'เพิ่มเมนู', form);
    if (!p) name.focus();
  }

  await load();
  root.append(h('div', { class: 'page narrow' },
    h('div', { class: 'page-head' }, h('h1', {}, 'เมนู'), h('button', { class: 'btn primary', onclick: () => edit() }, 'เพิ่มเมนู')), list));
}

/** ตัดรูปเป็นสี่เหลี่ยมจัตุรัสและย่อก่อนส่ง รูปจากกล้องมือถือจึงไม่หนักเครื่อง */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight), size = Math.min(640, side);
    const c = h('canvas', { width: size, height: size }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}
