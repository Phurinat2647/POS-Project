# CLAUDE.md

คู่มือสำหรับ Claude Code เมื่อทำงานในโปรเจกต์นี้

## ภาพรวม

Food POS Management System — ระบบ POS ร้านอาหารตามสั่ง แยกเป็น 2 โปรเจกต์:
- `backend/` — Node.js + Express (CommonJS), `mysql2/promise` (ไม่ใช้ ORM), JWT, `bcryptjs`, Socket.IO
- `frontend/` — React + Vite (ESM), Tailwind CSS v4, React Router, Axios, Recharts, Lucide React, SweetAlert2

ผู้ใช้สื่อสารภาษาไทย — ตอบเป็นภาษาไทย ข้อความใน UI และข้อความ error จาก API เป็นภาษาไทย

## สถานะการพัฒนา

พัฒนาทีละ Phase และต้องรอผู้ใช้ยืนยันก่อนเริ่ม Phase ถัดไป

| Phase | งาน | สถานะ |
|---|---|---|
| 1 | โครงสร้างโปรเจกต์, เชื่อมต่อ MySQL, Schema, Seed | ✅ เสร็จ |
| 2 | Auth (JWT + Role), Dashboard, จัดการเมนู/หมวดหมู่/ตัวเลือก | ✅ เสร็จ |
| 3 | POS, Orders, Kitchen (Socket.IO) | ✅ เสร็จ |
| 4 | Payment + ใบเสร็จ, Inventory, Sales Report | ✅ เสร็จ |
| 5 | ทดสอบระบบ / API / Responsive | ✅ เสร็จ |
| 6 | จัดการผู้ใช้, สูตรอาหาร + ตัดสต็อกอัตโนมัติ, รายงาน PDF | ✅ เสร็จ |
| 7 | Security, Backup อัตโนมัติ, Deploy | 🚧 Deploy เดโม (Render + Aiven) เสร็จ — เหลือ Security, Backup |
| 8 | UAT, คู่มือผู้ใช้/ติดตั้ง/API, สไลด์พรีเซนต์ | ⏳ |
| 9 | หลายสาขา (3 สาขา): 9.1 สาขา+ผูกพนักงาน → 9.2 ออเดอร์/Real-time แยกสาขา → 9.3 สต็อกแยกสาขา → 9.4 ตั้งค่า/เอกสารต่อสาขา → 9.5 รายงานตามสาขา → 9.6 ทดสอบ+deploy | ✅ เสร็จ (9.1–9.6) |
| 10 | Delivery (ไม่เชื่อมแอปภายนอก) — รอคุยรายละเอียดกับผู้ใช้หลัง Phase 9 | ⏳ |

ลำดับที่ตกลงกัน: Phase 9 → 10 แล้วค่อยกลับไปทำ Security/Backup (7) และ UAT (8)
ข้อตกลง Phase 9 จากผู้ใช้: **admin (ผู้จัดการ/เจ้าของ) เห็นทุกสาขา**, cashier/kitchen ประจำ 1 สาขา; **เมนูและราคาใช้ร่วมกันทุกสาขา**; **สต็อกวัตถุดิบแยกสาขา** (ยังไม่มีการโอนวัตถุดิบระหว่างสาขา)

เมื่อจบแต่ละ Phase ให้อัปเดตตารางนี้และตาราง "ความคืบหน้า" ใน `README.md`
ห้ามบอกว่าฟีเจอร์ใช้งานได้ถ้ายังไม่ได้เชื่อมต่อ API/DB จริงและทดสอบแล้ว

## คำสั่ง

```bash
# Database (XAMPP MariaDB 10.4, root ไม่มีรหัสผ่าน) — ถ้ายังไม่รัน:
/c/xampp/mysql/bin/mysqld.exe --defaults-file=/c/xampp/mysql/bin/my.ini --standalone   # รันเป็น background

# Backend (cd backend)
npm run dev                 # nodemon, http://localhost:5000/api
npm run db:setup            # ⚠️ DROP + สร้างตารางใหม่ + seed (ข้อมูลเดิมหาย)
npm run db:setup -- --schema-only
npm run db:migrate          # ปรับ DB ที่มีข้อมูลอยู่แล้วให้ตรง schema.sql (ไม่ลบข้อมูล, รันซ้ำได้) — backup ก่อนรันกับ DB จริง
npm run db:recipes [-- --replace]  # ใส่สูตรมาตรฐานจาก database/recipes.js (จับคู่ด้วยชื่อเมนู/วัตถุดิบ; db:setup เรียกให้เองพร้อมยอดตัวอย่าง)
npm run db:images [-- --replace]  # ใส่รูปเมนูตั้งต้น (database/menu-images.js + โฟลเดอร์ menu-images ใน git; db:setup เรียกให้เอง)
npm run db:check            # จำนวนแถว + Foreign Keys + ทดสอบภาษาไทย
npm run hash -- <password>  # สร้าง bcrypt hash
npm test                    # ทดสอบ API (node:test) บน DB แยก food_pos_test — สร้างใหม่ทุกไฟล์ ไม่แตะ food_pos

# Frontend (cd frontend)
npm run dev                 # http://localhost:5173 (proxy /api, /uploads, /socket.io -> :5000)
npm run build               # ใช้ตรวจว่าโค้ดคอมไพล์ผ่าน
node scripts/responsive-check.mjs [--shots <dir>]   # Chrome headless ตรวจทุกหน้า x 375/768/1366px (ต้องรัน backend+frontend ก่อน)
```

