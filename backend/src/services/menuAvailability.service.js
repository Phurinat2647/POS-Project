// โหลด pool เมื่อใช้จริง — scripts/db-setup.js ส่ง connection ของตัวเองมา (ไม่ต้องโหลด config ของเซิร์ฟเวอร์)
const defaultConn = () => require('../config/database').pool;

/**
 * สถานะ "หมด" ต่อสาขา (Phase 9.3) — ตาราง menu_branch_sold_out (ไม่มีแถว = พร้อมขาย)
 * - เมนูที่วัตถุดิบ (ที่เปิดใช้งาน) ในสูตรของสาขานั้นเหลือไม่พอทำอีก 1 จาน -> หมดในสาขานั้น (is_auto = 1)
 * - ที่ระบบตั้งเอง (is_auto = 1) เมื่อวัตถุดิบของสาขากลับมาพอ -> ลบแถว (พร้อมขาย)
 * - ที่พนักงานตั้งเอง (is_auto = 0) ระบบไม่เปิดขายคืนให้
 *
 * เรียก sync() หลัง commit การเปลี่ยนยอดวัตถุดิบ/สูตร/สาขาทุกครั้ง (ออเดอร์, ยกเลิก, รับเข้า/เบิก/ปรับยอด, แก้วัตถุดิบ, แก้สูตร, เพิ่ม/เปิดสาขา)
 * — อ่านข้อมูลล่าสุดหลัง commit จึงไม่ถือ lock ใน transaction ของออเดอร์
 */

/** วัตถุดิบในสูตรที่สาขาเหลือไม่พอทำ 1 จาน: [{ name, unit, required, available }] */
async function shortIngredients(menuId, branchId, conn = defaultConn()) {
  const [rows] = await conn.query(
    `SELECT i.name, i.unit, mi.quantity AS required, COALESCE(s.quantity, 0) AS available
       FROM menu_ingredients mi
       JOIN ingredients i ON i.id = mi.ingredient_id
       LEFT JOIN ingredient_stocks s ON s.ingredient_id = mi.ingredient_id AND s.branch_id = ?
      WHERE mi.menu_id = ? AND i.is_active = 1 AND COALESCE(s.quantity, 0) < mi.quantity
      ORDER BY i.name`,
    [branchId, menuId]
  );
  return rows;
}

/** เงื่อนไข "วัตถุดิบของสาขา ? ไม่พอทำเมนู m 1 จาน" (ต้องส่ง branchId เป็น parameter) */
const SHORT_EXISTS = `EXISTS (
  SELECT 1 FROM menu_ingredients mi
    JOIN ingredients i ON i.id = mi.ingredient_id
    LEFT JOIN ingredient_stocks s ON s.ingredient_id = mi.ingredient_id AND s.branch_id = ?
   WHERE mi.menu_id = m.id AND i.is_active = 1 AND COALESCE(s.quantity, 0) < mi.quantity)`;

/**
 * ปรับสถานะเมนูตามยอดวัตถุดิบของทุกสาขาที่เปิดใช้งาน
 * คืน { soldOut: [menuId], restored: [menuId] } (รวมทุกสาขา ไม่ซ้ำ) และ changes: [{ branchId, menuId, soldOut }]
 */
async function sync(conn = defaultConn()) {
  const [branches] = await conn.query('SELECT id FROM branches WHERE is_active = 1 ORDER BY id');
  const changes = [];
  for (const { id: branchId } of branches) {
    const [toSoldOut] = await conn.query(
      `SELECT m.id FROM menus m
        WHERE m.is_active = 1
          AND NOT EXISTS (SELECT 1 FROM menu_branch_sold_out so WHERE so.branch_id = ? AND so.menu_id = m.id)
          AND ${SHORT_EXISTS}`,
      [branchId, branchId]
    );
    const [toRestore] = await conn.query(
      `SELECT m.id FROM menus m JOIN menu_branch_sold_out so ON so.menu_id = m.id AND so.branch_id = ? AND so.is_auto = 1
        WHERE NOT ${SHORT_EXISTS}`,
      [branchId, branchId]
    );
    if (toSoldOut.length) {
      // INSERT IGNORE: ถ้าพนักงานเพิ่งตั้งหมดเองพร้อมกัน ให้ค่าที่ตั้งเองชนะ
      await conn.query('INSERT IGNORE INTO menu_branch_sold_out (branch_id, menu_id, is_auto) VALUES ?', [
        toSoldOut.map((r) => [branchId, r.id, 1]),
      ]);
    }
    if (toRestore.length) {
      await conn.query('DELETE FROM menu_branch_sold_out WHERE branch_id = ? AND is_auto = 1 AND menu_id IN (?)', [
        branchId,
        toRestore.map((r) => r.id),
      ]);
    }
    for (const r of toSoldOut) changes.push({ branchId, menuId: r.id, soldOut: true });
    for (const r of toRestore) changes.push({ branchId, menuId: r.id, soldOut: false });
  }
  const unique = (list) => [...new Set(list.map((c) => c.menuId))];
  return {
    soldOut: unique(changes.filter((c) => c.soldOut)),
    restored: unique(changes.filter((c) => !c.soldOut)),
    changes,
  };
}

/**
 * ส่ง menu:updated ของเมนูที่สถานะเปลี่ยนในสาขา — ห้องสาขานั้นได้สถานะของสาขา, admin โหมดทุกสาขาได้สถานะรวม
 * changes: [{ branchId, menuId }]
 */
async function notifyMenuChanges(changes) {
  if (!changes.length) return;
  const menuService = require('./menu.service');
  const { emitEvent, branchRoom, ALL_BRANCHES_ROOM } = require('../config/socket');
  for (const { branchId, menuId } of changes) {
    emitEvent('menu:updated', { menu: await menuService.getById(menuId, { branchId }) }, [branchRoom(branchId)]);
  }
  for (const menuId of new Set(changes.map((c) => c.menuId))) {
    emitEvent('menu:updated', { menu: await menuService.getById(menuId, { branchId: null }) }, [ALL_BRANCHES_ROOM]);
  }
}

/**
 * sync() แล้วแจ้งหน้า POS ผ่าน socket (menu:updated) — ใช้ใน controller หลัง service ทำงานสำเร็จ
 * ผิดพลาดจะไม่ทำให้ request ล้มเหลว (สถานะจะถูกแก้ในการ sync ครั้งถัดไป)
 */
async function syncAndNotify() {
  try {
    const result = await sync();
    await notifyMenuChanges(result.changes);
    return result;
  } catch (err) {
    console.error('[menu-availability] sync failed', err);
    return { soldOut: [], restored: [], changes: [] };
  }
}

/** แจ้งข้อมูลเมนูล่าสุดให้ทุกสาขาที่เปิดใช้งาน (เช่น แก้ชื่อ/ราคา/รูป) — ผิดพลาดไม่ทำให้ request ล้ม */
async function notifyMenu(menuId) {
  try {
    const [branches] = await defaultConn().query('SELECT id FROM branches WHERE is_active = 1');
    await notifyMenuChanges(branches.map((b) => ({ branchId: b.id, menuId })));
  } catch (err) {
    console.error('[menu-availability] notify failed', err);
  }
}

module.exports = { shortIngredients, sync, syncAndNotify, notifyMenuChanges, notifyMenu };
