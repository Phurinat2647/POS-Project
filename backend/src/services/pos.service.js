const { pool } = require('../config/database');

/**
 * ข้อมูลสำหรับหน้าขาย (POS) ในคำขอเดียว:
 * หมวดหมู่ที่เปิดใช้งาน + เมนู (รวมเมนูที่หมด เพื่อแสดงเป็นปุ่มที่กดไม่ได้) + ตัวเลือกที่ใช้ได้กับแต่ละเมนู
 * ราคาที่ส่งไปใช้แสดงผลเท่านั้น — ตอนสร้างออเดอร์ Backend คำนวณใหม่จาก DB
 * branchId: สถานะพร้อมขาย/หมดของสาขานั้น (Phase 9.3) — null (admin ทุกสาขา) = หมดเมื่อหมดทุกสาขา (POS ขายไม่ได้อยู่แล้ว)
 */
async function getCatalog(branchId = null) {
  const [categories] = await pool.query(
    'SELECT id, name, sort_order FROM categories WHERE is_active = 1 ORDER BY sort_order, id'
  );
  // ใช้ menu.service.list เพื่อคิดสถานะต่อสาขาแบบเดียวกับหน้าเมนู (เมนูในหมวดที่ปิดใช้งานไม่แสดง)
  const activeCategoryIds = new Set(categories.map((c) => c.id));
  const menus = (await require('./menu.service').list({ branchId })).filter((m) => activeCategoryIds.has(m.categoryId));
  const [options] = await pool.query(
    `SELECT o.id, o.menu_id, o.category_id, o.option_type, o.name, o.name_en, o.extra_price, o.is_default
       FROM menu_options o
       LEFT JOIN menus m ON m.id = o.menu_id
      WHERE o.is_active = 1 AND (o.menu_id IS NULL OR m.is_active = 1)
      ORDER BY o.option_type, o.sort_order, o.id`
  );

  const toOption = (o) => ({ id: o.id, name: o.name, nameEn: o.name_en, extraPrice: o.extra_price, isDefault: !!o.is_default });

  return {
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    menus: menus.map((m) => {
      const applicable = options.filter(
        (o) => o.menu_id === m.id || o.category_id === m.categoryId || (o.menu_id === null && o.category_id === null)
      );
      return {
        id: m.id,
        categoryId: m.categoryId,
        name: m.name,
        nameEn: m.nameEn,
        description: m.description,
        price: m.price,
        imageUrl: m.imageUrl,
        status: m.status,
        autoSoldOut: m.autoSoldOut,
        sizes: applicable.filter((o) => o.option_type === 'size').map(toOption),
        toppings: applicable.filter((o) => o.option_type === 'topping').map(toOption),
      };
    }),
  };
}

module.exports = { getCatalog };