ตรวจ syntax ของ backend: `node --check <file>` / ทดสอบ API ด้วย `curl` หลังรันเซิร์ฟเวอร์
ทดสอบบน DB จริงแล้ว ให้ `mysqldump` ตารางที่จะถูกแก้ไว้ก่อน และ restore หลังทดสอบ (ไม่ทิ้งข้อมูลทดสอบไว้ใน DB ของผู้ใช้)
ทดสอบ UI ด้วยข้อมูลทดสอบ: รัน backend ด้วย `DB_NAME=food_pos_test` (หยุด nodemon ของผู้ใช้ก่อน — TaskStop ไม่ฆ่า child `node src/server.js` ต้องเช็กพอร์ต 5000) แล้วสลับกลับ
backup ฐานข้อมูลเก็บที่ `backups/` (อยู่ใน .gitignore)
Deploy เดโม: `render.yaml` + `docs/deploy-render.md` — production backend เสิร์ฟ `frontend/dist` เอง (SPA fallback ใน `app.js`), `DB_SSL`/`DB_SSL_CA`, `TRUST_PROXY`, `ENV_FILE=.env.aiven` ให้สคริปต์ db:* ชี้ DB อื่น
เทสต์ API อยู่ที่ `backend/tests/*.test.js` (`helpers.js`: `startServer()` → `{ request, tokens, pool }`, DB `food_pos_test`) — เพิ่มฟีเจอร์ใหม่ให้เพิ่มเทสต์ด้วย; ยังไม่มี linter
endpoint ใหม่ที่ผูกสาขา ให้เพิ่มกรณีใน `tests/branchIsolation.test.js` (3 สาขา: พนักงานเข้าถึงข้อมูลสาขาอื่นไม่ได้ แม้ส่ง `X-Branch-Id` ปลอม)

บัญชีทดสอบ: `admin/admin1234`, `cashier/cashier1234`, `kitchen/kitchen1234`

## โครงสร้าง Backend

```
backend/src/
  config/       env.js (อ่าน .env, ปิดโปรแกรมถ้า JWT_SECRET ไม่ถูกต้อง), database.js (pool + withTransaction),
                socket.js (JWT handshake, ห้อง role:<role>, emitEvent(event, payload) — เรียกใน controller หลัง service commit แล้ว),
                upload.js (multer รูปเมนู -> uploads/menus, uploadMenuImage / removeMenuImage)
  routes/       <module>.routes.js — รวมใน routes/index.js ภายใต้ /api
  controllers/  รับ req/validate/ส่ง response — บางที่สุด
  services/     business logic + SQL
  models/       (ถ้าจำเป็น) query helper ของแต่ละตาราง
  middlewares/  errorHandler.js (notFound + errorHandler), auth.js (authenticate → req.user, authorize(...roles)), loginLimiter.js
  utils/        ApiError, asyncHandler, money (toSatang/toBaht), jwt, validate (requiredString/money/id/bool/oneOf/quantity/password/username — ใช้ใน controller)
backend/database/schema.sql, seed.sql   — แหล่งความจริงของโครงสร้างฐานข้อมูล
backend/database/menu-images.js         — รูปเมนูตั้งต้น (ชื่อเมนู -> ไฟล์ใน database/menu-images/); app.js เสิร์ฟโฟลเดอร์นี้ที่ /uploads/menus เป็นตัวสำรองเมื่อไม่มีไฟล์ใน uploads (Render ล้าง uploads ตอน deploy)
backend/database/recipes.js             — วัตถุดิบ + สูตรมาตรฐานของเมนูตั้งต้น (ใช้โดย scripts/db-recipes.js; เปลี่ยนชื่อเมนูใน seed ต้องแก้ที่นี่ด้วย)
backend/scripts/db-migrate.js           — migration แบบ idempotent สำหรับ DB เดิม: แก้ schema.sql แล้วเพิ่มขั้นใน MIGRATIONS ด้วยเสมอ
```

แนวทางเพิ่มโมดูลใหม่: `routes -> controller -> service` ห่อ controller ด้วย `asyncHandler`
และโยน `ApiError.badRequest() / notFound() / forbidden() / conflict()` แทนการส่ง response error เอง

รูปแบบ response:
- สำเร็จ: `{ success: true, data, message? }`
- ผิดพลาด: `{ success: false, message, details? }` (สร้างโดย `errorHandler` เท่านั้น)
- `errorHandler` แปลง MySQL error ให้แล้ว: ER_DUP_ENTRY→409, FK ถูกอ้างอิง→409, CHECK (errno 3819/4025)→400

