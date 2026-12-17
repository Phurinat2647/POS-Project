const { pool, withTransaction } = require('../config/database');
const ApiError = require('../utils/ApiError');

/**
 * คลังวัตถุดิบ
 * - ปริมาณคำนวณเป็นหน่วย 1/1000 (integer) เพื่อเลี่ยงปัญหาทศนิยม (คอลัมน์ DECIMAL(12,3))
 * - ยอดคงเหลือแยกสาขา (ingredient_stocks) — การเปลี่ยนยอดทุกครั้งบันทึก inventory_transactions (มี branch_id) ใน transaction เดียวกัน
 *   quantity เป็นค่าบวกเสมอ, balance_after = ยอดหลังทำรายการ
 * - ตัดสต็อกอัตโนมัติตามสูตร (menu_ingredients) เมื่อสร้างออเดอร์ และคืนเมื่อยกเลิก — รายการมี order_id
 *   ยอดห้ามติดลบ: วัตถุดิบไม่พอ -> ปฏิเสธออเดอร์ทั้งใบ (409) และเมนูที่ทำไม่ได้ถูกตั้งเป็น "หมด" (menuAvailability.service)
 */

const toMilli = (v) => Math.round(Number(v || 0) * 1000);
const fromMilli = (m) => Math.round(m) / 1000;

const TYPE_LABEL = { in: 'รับเข้า', out: 'เบิกออก', adjust: 'ปรับยอด' };

/**
 * ยอดคงเหลือแยกสาขา (Phase 9.3) — ingredient_stocks (ไม่มีแถว = 0)
 * branchId = สาขาที่ทำงาน (req.branchId); null = admin โหมดทุกสาขา: quantity = ยอดรวมทุกสาขาที่เปิดใช้งาน
 * และ stocks = ยอดของแต่ละสาขา (isLow = มีสาขาใดถึงจุดเตือน) — รับเข้า/เบิก/ปรับยอดต้องเลือกสาขาก่อน
 */
function requireBranch(branchId, action = 'ทำรายการสต็อก') {
  if (branchId == null) throw ApiError.badRequest(`กรุณาเลือกสาขาที่ Topbar ก่อน${action} (ยอดวัตถุดิบแยกตามสาขา)`);
  return branchId;
}

const toIngredient = (r) => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  quantity: r.quantity,
  minQuantity: r.min_quantity,
  costPerUnit: r.cost_per_unit,
  isLow: r.quantity <= r.min_quantity,
  isActive: !!r.is_active,
  lastMovementAt: r.last_movement_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toTransaction = (r) => ({
  id: r.id,
  branchId: r.branch_id,
  branchName: r.branch_name ?? null,
  ingredientId: r.ingredient_id,
  ingredientName: r.ingredient_name,
  unit: r.unit,
  type: r.type,
  quantity: r.quantity,
  balanceAfter: r.balance_after,
  unitCost: r.unit_cost,
  note: r.note,
  orderId: r.order_id ?? null,
  orderNo: r.order_no ?? null,
  createdByName: r.created_by_name ?? null,
  createdAt: r.created_at,
});

/** SELECT วัตถุดิบ + ยอดของสาขา (หรือยอดรวมทุกสาขา) — คืน { sql, params } */
function baseSelect(branchId) {
  if (branchId != null) {
    return {
      sql: `SELECT i.*, COALESCE(s.quantity, 0) AS quantity,
                    (SELECT MAX(t.created_at) FROM inventory_transactions t
                      WHERE t.ingredient_id = i.id AND t.branch_id = ?) AS last_movement_at
               FROM ingredients i
               LEFT JOIN ingredient_stocks s ON s.ingredient_id = i.id AND s.branch_id = ?`,
      params: [branchId, branchId],
    };
  }
  return {
    sql: `SELECT i.*,
                  (SELECT COALESCE(SUM(s.quantity), 0) FROM ingredient_stocks s
                     JOIN branches b ON b.id = s.branch_id AND b.is_active = 1
                    WHERE s.ingredient_id = i.id) AS quantity,
                  (SELECT MAX(t.created_at) FROM inventory_transactions t WHERE t.ingredient_id = i.id) AS last_movement_at
             FROM ingredients i`,
    params: [],
  };
}

