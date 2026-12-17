const { pool, withTransaction } = require('../config/database');
const ApiError = require('../utils/ApiError');

/**
 * สาขา (Phase 9) — เมนู/ราคาใช้ร่วมกันทุกสาขา, พนักงาน (cashier/kitchen) ประจำ 1 สาขา, admin เห็นทุกสาขา
 * - ต้องเหลือสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา (ล็อกแถวสาขาด้วย FOR UPDATE)
 * - ปิดใช้งาน/ลบสาขาที่ยังมีพนักงานประจำอยู่ไม่ได้ — ย้ายพนักงานไปสาขาอื่นก่อน
 */

const toBranch = (r) => ({
  id: r.id,
  name: r.name,
  address: r.address,
  phone: r.phone,
  // ค่าเฉพาะสาขา (Phase 9.4) — null = ใช้ค่าของร้าน
  promptpayId: r.promptpay_id ?? null,
  vatEnabled: r.vat_enabled == null ? null : !!r.vat_enabled,
  vatRate: r.vat_rate ?? null,
  isActive: !!r.is_active,
  userCount: Number(r.user_count || 0),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const SELECT = `
  SELECT b.*,
         (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id AND u.is_active = 1) AS user_count
    FROM branches b`;

async function list({ includeInactive = false } = {}) {
  const [rows] = await pool.query(`${SELECT} WHERE (? = 1 OR b.is_active = 1) ORDER BY b.id`, [includeInactive ? 1 : 0]);
  return rows.map(toBranch);
}

async function getById(id, conn = pool) {
  const [rows] = await conn.query(`${SELECT} WHERE b.id = ?`, [id]);
  if (!rows[0]) throw ApiError.notFound('ไม่พบสาขา');
  return toBranch(rows[0]);
}

/** id ของสาขาที่เปิดใช้งาน หรือ null ถ้าไม่พบ/ปิดอยู่ */
async function findActiveId(id, conn = pool) {
  const [[row]] = await conn.query('SELECT id FROM branches WHERE id = ? AND is_active = 1', [id]);
  return row ? row.id : null;
}

/**
 * สาขาที่ทำงานอยู่ของผู้ใช้ (Phase 9) — ใช้ร่วมกันทั้ง HTTP (middlewares/auth) และ Socket.IO
 * - cashier/kitchen: สาขาที่ประจำเสมอ (ส่งสาขามาเองไม่มีผล)
 * - admin: สาขาที่เลือก (ต้องเปิดใช้งาน); ไม่ได้เลือก/ไม่พบ -> ถ้ามีสาขาที่เปิดใช้งานสาขาเดียวใช้สาขานั้น ไม่อย่างนั้น null (ทุกสาขา)
 *   (มีสาขาเดียว Topbar ไม่แสดงตัวเลือก — ถ้าไม่เลือกให้อัตโนมัติ admin จะขายไม่ได้)
 */
async function resolveWorkingBranch(user, requested) {
  if (user.role !== 'admin') return user.branchId;
  const id = Number(requested);
  if (Number.isInteger(id) && id > 0) {
    const found = await findActiveId(id);
    if (found) return found;
  }
  const [active] = await pool.query('SELECT id FROM branches WHERE is_active = 1 LIMIT 2');
  return active.length === 1 ? active[0].id : null;
}

async function assertNameAvailable(conn, name, exceptId = 0) {
  const [[dup]] = await conn.query('SELECT id FROM branches WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw ApiError.conflict('มีสาขาชื่อนี้อยู่แล้ว');
}

/** หลังปิด/ลบสาขานี้แล้วต้องยังเหลือสาขาที่เปิดใช้งาน (เรียกใน transaction) */
async function assertKeepsAnActiveBranch(conn, id) {
  const [active] = await conn.query('SELECT id FROM branches WHERE is_active = 1 FOR UPDATE');
  if (active.every((b) => b.id === id)) throw ApiError.conflict('ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา');
}

async function assertNoStaff(conn, id, { activeOnly }) {
  const [[{ n }]] = await conn.query(
    `SELECT COUNT(*) AS n FROM users WHERE branch_id = ? ${activeOnly ? 'AND is_active = 1' : ''}`,
    [id]
  );
  if (Number(n) > 0) {
    throw ApiError.conflict(`ยังมีพนักงานประจำสาขานี้ ${n} คน — ย้ายพนักงานไปสาขาอื่นก่อน`);
  }
}

/** vatEnabled: true/false/null (null = ใช้ค่าของร้าน) */
const vatFlag = (v) => (v == null ? null : v ? 1 : 0);

/** data: { name, address, phone, promptpayId, vatEnabled, vatRate } */
async function create(data) {
  return withTransaction(async (conn) => {
    await assertNameAvailable(conn, data.name);
    const [r] = await conn.query(
      'INSERT INTO branches (name, address, phone, promptpay_id, vat_enabled, vat_rate) VALUES (?, ?, ?, ?, ?, ?)',
      [data.name, data.address, data.phone, data.promptpayId ?? null, vatFlag(data.vatEnabled), data.vatRate ?? null]
    );
    return getById(r.insertId, conn);
  });
}

/** data: { name, address, phone, promptpayId, vatEnabled, vatRate, isActive } */
async function update(id, data) {
  return withTransaction(async (conn) => {
    const current = await getById(id, conn);
    await assertNameAvailable(conn, data.name, id);
    if (current.isActive && !data.isActive) {
      await assertKeepsAnActiveBranch(conn, id);
      await assertNoStaff(conn, id, { activeOnly: true });
    }
    await conn.query(
      `UPDATE branches SET name = ?, address = ?, phone = ?, promptpay_id = ?, vat_enabled = ?, vat_rate = ?, is_active = ?
        WHERE id = ?`,
      [
        data.name,
        data.address,
        data.phone,
        data.promptpayId ?? null,
        vatFlag(data.vatEnabled),
        data.vatRate ?? null,
        data.isActive ? 1 : 0,
        id,
      ]
    );
    return getById(id, conn);
  });
}

/** ลบได้เฉพาะสาขาที่ไม่มีพนักงาน (รวมที่ปิดใช้งาน) — ถ้าต้องการเก็บประวัติให้ปิดใช้งานแทน */
async function remove(id) {
  return withTransaction(async (conn) => {
    const current = await getById(id, conn);
    if (current.isActive) await assertKeepsAnActiveBranch(conn, id);
    await assertNoStaff(conn, id, { activeOnly: false });
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM orders WHERE branch_id = ?', [id]);
    if (Number(n) > 0) throw ApiError.conflict('สาขานี้มีประวัติออเดอร์แล้ว ลบไม่ได้ — ให้ปิดใช้งานแทน');
    const [[{ tx }]] = await conn.query('SELECT COUNT(*) AS tx FROM inventory_transactions WHERE branch_id = ?', [id]);
    if (Number(tx) > 0) throw ApiError.conflict('สาขานี้มีประวัติสต็อกวัตถุดิบแล้ว ลบไม่ได้ — ให้ปิดใช้งานแทน');
    await conn.query('DELETE FROM branches WHERE id = ?', [id]);
  });
}

module.exports = { list, getById, findActiveId, resolveWorkingBranch, create, update, remove };