## กฎสำคัญของระบบ (ห้ามละเมิด)

- **ราคาคำนวณที่ Backend เท่านั้น** — รับจาก frontend แค่ `menu_id`, `option_ids`, `quantity`, `note` แล้วดึงราคาจาก DB ใหม่เสมอ
- **คำนวณเงินเป็นสตางค์** ด้วย `utils/money.js` (`toSatang`/`toBaht`) — pool ตั้ง `decimalNumbers: true` จึงได้ DECIMAL เป็น number
- **ใช้ `withTransaction(conn => ...)`** สำหรับการสร้างออเดอร์, รับชำระเงิน, และรายการรับเข้า/เบิกออกวัตถุดิบ — ทุก query ภายในต้องใช้ `conn` ไม่ใช่ `pool`
- **Snapshot** — `order_items` เก็บ `menu_name`, `category_name`, `unit_price`, `options_price`, `line_total`; `order_item_options` เก็บชื่อ/ราคาตัวเลือก รายงานและใบเสร็จต้องอ่านจาก snapshot ไม่ join ไปที่ `menus`
- **เลขออเดอร์** สร้างจาก `order_sequences` ภายใน transaction:
  `INSERT INTO order_sequences (seq_date,last_no) VALUES (CURDATE(),1) ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)` รูปแบบ `YYYYMMDD-NNNN`
  (หลัง INSERT อ่าน `last_no` กลับด้วย `SELECT ... WHERE seq_date = ?` — อย่าพึ่ง `LAST_INSERT_ID()` เพราะแถวแรกของวันไม่ได้ตั้งค่า) ดู `order.service.js`
- **สถานะออเดอร์** — pending → preparing → completed → delivered, ยกเลิกได้จาก pending/preparing เท่านั้น (ครัวยกเลิกไม่ได้, ชำระแล้วยกเลิกไม่ได้)
  `delivered` (ส่งมอบ) ทำที่หน้า `/handover` โดย admin/cashier เท่านั้น ต้อง `payment_status='paid'` บันทึก `delivered_at`/`delivered_by`
- **Flow ของร้าน (SUNMI V3)**: แคชเชียร์รับออเดอร์+ชำระเงิน → ครัวพิมพ์สติ๊กเกอร์กล่องมีบาร์โค้ด → จุดส่งมอบสแกนบาร์โค้ด → ส่งมอบ + พิมพ์ใบเสร็จ
  บาร์โค้ด Code128 = `<เลขออเดอร์>-<ลำดับกล่อง>` (เช่น `20261128-0001-2`) — `parseBoxCode` ใน backend `order.service` ต้องตรงกับ `utils/boxLabels.js`;
  `GET /orders/lookup?code=` (admin/cashier) คืน `{ order, box, boxes }`
  **Phase 9.2**: บาร์โค้ดใหม่ = `<branch_id 2 หลัก><เลขออเดอร์>-<กล่อง>` เช่น `0220261128-0001-3` (ไม่มีขีดเพื่อให้ Code128 ≤ ~52 มม. บนสติ๊กเกอร์ 60 มม.; id ≥ 100 ใช้ `<id>-<เลขออเดอร์>`),
  `orderCode`/`boxCode(order, no)`/`codeMatchesOrder` ใน `utils/boxLabels.js`; รหัสเดิมไม่มีสาขา (สติ๊กเกอร์เก่า/พิมพ์เลขคิว) ค้นในสาขาที่ทำงานอยู่ — admin ทุกสาขาเจอเลขซ้ำ → 409
  ใช้ `SELECT ... FOR UPDATE` ใน transaction; `TRANSITIONS` ใน backend ต้องตรงกับ `ORDER_NEXT_STEP`/`canCancelOrder` ใน `frontend/src/utils/labels.js`
- **Socket events**: `order:created`, `order:updated` (`{ order }`) ส่งด้วย `emitOrderEvent` เฉพาะห้อง `branch:<order.branchId>` + `branch:all` (admin โหมดทุกสาขา);
  `menu:updated` (`{ menu }`) ส่งทุก role — socket เข้าห้องสาขาตอน handshake (`auth.branchId` จาก `SocketContext` = สาขาที่ admin เลือก, พนักงานใช้สาขาที่ประจำเสมอ)