/** โหมดทุกสาขา: แนบ stocks = [{ branchId, branchName, quantity, isLow }] ของทุกสาขาที่เปิดใช้งาน และ isLow = มีสาขาใดต่ำ */
async function attachBranchStocks(items, conn = pool) {
  if (!items.length) return items;
  const [branches] = await conn.query('SELECT id, name FROM branches WHERE is_active = 1 ORDER BY id');
  const [rows] = await conn.query('SELECT branch_id, ingredient_id, quantity FROM ingredient_stocks WHERE ingredient_id IN (?)', [
    items.map((i) => i.id),
  ]);
  const qty = new Map(rows.map((r) => [`${r.branch_id}:${r.ingredient_id}`, r.quantity]));
  for (const item of items) {
    item.stocks = branches.map((b) => {
      const quantity = qty.get(`${b.id}:${item.id}`) ?? 0;
      return { branchId: b.id, branchName: b.name, quantity, isLow: quantity <= item.minQuantity };
    });
    item.isLow = item.stocks.some((st) => st.isLow);
  }
  return items;
}

/** filters: branchId, search, lowOnly, includeInactive */
async function list({ branchId = null, search, lowOnly = false, includeInactive = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('i.is_active = 1');
  if (search) {
    where.push('i.name LIKE ?');
    params.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`);
  }
  const base = baseSelect(branchId);
  const [rows] = await pool.query(`${base.sql} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`, [
    ...base.params,
    ...params,
  ]);
  let items = rows.map(toIngredient);
  if (branchId == null) await attachBranchStocks(items);
  if (lowOnly) items = items.filter((i) => i.isLow);
  // เปิดใช้งานก่อน, ใกล้หมดก่อน, แล้วเรียงชื่อ
  return items.sort(
    (a, b) => Number(b.isActive) - Number(a.isActive) || Number(b.isLow) - Number(a.isLow) || a.name.localeCompare(b.name, 'th')
  );
}

async function getById(id, conn = pool, branchId = null) {
  const base = baseSelect(branchId);
  const [rows] = await conn.query(`${base.sql} WHERE i.id = ?`, [...base.params, id]);
  if (!rows[0]) throw ApiError.notFound('ไม่พบวัตถุดิบ');
  const item = toIngredient(rows[0]);
  if (branchId == null) await attachBranchStocks([item], conn);
  return item;
}

async function assertNameAvailable(conn, name, exceptId = 0) {
  const [rows] = await conn.query('SELECT id, is_active FROM ingredients WHERE name = ? AND id <> ?', [name, exceptId]);
  if (rows[0]) {
    throw ApiError.conflict(rows[0].is_active ? 'มีวัตถุดิบชื่อนี้อยู่แล้ว' : 'ชื่อนี้ซ้ำกับวัตถุดิบที่ถูกปิดใช้งาน กรุณาใช้ชื่ออื่น');
  }
}

/** สร้างแถวยอดของสาขา (ยอด 0) ถ้ายังไม่มี — ต้องเรียกใน transaction ก่อน SELECT ... FOR UPDATE */
async function ensureStockRows(conn, branchId, ingredientIds) {
  if (!ingredientIds.length) return;
  await conn.query(
    'INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) VALUES ? ON DUPLICATE KEY UPDATE quantity = quantity',
    [ingredientIds.map((id) => [branchId, id, 0])]
  );
}

/**
 * เพิ่มวัตถุดิบ (ใช้ร่วมกันทุกสาขา) — ยอดเริ่มต้น > 0 เข้าคลังของสาขาที่ทำงานอยู่ บันทึกเป็นรายการรับเข้า "ยอดยกมา"
 * admin โหมดทุกสาขาเพิ่มได้เฉพาะยอดเริ่มต้น 0
 */
async function create({ name, unit, quantity, minQuantity, costPerUnit }, userId, branchId = null) {
  if (quantity > 0) requireBranch(branchId, 'ใส่ยอดเริ่มต้น');
  return withTransaction(async (conn) => {
    await assertNameAvailable(conn, name);
    const [r] = await conn.query('INSERT INTO ingredients (name, unit, min_quantity, cost_per_unit) VALUES (?, ?, ?, ?)', [
      name,
      unit,
      minQuantity,
      costPerUnit,
    ]);
    if (quantity > 0) {
      await conn.query('INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) VALUES (?, ?, ?)', [
        branchId,
        r.insertId,
        quantity,
      ]);
      await conn.query(
        `INSERT INTO inventory_transactions (branch_id, ingredient_id, type, quantity, balance_after, unit_cost, note, created_by)
         VALUES (?, ?, 'in', ?, ?, ?, 'ยอดยกมา', ?)`,
        [branchId, r.insertId, quantity, quantity, costPerUnit, userId]
      );
    }
    return getById(r.insertId, conn, branchId);
  });
}

/** แก้ไขข้อมูลวัตถุดิบ (ใช้ร่วมกันทุกสาขา ไม่รวมยอดคงเหลือ — เปลี่ยนยอดผ่าน addTransaction เท่านั้น) */
async function update(id, { name, unit, minQuantity, costPerUnit, isActive }, branchId = null) {
  return withTransaction(async (conn) => {
    await getById(id, conn);
    await assertNameAvailable(conn, name, id);
    await conn.query(
      'UPDATE ingredients SET name = ?, unit = ?, min_quantity = ?, cost_per_unit = ?, is_active = ? WHERE id = ?',
      [name, unit, minQuantity, costPerUnit, isActive ? 1 : 0, id]
    );
    return getById(id, conn, branchId);
  });
}

/** ลบ: มีประวัติการเคลื่อนไหว (สาขาใดก็ได้) -> ปิดใช้งาน (soft delete), ไม่มี -> ลบจริง */
async function remove(id) {
  return withTransaction(async (conn) => {
    const current = await getById(id, conn);
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM inventory_transactions WHERE ingredient_id = ?', [id]);
    if (n > 0) {
      if (!current.isActive) throw ApiError.badRequest('วัตถุดิบนี้ถูกปิดใช้งานแล้ว');
      await conn.query('UPDATE ingredients SET is_active = 0 WHERE id = ?', [id]);
      return { softDeleted: true };
    }
    await conn.query('DELETE FROM ingredients WHERE id = ?', [id]);
    return { softDeleted: false };
  });
}

/**
 * ทำรายการสต็อกในคลังของสาขาที่ทำงานอยู่ (ต้องเลือกสาขา)
 *   in     : quantity = จำนวนที่รับเข้า (> 0), unitCost (ถ้ามี) อัปเดตต้นทุนล่าสุด (ใช้ร่วมกันทุกสาขา)
 *   out    : quantity = จำนวนที่เบิก (> 0) ต้องไม่เกินคงเหลือของสาขา
 *   adjust : newBalance = ยอดที่นับได้จริง (>= 0) — บันทึก quantity = |ส่วนต่าง|
 */
async function addTransaction(ingredientId, { type, quantity, newBalance, unitCost, note }, userId, branchId = null) {
  requireBranch(branchId);
  return withTransaction(async (conn) => {
    const [[ing]] = await conn.query('SELECT id, is_active FROM ingredients WHERE id = ?', [ingredientId]);
    if (!ing) throw ApiError.notFound('ไม่พบวัตถุดิบ');
    if (!ing.is_active) throw ApiError.badRequest('วัตถุดิบนี้ถูกปิดใช้งานแล้ว');
    await ensureStockRows(conn, branchId, [ingredientId]);
    const [[row]] = await conn.query(
      `SELECT i.name, i.unit, s.quantity FROM ingredient_stocks s JOIN ingredients i ON i.id = s.ingredient_id
        WHERE s.branch_id = ? AND s.ingredient_id = ? FOR UPDATE`,
      [branchId, ingredientId]
    );

    const current = toMilli(row.quantity);
    let change;
    let balance;
    if (type === 'in') {
      change = toMilli(quantity);
      balance = current + change;
    } else if (type === 'out') {
      change = toMilli(quantity);
      if (change > current) {
        throw ApiError.badRequest(`${row.name} คงเหลือไม่พอ (เหลือ ${fromMilli(current)} ${row.unit})`);
      }
      balance = current - change;
    } else {
      balance = toMilli(newBalance);
      change = Math.abs(balance - current);
      if (change === 0) throw ApiError.badRequest('ยอดที่นับได้เท่ากับยอดคงเหลือเดิม ไม่ต้องปรับยอด');
    }
    if (fromMilli(balance) > 999999999.999) throw ApiError.badRequest('ยอดคงเหลือสูงเกินไป');

    await conn.query('UPDATE ingredient_stocks SET quantity = ? WHERE branch_id = ? AND ingredient_id = ?', [
      fromMilli(balance),
      branchId,
      ingredientId,
    ]);
    if (type === 'in' && unitCost != null) {
      await conn.query('UPDATE ingredients SET cost_per_unit = ? WHERE id = ?', [unitCost, ingredientId]);
    }
    const [r] = await conn.query(
      `INSERT INTO inventory_transactions (branch_id, ingredient_id, type, quantity, balance_after, unit_cost, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, ingredientId, type, fromMilli(change), fromMilli(balance), type === 'in' ? unitCost : null, note, userId]
    );

    const [[tx]] = await conn.query(`${TX_SELECT} WHERE t.id = ?`, [r.insertId]);
    return { ingredient: await getById(ingredientId, conn, branchId), transaction: toTransaction(tx) };
  });
}

