# เอาขึ้นเว็บเดโมฟรี: Render + Aiven MySQL

เว็บเดโมสำหรับให้ลูกค้าลองใช้ — ไม่เสียเงิน ไม่ต้องผูกบัตร
- **Aiven** = ฐานข้อมูล MySQL 8 ฟรี
- **Render** = รันเว็บ (backend เสิร์ฟหน้าเว็บที่ build แล้วด้วย → ลิงก์เดียว `https://<ชื่อ>.onrender.com`)

ข้อจำกัดของแบบฟรี
- Render หลับเมื่อไม่มีคนเข้า 15 นาที → คนแรกรอ ~30–60 วินาที (เปิดลิงก์ทิ้งไว้ก่อนนัดลูกค้า)
- รูปเมนูตั้งต้น 44 เมนูอยู่ใน git (`backend/database/menu-images`) ไม่หาย แต่รูปที่อัปโหลดเพิ่มทางหน้าเว็บจะหายเมื่อ deploy ใหม่/รีสตาร์ต (ข้อมูลใน DB ไม่หาย)
- DB ที่สร้างก่อนมีรูปตั้งต้น: `$env:ENV_FILE='.env.aiven'; npm run db:images; Remove-Item Env:ENV_FILE`
- ทุกคนที่เข้าเว็บใช้ข้อมูลชุดเดียวกัน

---

## 1) สร้างฐานข้อมูลที่ Aiven

1. สมัครที่ https://console.aiven.io
2. **Create service** → เลือก **MySQL** → แผน **Free** → ตั้งชื่อ เช่น `food-pos-db` → Create
3. รอสถานะเป็น **Running** แล้วเปิดหน้า **Overview** จด:
   `Host`, `Port`, `User` (avnadmin), `Password`
4. กด **Download** ที่ช่อง **CA certificate** → ได้ไฟล์ `ca.pem` → วางไว้ที่ `backend/ca.pem`
   (ไฟล์ `*.pem` อยู่ใน .gitignore แล้ว จะไม่ถูก commit)

## 2) สร้างตาราง + ข้อมูลตัวอย่างบน Aiven (รันจากเครื่องเรา ครั้งเดียว)

สร้างไฟล์ `backend/.env.aiven` (ไม่ถูก commit):

```env
NODE_ENV=production
JWT_SECRET=ใส่อะไรก็ได้ยาวกว่า16ตัวอักษร_ใช้แค่ตอนรันสคริปต์
DB_HOST=<Host จาก Aiven>
DB_PORT=<Port จาก Aiven>
DB_USER=avnadmin
DB_PASSWORD=<Password จาก Aiven>
DB_NAME=food_pos
DB_SSL=true
DB_SSL_CA=ca.pem
```

แล้วรันใน PowerShell (ที่โฟลเดอร์ `backend`):

```powershell
$env:ENV_FILE='.env.aiven'; npm run db:setup; Remove-Item Env:ENV_FILE
```

> ⚠️ อย่าลืม `Remove-Item Env:ENV_FILE` — ถ้าค้างไว้ คำสั่ง `npm run ...` ถัดไปในหน้าต่างนั้นจะไปแก้ฐานข้อมูลบน Aiven
> รัน `db:setup` ซ้ำเมื่อไหร่ = **รีเซ็ตข้อมูลเดโมกลับเป็นค่าเริ่มต้น** (ใช้ล้างข้อมูลที่ลูกค้าลองไว้ได้)

ตรวจผล: `$env:ENV_FILE='.env.aiven'; npm run db:check; Remove-Item Env:ENV_FILE`

## 3) push โค้ดขึ้น GitHub

Render อ่านไฟล์ `render.yaml` จาก branch ที่เลือก — merge เข้า `main` ก่อน หรือเลือก branch ที่มีไฟล์นี้ตอนสร้าง

## 4) สร้างเว็บที่ Render

1. สมัครที่ https://render.com (ล็อกอินด้วย GitHub ได้)
2. **New +** → **Blueprint** → เลือก repo `POS-Project` (และ branch)
3. Render อ่าน `render.yaml` แล้วถามค่าที่ต้องกรอกเอง:

   | ค่า | ใส่ |
   |---|---|
   | `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` | ค่าจาก Aiven |
   | `DB_SSL_CA` | เปิด `ca.pem` ด้วย Notepad แล้ว **คัดลอกทั้งไฟล์** มาวาง (รวมบรรทัด BEGIN/END) |
   | `CLIENT_URL` | ลิงก์เว็บ เช่น `https://food-pos-demo.onrender.com` (แก้ทีหลังได้ — เว็บกับ API อยู่โดเมนเดียวกันจึงไม่สำคัญมาก) |

   `JWT_SECRET` Render สุ่มให้อัตโนมัติ, ค่าอื่นตั้งไว้ใน `render.yaml` แล้ว
4. กด **Apply** → รอ build ~3–5 นาที → เปิดลิงก์ที่ได้
5. ตรวจว่าเชื่อม DB ได้: เปิด `https://<ชื่อ>.onrender.com/api/health` ต้องเห็น `"connected":true`

หลังจากนี้ push โค้ดขึ้น branch นั้นเมื่อไหร่ Render จะ deploy ใหม่ให้อัตโนมัติ

## 5) ก่อนส่งลิงก์ให้ลูกค้า

- เข้าเว็บด้วย `admin/admin1234` → หน้า **จัดการผู้ใช้** เปลี่ยนรหัสผ่านทั้ง 3 บัญชี
  (ลิงก์เป็นสาธารณะ ใครรู้รหัสตั้งต้นก็เข้าได้) แล้วส่งรหัสใหม่ให้ลูกค้า
- แนะนำลูกค้า: เปิดหน้า **ครัว** ไว้อีกแท็บ/อีกเครื่อง แล้วสั่งจากหน้า **POS** จะเห็นออเดอร์เด้งทันที
- ปุ่มพิมพ์ = หน้าต่างพิมพ์ของเบราว์เซอร์ (เลือก "บันทึกเป็น PDF" ได้)
- สแกนบาร์โค้ดด้วยกล้องที่หน้า **ส่งมอบ** ใช้ได้บน Chrome Android (เว็บเป็น HTTPS แล้ว) เครื่องอื่นพิมพ์เลขคิวแทน

## แก้ปัญหา

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| Deploy ล้ม `JWT_SECRET ...` | ตรวจว่ามี `JWT_SECRET` ใน Environment ของ Render |
| `/api/health` แสดง `connected:false` | ค่า `DB_*` ผิด หรือบริการ Aiven ถูกพัก (เข้า Aiven กด Power on) — ดู Logs ใน Render |
| `self-signed certificate` / `unable to verify` | `DB_SSL_CA` วางไม่ครบ — คัดลอก `ca.pem` ใหม่ทั้งไฟล์ |
| เปิดเว็บแล้วรอนาน | Render หลับอยู่ รอ ~1 นาที |