- **Payment** — 1 ออเดอร์ชำระได้ครั้งเดียว (`UNIQUE(order_id)`), ต้องอัปเดต `orders.payment_status='paid'` และ `paid_at` ใน transaction เดียวกัน
  (`payment.service.js`: lock ด้วย FOR UPDATE, ส่วนลด amount/percent คำนวณจาก `orders.subtotal` ใน DB, เขียน `orders.discount/total` ตอนชำระ)
  ค่าตั้งต้นที่ผู้ใช้เลือก: admin+cashier ให้ส่วนลดได้, ชำระได้ทั้งตอนส่งออเดอร์และภายหลัง
  **VAT (บวกเพิ่ม)**: เปิด/ปิดที่ `/settings` (`settings.vat_enabled` ค่าตั้งต้น 0, `vat_rate` ค่าตั้งต้น 7) —
  ตอนชำระ `vat = round((subtotal - discount) × rate%)` สตางค์, `total = subtotal - discount + vat`, เก็บ snapshot `orders.vat_rate/vat_amount`
  (ใบเสร็จเก่าไม่เปลี่ยนเมื่อแก้ค่าภายหลัง); ยอดขายสุทธิ/Dashboard = `orders.total` (รวม VAT), รายเมนู/หมวดไม่รวม VAT;
  สูตรฝั่ง frontend (`PaymentModal.vatSatang`) ต้องตรงกับ `payment.service.vatSatang`
- **สต็อก (แยกสาขา — Phase 9.3)** — ยอดอยู่ที่ `ingredient_stocks (branch_id, ingredient_id, quantity)` (ไม่มีแถว = 0; `ingredients` ใช้ร่วมกันทุกสาขา: ชื่อ/หน่วย/`min_quantity`/ต้นทุน)
  เปลี่ยนยอดผ่าน `inventory.service` เท่านั้น (`ensureStockRows` แล้ว FOR UPDATE แถวของสาขา, คำนวณหน่วย 1/1000) และบันทึก `inventory_transactions` (มี `branch_id`) ทุกครั้ง;
  ใช้ `req.branchId`: พนักงาน = สาขาตัวเอง, admin ทุกสาขา = `list`/`getById` คืนยอดรวม + `stocks` รายสาขา, ทำรายการ/ใส่ยอดเริ่มต้นไม่ได้ (400 `requireBranch`); ประวัติกรองตามสาขา (ทุกสาขาแสดง `branchName`);
  ลบสาขาที่มีประวัติสต็อกไม่ได้ (409); ไม่มีการโอนวัตถุดิบข้ามสาขา
  - ทำเอง: `addTransaction` — `out` ห้ามเกินคงเหลือ, `adjust` รับยอดที่นับได้ (`newBalance`) แล้วบันทึก `quantity = |ส่วนต่าง|`
  - อัตโนมัติ (ผู้ใช้เลือก): `deductForOrder` ตัดจากคลังของ **สาขาของออเดอร์** ตามสูตร `menu_ingredients` × จำนวน **ตอนสร้างออเดอร์** ใน transaction เดียวกัน (type `out`, มี `order_id`)
    **ยอดห้ามติดลบ** (CHECK `chk_ingredient_stocks_qty`) — วัตถุดิบไม่พอ → 409 ทั้งใบ (`err.stockShortage`, `details` = รายการที่ขาด) rollback ทั้งออเดอร์; ข้ามวัตถุดิบที่ปิดใช้งาน; คืน `stockWarnings` (≤ ขั้นต่ำ) ให้ POS แจ้งเตือน
  - **เมนูหมดแยกสาขา** — ตาราง `menu_branch_sold_out (branch_id, menu_id, is_auto)` (ไม่มีแถว = พร้อมขาย; `menus` ไม่มีคอลัมน์สถานะแล้ว);
    `menu.service`/`pos.service` คืน `status`/`autoSoldOut` ของ `req.branchId` — admin ทุกสาขา: `status` = sold_out เมื่อหมดทุกสาขาที่เปิด + `soldOutBranches`;
    `PATCH /menus/:id/status` และ `status` ในฟอร์มเมนูมีผลกับสาขาที่ทำงานเท่านั้น (ทุกสาขา → 400 / ไม่แตะสถานะ); `order.service.priceItems` เช็กหมดในสาขาที่ขาย
  - **เมนูหมดอัตโนมัติ** `menuAvailability.service`: `sync()` วนทุกสาขาที่เปิด ตั้งเมนูที่วัตถุดิบ **ของสาขานั้น** ไม่พอทำ 1 จานเป็นหมด (`is_auto=1`) และลบแถวเมื่อพอ (เฉพาะ auto — ที่ผู้ใช้ตั้งหมดเองไม่แตะ) คืน `changes` [{branchId, menuId, soldOut}];
    สาขาใหม่ยังไม่มีวัตถุดิบ → เมนูที่มีสูตรหมดจนกว่าจะรับเข้า (สร้าง/แก้สาขาเรียก sync);
    controller เรียก `syncAndNotify()` (ส่ง `menu:updated` ห้อง `branch:<id>` ด้วยสถานะของสาขา + `branch:all` ด้วยสถานะรวม — `notifyMenuChanges`/`notifyMenu`) หลังทุกการเปลี่ยนยอด/สูตร/สถานะวัตถุดิบ รวมถึงตอนออเดอร์ถูกปฏิเสธเพราะวัตถุดิบไม่พอ; ตั้งเมนูเป็นพร้อมขายเองตอนวัตถุดิบไม่พอ → 400
    `restockForOrder` คืนตามรายการที่ตัดจริงของออเดอร์นั้น (ไม่ใช่สูตรปัจจุบัน) เมื่อ **ยกเลิก**; ล็อกวัตถุดิบเรียงตาม id กัน deadlock
  - **ตัวเลือกตัดสต็อกด้วย** (`inventory.service.lineUsage`): ต่อจาน = สูตรเมนู × (100 + Σ`menu_options.recipe_extra_percent`)/100 (เช่น พิเศษ = 50)
    + วัตถุดิบของตัวเลือก `option_ingredients` (เช่น ไข่ดาว = ไข่ไก่ 1) แล้วคูณจำนวนจาน — รวมขนาดค่าเริ่มต้นที่ระบบเลือกให้;
    **หน่วยในสูตร**: `menu_ingredients/option_ingredients.quantity` เป็นหน่วยหลักของวัตถุดิบเสมอ, `display_unit` = หน่วยที่เลือกใน `RecipeModal` (กิโลกรัม↔ขีด/กรัม, ลิตร↔มิลลิลิตร/ช้อนโต๊ะ/ช้อนชา) —
    ส่ง `{ ingredientId, quantity (หน่วยที่เลือก), displayUnit }` แล้ว `recipe.service.convertUnit` แปลงเป็นหน่วยหลัก (ละเอียดเกิน 0.001 หน่วยหลัก → 400); ตาราง `backend/src/utils/units.js` ต้องตรงกับ `frontend/src/utils/units.js`;
    แก้ที่ `GET/PUT /menu-options/:id/recipe` (admin, `recipe.service.get/setOptionRecipe`) — หน้า `/menu-options` ปุ่มหมวกเชฟ (`RecipeModal option=`);
    เมนูหมดอัตโนมัติยังคิดจากสูตรเมนูอย่างเดียว; ค่าตั้งต้นใน `OPTION_RECIPES` ของ `database/recipes.js` (จับคู่ด้วยชื่อตัวเลือก)