const TX_SELECT = `
  SELECT t.*, i.name AS ingredient_name, i.unit, b.name AS branch_name, u.full_name AS created_by_name, o.order_no
    FROM inventory_transactions t
    JOIN ingredients i ON i.id = t.ingredient_id
    JOIN branches b ON b.id = t.branch_id
    LEFT JOIN users u ON u.id = t.created_by
    LEFT JOIN orders o ON o.id = t.order_id`;

/** ประวัติการเคลื่อนไหว (ใหม่สุดก่อน) — filters: branchId (null = ทุกสาขา), ingredientId, type, page, pageSize */
async function listTransactions({ branchId = null, ingredientId, type, page = 1, pageSize = 30 } = {}) {
  const where = [];
  const params = [];
  if (branchId != null) {
    where.push('t.branch_id = ?');
    params.push(branchId);
  }
  if (ingredientId) {
    where.push('t.ingredient_id = ?');
    params.push(ingredientId);
  }
  if (type) {
    where.push('t.type = ?');
    params.push(type);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM inventory_transactions t ${whereSql}`, params);
  const [rows] = await pool.query(`${TX_SELECT} ${whereSql} ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`, [
    ...params,
    pageSize,
    (page - 1) * pageSize,
  ]);
  return {
    transactions: rows.map(toTransaction),
    pagination: { page, pageSize, total: Number(total), totalPages: Math.ceil(total / pageSize) || 1 },
  };
}

// ---------------------------------------------------------------------
// ตัด / คืนสต็อกจากออเดอร์ (เรียกภายใน transaction ของ order.service — ต้องส่ง conn มาเสมอ)
// ---------------------------------------------------------------------

/**
 * ล็อกแถววัตถุดิบเรียงตาม id (กัน deadlock เมื่อหลายออเดอร์ตัดวัตถุดิบชุดเดียวกันพร้อมกัน)
 * แล้วบันทึกการเปลี่ยนยอดของแต่ละวัตถุดิบ
 * changes: Map<ingredientId, milli> (+ รับคืน / - ตัดออก) — ในคลังของ branchId
 */
async function applyOrderMovements(conn, changes, { branchId, orderId, note, userId, usedBy }) {
  const ids = [...changes.keys()].sort((a, b) => a - b);
  if (!ids.length) return [];
  await ensureStockRows(conn, branchId, ids);
  const [rows] = await conn.query(
    `SELECT i.id, i.name, i.unit, s.quantity, i.min_quantity
       FROM ingredient_stocks s JOIN ingredients i ON i.id = s.ingredient_id
      WHERE s.branch_id = ? AND s.ingredient_id IN (?) ORDER BY s.ingredient_id FOR UPDATE`,
    [branchId, ids]
  );
  // ตรวจทุกรายการก่อนแก้ยอด — ห้ามติดลบ
  const shortages = rows
    .filter((row) => toMilli(row.quantity) + (changes.get(row.id) || 0) < 0)
    .map((row) => ({
      ingredientId: row.id,
      name: row.name,
      unit: row.unit,
      required: fromMilli(-changes.get(row.id)),
      available: row.quantity,
      menus: usedBy ? [...(usedBy.get(row.id) || [])] : [],
    }));
  if (shortages.length) {
    const list = shortages
      .map((s) => `${s.name} (ต้องใช้ ${s.required} เหลือ ${s.available} ${s.unit}${s.menus.length ? ` — ${s.menus.join(', ')}` : ''})`)
      .join(', ');
    const err = new ApiError(409, `วัตถุดิบไม่พอ: ${list}`, shortages);
    err.stockShortage = true;
    throw err;
  }
  const result = [];
  for (const row of rows) {
    const change = changes.get(row.id);
    if (!change) continue;
    const balance = toMilli(row.quantity) + change;
    await conn.query('UPDATE ingredient_stocks SET quantity = ? WHERE branch_id = ? AND ingredient_id = ?', [
      fromMilli(balance),
      branchId,
      row.id,
    ]);
    await conn.query(
      `INSERT INTO inventory_transactions (branch_id, ingredient_id, type, quantity, balance_after, note, order_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, row.id, change > 0 ? 'in' : 'out', fromMilli(Math.abs(change)), fromMilli(balance), note, orderId, userId]
    );
    result.push({
      id: row.id,
      name: row.name,
      unit: row.unit,
      quantity: fromMilli(balance),
      minQuantity: row.min_quantity,
    });
  }
  return result;
}

