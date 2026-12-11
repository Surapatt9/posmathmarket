# Math Market POS

ระบบขายหน้าร้านแบบรับเงินสดอย่างเดียว ไม่เชื่อมต่อการตัดเงินใดๆ

## เปิดใช้งาน

```bash
docker compose up -d --build
```

เปิด <http://localhost:8090>

- หยุด: `docker compose stop` และเปิดอีกครั้ง: `docker compose start`
- ข้อมูลและรูปอยู่ใน Docker volume `posmathmarket_pos-data` **อย่าใช้ `docker compose down -v`** เพราะจะลบข้อมูลทั้งหมด

## สำรองข้อมูล

```bash
docker compose stop && docker cp posmathmarket:/data ./data && docker compose start
```

## เปิดจากมือถือหรือแท็บเล็ตในวง Wi-Fi เดียวกัน

สร้างไฟล์ `.env` ใส่ `POS_BIND=0.0.0.0` แล้วรัน `docker compose up -d` จากนั้นเปิด `http://<IP ของเครื่องนี้>:8090`

ระบบยังไม่มีหน้าล็อกอิน ทุกคนในวง Wi-Fi จะเปิดดูและแก้ข้อมูลได้ จึงควรใช้กับ Wi-Fi ส่วนตัวของร้านเท่านั้น

## วิธีคิดกำไร

กำไร = รายรับจากบิลที่ไม่ได้ยกเลิก − ต้นทุนที่กรอกในหน้า "ต้นทุน" ตามช่วงวันที่ที่เลือก

## โครงสร้าง

- `server.js` API และฐานข้อมูล SQLite (Node.js 22 ไม่ใช้ framework)
- `public/` หน้าเว็บ: `sell.js` ขาย, `menu.js` เมนู, `costs.js` ต้นทุน, `report.js` และ `charts.js` รายงาน