- **สาขา (Phase 9.1)** `branch.service.js` — `users.branch_id`: cashier/kitchen ต้องประจำ 1 สาขาที่เปิดใช้งาน, admin = NULL (เห็นทุกสาขา);
  ปิด/ลบสาขาที่ยังมีพนักงานไม่ได้ (409), ต้องเหลือสาขาที่เปิด ≥ 1; `authenticate` ตั้ง `req.branchId` = สาขาที่ทำงาน
  (พนักงาน = สาขาตัวเอง, admin = header `X-Branch-Id` ที่เลือกจาก `components/BranchSwitcher.jsx` ที่ Topbar — เก็บ `localStorage['food_pos_branch']` ผ่าน `getSelectedBranchId` ใน `api.js`; ไม่ส่ง/ไม่พบ = null = ทุกสาขา — แต่ถ้ามีสาขาที่เปิดใช้งานสาขาเดียวจะใช้สาขานั้นอัตโนมัติ เพราะ Topbar ซ่อนตัวเลือก; กติกาอยู่ที่ `branch.service.resolveWorkingBranch` ใช้ทั้ง HTTP และ socket, frontend อ่าน `user.currentBranchId` จาก `/auth/me` (login เรียก me ต่อ));
  `GET /auth/me` คืน `currentBranchId`; ขั้นต่อไป (9.3+) ให้ใช้ `req.branchId` กรอง/บันทึกข้อมูลแยกสาขา
- **ออเดอร์แยกสาขา (Phase 9.2)** — `orders.branch_id` NOT NULL, เลขออเดอร์นับต่อสาขา (`order_sequences` PK `(branch_id, seq_date)`, `UNIQUE(branch_id, order_no)` — เลขเดียวกันได้ระหว่างสาขา);
  สร้างออเดอร์ใช้ `req.branchId` (admin ทุกสาขา → 400 `requireBranch`, POS แสดงแถบเตือน); ทุก query ใน `order.service`/`payment.service` รับ `branchId` แล้วกรองด้วย `branchClause`
  — ออเดอร์สาขาอื่น = 404 (ดู/รายการ/คิวครัว/lookup/สถานะ/ชำระ/ใบเสร็จ), admin ทุกสาขาเห็นทั้งหมด + ป้ายชื่อสาขา `components/OrderBranch.jsx`; ลบสาขาที่มีออเดอร์ไม่ได้ (409)
- **ตั้งค่าต่อสาขา (Phase 9.4)** — `branches.address/phone` (ว่าง = ของร้าน), `promptpay_id`, `vat_enabled`, `vat_rate` (NULL = ใช้ค่าของร้านใน `settings`) แก้ที่หน้า `/branches`;
  `settings.service.getForBranch(branchId)` = ค่าร้านทับด้วยค่าสาขา + `branchId/branchName` — ใช้ตอนชำระ (VAT ตามสาขาของออเดอร์ ไม่ใช่สาขาที่ทำงาน) และใบเสร็จ (หัวใบเสร็จแสดงชื่อ/ที่อยู่สาขา);
  `GET /settings` = ค่าของสาขาที่ทำงาน, `?branchId=` (admin — `PaymentModal` ส่งสาขาของออเดอร์), `?scope=shop` (admin — หน้า `/settings` และรายงาน PDF);
  ตัวตรวจ PromptPay/เลขผู้เสียภาษี/อัตรา VAT อยู่ที่ `utils/shopFields.js` (ใช้ทั้ง settings และ branches); ใบสั่งครัวแสดงชื่อสาขาข้างเลขออเดอร์