/**
 * ปริมาณวัตถุดิบที่ 1 รายการในออเดอร์ใช้ (หน่วย 1/1000) — ใช้ร่วมกันระหว่างตัดสต็อกจริงและแสดงผล
 *   สูตรเมนู × (100 + Σ recipe_extra_percent ของตัวเลือก) / 100  (เช่น "พิเศษ" +50%)
 *   + วัตถุดิบของตัวเลือก (option_ingredients) เช่น ไข่ดาว = ไข่ไก่ 1 ฟอง
 *   ทั้งหมด × จำนวนจาน
 * line: { menuId, quantity, optionIds }, menuRecipe: [{ menu_id, ingredient_id, quantity }],
 * optionRows: [{ id, name, recipe_extra_percent }], optionRecipe: [{ option_id, ingredient_id, quantity }]
 * คืน [{ ingredientId, milli, source: 'menu' | ชื่อตัวเลือก }]
 */
function lineUsage(line, menuRecipe, optionRows, optionRecipe) {
  const opts = optionRows.filter((o) => line.optionIds.includes(o.id));
  const extraPct = opts.reduce((sum, o) => sum + Number(o.recipe_extra_percent || 0), 0);
  const usage = [];
  for (const r of menuRecipe.filter((x) => x.menu_id === line.menuId)) {
    usage.push({
      ingredientId: r.ingredient_id,
      milli: Math.round((toMilli(r.quantity) * (100 + extraPct)) / 100) * line.quantity,
      source: 'menu',
    });
  }
  for (const o of opts) {
    for (const r of optionRecipe.filter((x) => x.option_id === o.id)) {
      usage.push({ ingredientId: r.ingredient_id, milli: toMilli(r.quantity) * line.quantity, source: o.name });
    }
  }
  return usage;
}

