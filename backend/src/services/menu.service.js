const { pool } = require('../config/database');
const ApiError = require('../utils/ApiError');
const { removeMenuImage } = require('../config/upload');
const menuOptionService = require('./menuOption.service');
const { shortIngredients } = require('./menuAvailability.service');
const { toSatang, toBaht } = require('../utils/money');

/**
 * สถานะพร้อมขาย/หมด แยกต่อสาขา (Phase 9.3 — menu_branch_sold_out)
 * - branchId = สาขาที่ทำงาน: status/autoSoldOut ของสาขานั้น
 * - branchId = null (admin ทุกสาขา): status = sold_out เมื่อหมดทุกสาขาที่เปิดใช้งาน, soldOutBranches = สาขาที่หมด
 */
const toMenu = (r) => ({
  id: r.id,
  categoryId: r.category_id,
  categoryName: r.category_name,
  name: r.name,
  nameEn: r.name_en ?? null, // ชื่อภาษาอังกฤษ (ว่าง = ใช้ชื่อไทย)
  description: r.description,
  price: r.price,
  imageUrl: r.image_url,
  status: r.sold_out ? 'sold_out' : 'available',
  autoSoldOut: !!r.sold_out && !!r.sold_out_auto, // ระบบตั้งเป็นหมดเองเพราะวัตถุดิบของสาขาไม่พอ
  isActive: !!r.is_active,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** SELECT เมนู + สถานะของสาขา — คืน { sql, params } (params ของส่วน SELECT ต้องมาก่อน params ของ WHERE) */
function baseSelect(branchId) {
  if (branchId != null) {
    return {
      sql: `SELECT m.*, c.name AS category_name, (so.menu_id IS NOT NULL) AS sold_out, so.is_auto AS sold_out_auto
               FROM menus m JOIN categories c ON c.id = m.category_id
               LEFT JOIN menu_branch_sold_out so ON so.menu_id = m.id AND so.branch_id = ?`,
      params: [branchId],
    };
  }
  return {
    sql: `SELECT m.*, c.name AS category_name,
                  (SELECT COUNT(*) FROM menu_branch_sold_out so JOIN branches b ON b.id = so.branch_id AND b.is_active = 1
                    WHERE so.menu_id = m.id) >= (SELECT COUNT(*) FROM branches WHERE is_active = 1) AS sold_out,
                  (SELECT MIN(so.is_auto) FROM menu_branch_sold_out so WHERE so.menu_id = m.id) AS sold_out_auto
             FROM menus m JOIN categories c ON c.id = m.category_id`,
    params: [],
  };
}

/** admin โหมดทุกสาขา: แนบ soldOutBranches = [{ branchId, branchName, auto }] */
async function attachSoldOutBranches(menus) {
  if (!menus.length) return;
  const [rows] = await pool.query(
    `SELECT so.menu_id, so.branch_id, so.is_auto, b.name
       FROM menu_branch_sold_out so JOIN branches b ON b.id = so.branch_id AND b.is_active = 1
      WHERE so.menu_id IN (?) ORDER BY so.branch_id`,
    [menus.map((m) => m.id)]
  );
  for (const m of menus) {
    m.soldOutBranches = rows
      .filter((r) => r.menu_id === m.id)
      .map((r) => ({ branchId: r.branch_id, branchName: r.name, auto: !!r.is_auto }));
  }
}

/**
 * ต้นทุน/กำไรต่อจาน (ขนาดปกติ ไม่รวมตัวเลือก)
 *   ต้นทุนวัตถุดิบ = สูตร menu_ingredients × ingredients.cost_per_unit
 *   ต้นทุนรวม     = ต้นทุนวัตถุดิบ + menus.extra_cost (ค่ากล่อง แก๊ส แก้ว ที่ admin พิมพ์เอง)
 * extraById: Map<menuId, extra_cost>
 * คืน Map<menuId, { ingredientCost, extraCost, cost, profit, marginPercent, recipeItems, missingCostItems }>
 *   - ไม่มีสูตร -> ingredientCost = null; ถ้าไม่มีต้นทุนอื่นด้วย -> cost/profit = null
 *   - วัตถุดิบบางตัวไม่ได้ใส่ต้นทุน -> นับเป็น 0 และแจ้ง missingCostItems
 */
async function costsFor(menus, extraById) {
  const ids = menus.map((m) => m.id);
  const out = new Map();
  if (!ids.length) return out;
  const [rows] = await pool.query(
    `SELECT mi.menu_id, mi.quantity, i.cost_per_unit
       FROM menu_ingredients mi JOIN ingredients i ON i.id = mi.ingredient_id
      WHERE mi.menu_id IN (?)`,
    [ids]
  );
  const acc = new Map();
  for (const r of rows) {
    const a = acc.get(r.menu_id) || { satang: 0, items: 0, missing: 0 };
    a.items += 1;
    if (r.cost_per_unit === null) a.missing += 1;
    // quantity มีทศนิยม 3 ตำแหน่ง -> คิดเป็นสตางค์แบบทศนิยมก่อน แล้วปัดตอนรวม
    else a.satang += Number(r.quantity) * toSatang(r.cost_per_unit);
    acc.set(r.menu_id, a);
  }
  for (const m of menus) {
    const a = acc.get(m.id);
    const extraSatang = toSatang(extraById.get(m.id) || 0);
    const ingredientSatang = a ? Math.round(a.satang) : null;
    const base = { ingredientCost: ingredientSatang === null ? null : toBaht(ingredientSatang), extraCost: toBaht(extraSatang) };
    const meta = { recipeItems: a?.items ?? 0, missingCostItems: a?.missing ?? 0 };
    if (ingredientSatang === null && extraSatang === 0) {
      out.set(m.id, { ...base, cost: null, profit: null, marginPercent: null, ...meta });
      continue;
    }
    const costSatang = (ingredientSatang ?? 0) + extraSatang;
    const priceSatang = toSatang(m.price);
    const profitSatang = priceSatang - costSatang;
    out.set(m.id, {
      ...base,
      cost: toBaht(costSatang),
      profit: toBaht(profitSatang),
      marginPercent: priceSatang > 0 ? Math.round((profitSatang / priceSatang) * 1000) / 10 : null,
      ...meta,
    });
  }
  return out;
}

/** ตั้งต้นทุนอื่นต่อจาน (admin) — คืน costing ใหม่ของเมนูนั้น */
async function setExtraCost(id, extraCost) {
  const [r] = await pool.query('UPDATE menus SET extra_cost = ? WHERE id = ? AND is_active = 1', [extraCost, id]);
  if (!r.affectedRows) throw ApiError.notFound('ไม่พบเมนู');
  const [[row]] = await pool.query('SELECT id, price, extra_cost FROM menus WHERE id = ?', [id]);
  const costs = await costsFor([row], new Map([[row.id, row.extra_cost]]));
  return costs.get(row.id);
}

/**
 * รายการเมนู
 * filters: categoryId, status (available/sold_out), search (ชื่อ), includeInactive (เฉพาะ admin)
 * withCost: แนบต้นทุน/กำไรต่อจาน (เฉพาะ admin)
 */
async function list({ branchId = null, categoryId, status, search, includeInactive = false, withCost = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('m.is_active = 1');
  if (categoryId) {
    where.push('m.category_id = ?');
    params.push(categoryId);
  }
  if (search) {
    where.push('(m.name LIKE ? OR m.name_en LIKE ?)');
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like);
  }
  const base = baseSelect(branchId);
  const [rows] = await pool.query(
    `${base.sql} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY c.sort_order, c.id, m.name`,
    [...base.params, ...params]
  );
  let menus = rows.map(toMenu);
  if (status) menus = menus.filter((m) => m.status === status);
  if (branchId == null) await attachSoldOutBranches(menus);
  if (withCost) {
    const costs = await costsFor(menus, new Map(rows.map((r) => [r.id, r.extra_cost])));
    for (const m of menus) m.costing = costs.get(m.id);
  }
  return menus;
}

async function getById(id, { branchId = null, withOptions = false, includeInactive = true } = {}) {
  const base = baseSelect(branchId);
  const [rows] = await pool.query(`${base.sql} WHERE m.id = ? ${includeInactive ? '' : 'AND m.is_active = 1'}`, [
    ...base.params,
    id,
  ]);
  if (!rows[0]) throw ApiError.notFound('ไม่พบเมนู');
  const menu = toMenu(rows[0]);
  if (branchId == null) await attachSoldOutBranches([menu]);
  if (withOptions) menu.options = await menuOptionService.listForMenu(menu.id, menu.categoryId);
  return menu;
}

async function assertCategoryActive(categoryId) {
  const [rows] = await pool.query('SELECT is_active FROM categories WHERE id = ?', [categoryId]);
  if (!rows[0]) throw ApiError.badRequest('ไม่พบหมวดหมู่ที่เลือก');
  if (!rows[0].is_active) throw ApiError.badRequest('หมวดหมู่ที่เลือกถูกปิดใช้งาน');
}

async function assertNameAvailable(name, exceptId = 0) {
  const [rows] = await pool.query('SELECT id, is_active FROM menus WHERE name = ? AND id <> ?', [name, exceptId]);
  if (rows[0]) {
    throw ApiError.conflict(
      rows[0].is_active ? 'มีเมนูชื่อนี้อยู่แล้ว' : 'ชื่อนี้ซ้ำกับเมนูที่เคยถูกลบ (เก็บไว้เป็นประวัติการขาย) กรุณาใช้ชื่ออื่น'
    );
  }
}

/** เปิดขายได้เมื่อวัตถุดิบในสูตรของสาขาพอทำอย่างน้อย 1 จาน */
async function assertCanSell(menuId, branchId) {
  const short = await shortIngredients(menuId, branchId);
  if (short.length) {
    const list = short.map((s) => `${s.name} (ต้องใช้ ${s.required} เหลือ ${s.available} ${s.unit})`).join(', ');
    throw ApiError.badRequest(`เปิดขายไม่ได้ วัตถุดิบไม่พอ: ${list} — รับเข้าวัตถุดิบก่อน`, short);
  }
}

/** ตั้งสถานะพร้อมขาย/หมดของเมนูในสาขา (พนักงานตั้งเอง -> is_auto = 0) */
async function setBranchStatus(menuId, branchId, status) {
  if (status === 'available') {
    await assertCanSell(menuId, branchId);
    await pool.query('DELETE FROM menu_branch_sold_out WHERE branch_id = ? AND menu_id = ?', [branchId, menuId]);
  } else {
    await pool.query(
      `INSERT INTO menu_branch_sold_out (branch_id, menu_id, is_auto) VALUES (?, ?, 0)
       ON DUPLICATE KEY UPDATE is_auto = 0`,
      [branchId, menuId]
    );
  }
}

/**
 * เพิ่มเมนู — เมนูใช้ร่วมกันทุกสาขา; status (ถ้าส่งมา) มีผลกับสาขาที่ทำงานอยู่เท่านั้น (admin ทุกสาขา = ไม่ตั้ง)
 */
async function create({ categoryId, name, nameEn, description, price, status, imageUrl }, branchId = null) {
  await assertCategoryActive(categoryId);
  await assertNameAvailable(name);
  const [r] = await pool.query(
    'INSERT INTO menus (category_id, name, name_en, description, price, image_url) VALUES (?, ?, ?, ?, ?, ?)',
    [categoryId, name, nameEn, description, price, imageUrl]
  );
  if (branchId != null && status === 'sold_out') await setBranchStatus(r.insertId, branchId, status);
  return getById(r.insertId, { branchId });
}

/**
 * แก้ไขเมนู
 * image: { newUrl } = เปลี่ยนรูป, { remove: true } = ลบรูป, ไม่ส่ง = ใช้รูปเดิม
 * ลบไฟล์รูปเก่าหลังบันทึกสำเร็จเท่านั้น
 */
async function update(id, { categoryId, name, nameEn, description, price, status }, image = {}, branchId = null) {
  const current = await getById(id, { branchId });
  if (!current.isActive) throw ApiError.badRequest('เมนูนี้ถูกลบแล้ว');
  if (categoryId !== current.categoryId) await assertCategoryActive(categoryId);
  await assertNameAvailable(name, id);

  let imageUrl = current.imageUrl;
  if (image.newUrl) imageUrl = image.newUrl;
  else if (image.remove) imageUrl = null;

  // สถานะของสาขาที่ทำงานอยู่ — เปลี่ยนเอง = ไม่ใช่ "หมดอัตโนมัติ" แล้ว; สถานะเดิม = คงไว้ (admin ทุกสาขา = ไม่แตะ)
  const statusChanged = branchId != null && status && status !== current.status;
  if (statusChanged && status === 'available') await assertCanSell(id, branchId);
  await pool.query(
    'UPDATE menus SET category_id = ?, name = ?, name_en = ?, description = ?, price = ?, image_url = ? WHERE id = ?',
    [categoryId, name, nameEn, description, price, imageUrl, id]
  );
  if (statusChanged) await setBranchStatus(id, branchId, status);
  if (current.imageUrl && current.imageUrl !== imageUrl) removeMenuImage(current.imageUrl);
  return getById(id, { branchId });
}

/** ตั้งพร้อมขาย/หมด ในสาขาที่ทำงานอยู่ (ต้องเลือกสาขา) */
async function updateStatus(id, status, branchId) {
  if (branchId == null) throw ApiError.badRequest('กรุณาเลือกสาขาที่ Topbar ก่อนตั้งสถานะเมนู (สถานะพร้อมขาย/หมดแยกตามสาขา)');
  const current = await getById(id, { branchId });
  if (!current.isActive) throw ApiError.badRequest('เมนูนี้ถูกลบแล้ว');
  await setBranchStatus(id, branchId, status);
  return getById(id, { branchId });
}

/**
 * ลบเมนู
 * - เคยถูกสั่งในออเดอร์ -> soft delete (is_active = 0) เก็บไว้เป็นประวัติ
 * - ยังไม่เคยถูกใช้ -> ลบจริงพร้อมไฟล์รูป (ตัวเลือกเฉพาะเมนูถูกลบตาม FK CASCADE)
 */
async function remove(id) {
  const current = await getById(id);
  if (!current.isActive) throw ApiError.notFound('ไม่พบเมนู');

  const [[{ used }]] = await pool.query('SELECT COUNT(*) AS used FROM order_items WHERE menu_id = ?', [id]);
  if (used > 0) {
    await pool.query('UPDATE menus SET is_active = 0 WHERE id = ?', [id]);
    return { softDeleted: true };
  }
  await pool.query('DELETE FROM menus WHERE id = ?', [id]);
  removeMenuImage(current.imageUrl);
  return { softDeleted: false };
}

module.exports = { list, getById, create, update, updateStatus, remove, setExtraCost };