- **ผู้ใช้** (`user.service.js`, admin เท่านั้น) — ห้ามแก้ role/ปิด/ลบ/รีเซ็ตรหัส ของตัวเอง, ต้องเหลือ admin ที่ active ≥ 1 (ล็อก FOR UPDATE),
  username เก็บตัวพิมพ์เล็ก a-z0-9._- ; `authenticate` โหลดผู้ใช้จาก DB ทุก request จึงปิดใช้งาน/เปลี่ยน role มีผลทันที
- **รายงาน/Dashboard** นับเฉพาะ `payment_status='paid'` ตาม `paid_at`
  **ตามสาขา (Phase 9.5)**: ทุกตัวเลขเป็นของ `req.branchId` (พนักงาน = สาขาตัวเอง); admin ทุกสาขา = ยอดรวม + `byBranch` (สาขาที่เปิด + สาขาที่ปิดแต่มียอด) และ `branchName` ในรายการออเดอร์/บิล;
  `GET /reports/sales?branchId=<id>|all` ทับสาขาที่ทำงาน (หน้า PDF รับ `branch` ใน URL จากหน้ารายงาน) และคืน `branch` = `{id,name}` หรือ null; ยกเลิก/ค้างชำระนับตามสาขาของออเดอร์
- **ลบเมนู/ผู้ใช้ที่เคยถูกใช้งาน** ให้ soft delete ด้วย `is_active = 0`
- **SQL ใช้ placeholder `?` เสมอ** ห้ามต่อ string จาก input ของผู้ใช้
- **Role** มี 3 ค่า (`roles.name`): `admin`, `cashier`, `kitchen` — ตรวจสิทธิ์ทั้งที่ API (middleware) และ route ฝั่ง frontend
- ห้ามใช้ mock data ในหน้าที่พัฒนาเสร็จแล้ว — ทุกหน้าต้องดึงจาก API จริง

## ฐานข้อมูล

- ฐานข้อมูลเดียว `food_pos`, `utf8mb4_unicode_ci`, InnoDB, timezone `+07:00` (ตั้งทั้ง pool และ session)
- 18 ตาราง (orders/order_sequences/inventory_transactions มี `branch_id`): roles, branches, users, categories, menus, menu_branch_sold_out, menu_options, order_sequences, orders, order_items, order_item_options, payments, ingredients, ingredient_stocks, inventory_transactions, menu_ingredients, option_ingredients, settings
- `menu_options` ผูกได้ 3 ระดับ: `menu_id` (เมนูเดียว) / `category_id` (ทั้งหมวด) / ทั้งคู่ NULL (ทุกเมนู) — ห้ามกำหนดทั้งสองค่าพร้อมกัน (ตรวจที่ API ด้วย `scope` — ไม่มี CHECK เพราะ MySQL 8 ห้าม CHECK บนคอลัมน์ FK ที่มี CASCADE)
  `option_type`: `size` เลือกได้ 1 อย่าง (มี `is_default`), `topping` เลือกได้หลายอย่าง
- สถานะ: `orders.status` = pending/preparing/completed/delivered/cancelled, `orders.payment_status` = unpaid/paid, เมนูหมด = แถวใน `menu_branch_sold_out` (API ยังคืน `status` = available/sold_out)
- `inventory_transactions.type` = in/out/adjust, `quantity` เป็นค่าบวกเสมอ, บันทึก `balance_after` ทุกครั้ง (ไม่ติดลบ), `order_id` = รายการอัตโนมัติจากออเดอร์
- ถ้าแก้ schema ต้องแก้ทั้ง `schema.sql`, `seed.sql` (ถ้ากระทบ), และ `EXPECTED_TABLES` ใน `routes/health.routes.js`
- ต้องรองรับทั้ง MariaDB 10.4 และ MySQL 8 — หลีกเลี่ยงฟีเจอร์ที่มีแค่ฝั่งเดียว

## Frontend