/** โหลดสูตรเมนู + สูตรตัวเลือก (เฉพาะวัตถุดิบที่เปิดใช้งาน) สำหรับ lines */
async function loadUsageData(conn, lines) {
  const menuIds = [...new Set(lines.map((l) => l.menuId))];
  const optionIds = [...new Set(lines.flatMap((l) => l.optionIds || []))];
  const [menuRecipe] = await conn.query(
    `SELECT mi.menu_id, mi.ingredient_id, mi.quantity
       FROM menu_ingredients mi JOIN ingredients i ON i.id = mi.ingredient_id
      WHERE mi.menu_id IN (?) AND i.is_active = 1`,
    [menuIds.length ? menuIds : [0]]
  );
  const [optionRows] = optionIds.length
    ? await conn.query('SELECT id, name, recipe_extra_percent FROM menu_options WHERE id IN (?)', [optionIds])
    : [[]];
  const [optionRecipe] = optionIds.length
    ? await conn.query(
        `SELECT oi.option_id, oi.ingredient_id, oi.quantity
           FROM option_ingredients oi JOIN ingredients i ON i.id = oi.ingredient_id
          WHERE oi.option_id IN (?) AND i.is_active = 1`,
        [optionIds]
      )
    : [[]];
  return { menuRecipe, optionRows, optionRecipe };
}