- **ภาษา TH/EN** (`src/i18n/`): ข้อความไทยในโค้ดเป็น key — ห่อทุกข้อความ UI ด้วย `t('ข้อความ')` / `t('ลบ "{0}"?', [name])` แล้วเพิ่มคำแปลใน `i18n/en.js`
  (ไม่มีคำแปล -> แสดงไทย + เตือนใน console ตอน dev); คำเดียวกันคนละความหมายใช้ `t('ยกเลิก#status')`;
  ข้อความจาก API (ไทย) ผ่าน `tApi()` (ใส่ไว้แล้วใน `api.js` userMessage, `toastSuccess`, `showError`) — ข้อความมีตัวแปรเพิ่มใน `patterns` ของ `en.js`;
  เปลี่ยนภาษา = `setLang()` บันทึก `localStorage['food_pos_lang']` แล้ว reload (ค่าคงที่ระดับไฟล์จึงแปลได้) — ปุ่ม `components/LanguageSwitcher.jsx` ที่ Topbar และหน้า Login;
  ชื่อเมนู/ตัวเลือกมีภาษาอังกฤษ `menus.name_en`, `menu_options.name_en` (ว่าง = ใช้ชื่อไทย; ตั้งต้นจาก `database/names-en.js`) และ snapshot `order_items.menu_name_en`, `order_item_options.option_name_en` —
  แสดงด้วย `localName(obj)` / `localName(item, 'menuName')` เสมอ (ไม่ใช้ `.name` ตรง ๆ), หน้าจัดการแสดงอีกภาษาด้วย `components/OtherName.jsx`;
  หมวด/วัตถุดิบ/หน่วยยังไม่มีชื่ออังกฤษ (แสดงภาษาไทย); หมายเหตุด่วนใน POS ใส่เป็นภาษาไทยเสมอ (ครัวอ่าน); วันที่ใช้ `getLocale()`, เงินใช้รูปแบบไทยเสมอ;
  ตัวแปร local ห้ามชื่อ `t` (บังตัวแปลภาษา); `node scripts/responsive-check.mjs --lang en` ตรวจหน้าเป็นภาษาอังกฤษ
- `src/services/api.js` — axios instance กลาง แนบ token จาก `localStorage['food_pos_token']`, ใส่ `error.userMessage` (ข้อความไทย) ให้ใช้แสดงผล
- เรียก API ผ่านไฟล์ `src/services/<module>.service.js` เท่านั้น ไม่เรียก axios ตรงจาก component
- ทุกหน้าที่โหลดข้อมูลต้องมี loading state + error state, การลบต้องยืนยันก่อน (SweetAlert2)
- ห่อการเข้าถึง `localStorage` ด้วย try/catch
- **Tailwind v4**: ไม่มี `tailwind.config.js` — ธีมกำหนดใน `@theme` ของ `src/index.css`
  คลาสส่วนกลาง (`card`, `btn`, `btn-primary`, `btn-outline`, `badge`) ประกาศด้วย `@utility` (ไม่ใช่ `@layer components` เพราะ `@apply` ใช้กับคลาสในนั้นไม่ได้)