/**
 * ตัดสต็อกจากคลังของสาขาที่ขาย ตามสูตรของเมนูและตัวเลือกในออเดอร์ — lines: [{ menuId, menuName, quantity, optionIds }]
 * ข้ามวัตถุดิบที่ถูกปิดใช้งาน; วัตถุดิบไม่พอ -> โยน 409 (err.stockShortage, details = รายการที่ขาด)
 * คืนรายการวัตถุดิบที่ถึงจุดเตือน (คงเหลือ <= ขั้นต่ำ) สำหรับแจ้งพนักงาน
 */
async function deductForOrder(conn, { branchId, orderId, orderNo, lines, userId }) {
  if (!lines.length) return [];
  const { menuRecipe, optionRows, optionRecipe } = await loadUsageData(conn, lines);
  const changes = new Map();
  const usedBy = new Map(); // ingredientId -> Set<ชื่อเมนู (ตัวเลือก)> สำหรับข้อความแจ้งวัตถุดิบไม่พอ
  for (const line of lines) {
    for (const u of lineUsage(line, menuRecipe, optionRows, optionRecipe)) {
      changes.set(u.ingredientId, (changes.get(u.ingredientId) || 0) - u.milli);
      if (!usedBy.has(u.ingredientId)) usedBy.set(u.ingredientId, new Set());
      usedBy.get(u.ingredientId).add(u.source === 'menu' ? line.menuName : `${line.menuName} (${u.source})`);
    }
  }
  const moved = await applyOrderMovements(conn, changes, { branchId, orderId, note: `ขายออเดอร์ ${orderNo}`, userId, usedBy });
  return moved.filter((i) => i.quantity <= i.minQuantity);
}

/** คืนสต็อกทั้งหมดที่ตัดไปจากออเดอร์ (ใช้เมื่อยกเลิกออเดอร์) — อ้างอิงจากรายการเดิมจึงคืนได้ตรงแม้สูตรถูกแก้ภายหลัง */
async function restockForOrder(conn, { branchId, orderId, orderNo, userId }) {
  const [rows] = await conn.query(
    `SELECT ingredient_id,
            SUM(CASE WHEN type = 'out' THEN quantity ELSE -quantity END) AS net_out
       FROM inventory_transactions
      WHERE order_id = ? AND type IN ('in', 'out')
      GROUP BY ingredient_id`,
    [orderId]
  );
  const changes = new Map(rows.filter((r) => toMilli(r.net_out) > 0).map((r) => [r.ingredient_id, toMilli(r.net_out)]));
  return applyOrderMovements(conn, changes, { branchId, orderId, note: `คืนสต็อก ยกเลิกออเดอร์ ${orderNo}`, userId });
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
  addTransaction,
  listTransactions,
  deductForOrder,
  restockForOrder,
  requireBranch,
  TYPE_LABEL,
};