- ธีม: สีหลักเขียวเข้ม `primary-800` (#166534), พื้นหลัง `bg-surface`, สถานะ `success`/`warning`/`danger`, ฟอนต์ Noto Sans Thai
- Layout เป้าหมาย: Sidebar ซ้าย + Topbar + เนื้อหากลาง, Card/Table/Modal, รองรับ Desktop/Tablet/Mobile
- Auth: `contexts/AuthContext.jsx` (`useAuth()` → user, status, login, logout, hasRole), `components/ProtectedRoute.jsx` (`roles` prop), `layouts/MainLayout.jsx` (เพิ่มเมนู Sidebar ที่ `NAV_ITEMS`)
  API ตอบ 401 → `api.js` ล้าง token และยิง event `food-pos:unauthorized` ให้ AuthContext กลับหน้า Login
- หน้าที่มี: `/login`, `/` (Dashboard สำหรับ admin/cashier, kitchen ถูก redirect ไป `/kitchen`), `/pos`, `/orders` (admin/cashier), `/kitchen` (ทุก role),
  `/inventory` (admin/kitchen), `/reports` (admin, lazy), `/settings` (admin), `/orders/:id/receipt` (admin/cashier — นอก MainLayout สำหรับพิมพ์, `?print=1`; ใบเสร็จกระดาษ 57 มม. ขอบ 1 มม. (เครื่องพิมพ์ความร้อนย่อหน้าลงพื้นที่พิมพ์ ~48 มม. เอง จึงไม่เว้นขอบซ้ำ) ความสูงวัดจากเนื้อหา + ฉลากกล่อง 1 ดวง/กล่อง พิมพ์แยกรอบด้วยคิว `afterprint`),
  `/orders/:id/kitchen-ticket` (ทุก role — ใบสั่งครัว 80x80 มม. หรือกว้าง 57 มม. ยาวตามเนื้อหา เลือกต่อเครื่อง (`TICKET_SIZES`/`loadTicketSize` ใน `utils/kitchenTicket.js`, `components/TicketSizeSelect.jsx` ที่หน้าครัว/ใบสั่งครัว + select ใน `CartPanel` ของ POS) ไม่มีราคา; `utils/kitchenTicket.js` พิมพ์ผ่าน iframe ซ่อน, POS พิมพ์อัตโนมัติเมื่อส่งออเดอร์ ปิดได้ต่อเครื่อง),
  `/orders/:id/labels` (ทุก role — สติ๊กเกอร์กล่อง + บาร์โค้ด ขนาด 60x40 มม. (1 ดวง/หน้า) หรือกระดาษใบเสร็จ 57 มม. (ทุกดวงต่อเป็นแถบเดียว วัดความสูงรวม, ตัวใหญ่) เลือกต่อเครื่อง (`LABEL_SIZES`/`loadLabelSize` ใน `utils/boxLabels.js`, ปุ่ม `components/LabelSizePicker.jsx` ที่หน้าครัว/สติ๊กเกอร์/ใบเสร็จ) `components/BoxLabel.jsx`/`Barcode.jsx` (jsbarcode); หน้าครัวพิมพ์อัตโนมัติเมื่อ `order:created` ถ้าเปิดสวิตช์ต่อเครื่อง — ค่าเริ่มต้นปิด),
  `/handover` (admin/cashier — สแกนบาร์โค้ดด้วยเครื่องสแกนแบบคีย์บอร์ด/พิมพ์เลขคิว/กล้อง `BarcodeDetector` (ต้อง HTTPS), แปลงอักษรแป้นไทยเป็นตัวเลขใน `normalizeScan`, ไม่มีเครื่องสแกนแตะกล่องเพื่อติ๊กเอง/ปุ่มติ๊กครบทุกกล่อง, ส่งมอบแล้วพิมพ์ "ใบส่งมอบสินค้า" `?only=receipt&doc=handover` (เนื้อหาเหมือนใบเสร็จ เปลี่ยนแค่หัวเอกสาร)),
  งานพิมพ์ iframe ทั้งหมดเข้าคิวทีละงานใน `utils/printFrame.js`,
  `/menus` (ทุก role; แก้ไขได้เฉพาะ admin; การ์ดแสดงต้นทุน/กำไรต่อจานเฉพาะ admin — `GET /menus` แนบ `costing` = สูตร × ต้นทุนวัตถุดิบ + `menus.extra_cost` ที่พิมพ์เองบนการ์ด (`PATCH /menus/:id/extra-cost`); สูตรวัตถุดิบ `components/RecipeModal.jsx` — admin แก้ (พิมพ์ชื่อเองได้ ชื่อใหม่ส่ง `{ name, unit }` ให้ `recipe.service` สร้างวัตถุดิบใน transaction เดียว), kitchen ดู), `/categories`, `/menu-options`,
  `/users` (admin), `/branches` (admin — จัดการสาขา), `/reports/print?from&to` (admin — นอก MainLayout, A4 สำหรับ "บันทึกเป็น PDF", lazy), `/system-status` (admin), `/change-password`, `/forbidden`
- ตะกร้า POS จำไว้ใน `sessionStorage` (`utils/posCart.js`, ผูก userId) — เปลี่ยนหน้า/refresh ยังอยู่, ปิดแท็บหาย, `logout`/401 ใน AuthContext เรียก `clearPosCart()`; โหลด catalog แล้วอัปเดตชื่อ/ราคาในตะกร้าด้วย `buildLine`
- ชำระเงิน: `components/PaymentModal.jsx` (ใช้ทั้งใน PosPage และ OrdersPage), QR จาก `utils/promptpay.js` + package `qrcode`, CSV จาก `utils/csv.js`
- Real-time: `contexts/SocketContext.jsx` — `SocketProvider` ครอบใน `MainLayout` (ตัดการเชื่อมต่อเมื่อ logout),
  `useSocketEvent(event, handler)`, `useSocketReconnect(handler)` (โหลดข้อมูลใหม่หลังหลุด), `useSocketStatus()`
  หน้าที่ฟัง event ใช้ `load({ silent: true })` เพื่อรีเฟรชโดยไม่แสดง loading
- คอมโพเนนต์กลาง: `Modal`, `PageHeader`, `States` (LoadingState/ErrorState/EmptyState), `OrderItems` (รายการอาหาร+ตัวเลือก+หมายเหตุ), `pos/MenuItemModal`, `pos/CartPanel`,
  `utils/alert.js` (confirmDelete/toastSuccess/showError), `utils/labels.js` (ป้ายสถานะ), `utils/money.js` (สตางค์ — ยอดฝั่ง frontend เป็นแค่ประมาณการ)
- คลาส Tailwind เพิ่มเติม: `input`, `label`, `btn-danger`, `btn-icon`
- DashboardPage โหลดแบบ `lazy()` เพราะ Recharts ใหญ่

## ข้อควรระวังเรื่องสภาพแวดล้อม (Windows)

- ใช้ `bcryptjs` ไม่ใช่ `bcrypt` (ไม่ต้อง compile native module)
- **อย่าเขียนหลายไฟล์ใน heredoc ยาวคำสั่งเดียว** — เคยทำให้ไฟล์ที่มีภาษาไทยถูกตัดกลางทางโดยไม่มี error ให้ใช้ Write tool ทีละไฟล์
- ไฟล์ `.env` ทั้งสองฝั่งมีอยู่แล้ว (ไม่ commit) — แก้ค่าตัวอย่างที่ `.env.example`
