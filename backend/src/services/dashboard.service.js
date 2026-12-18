const { pool } = require('../config/database');
const { toSatang, toBaht } = require('../utils/money');

const TREND_DAYS = 7;

/** ปัดยอดเงินจาก SUM() ผ่านหน่วยสตางค์ */
const baht = (v) => toBaht(toSatang(v || 0));

/** วันที่ YYYY-MM-DD ย้อนหลัง n วันจาก today (คำนวณบน UTC เพื่อไม่ให้ timezone ของเครื่องมีผล) */
function lastDays(today, n) {
  const [y, m, d] = today.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1, d - (n - 1 - i)));
    return dt.toISOString().slice(0, 10);
  });
}

/**
 * สรุปข้อมูลหน้า Dashboard — ยอดขายนับจากออเดอร์ที่ชำระแล้ว (payment_status = 'paid') ตาม paid_at
 * ข้อมูลเมนูขายดีอ่านจาก snapshot ใน order_items (ไม่ join ไปที่ menus)
 * Phase 9.5: ทุกตัวเลขเป็นของสาขาที่ทำงาน (branchId) — null = ทุกสาขา (admin) + byBranch ยอดวันนี้รายสาขา
 */
async function getSummary(branchId = null) {
  const [[{ today }]] = await pool.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");
  const one = branchId != null;
  const bf = one ? ' AND branch_id = ?' : '';
  const obf = one ? ' AND o.branch_id = ?' : '';
  const bp = one ? [branchId] : [];

  const [[sales]] = await pool.query(
    `SELECT
        COALESCE(SUM(CASE WHEN paid_at >= CURDATE() THEN total END), 0) AS today_sales,
        COUNT(CASE WHEN paid_at >= CURDATE() THEN 1 END) AS today_paid_orders,
        COALESCE(SUM(CASE WHEN paid_at >= CURDATE() - INTERVAL 1 DAY AND paid_at < CURDATE() THEN total END), 0) AS yesterday_sales
       FROM orders
      WHERE payment_status = 'paid' AND status <> 'cancelled'
        AND paid_at >= CURDATE() - INTERVAL 1 DAY${bf}`,
    bp
  );

  const [[orders]] = await pool.query(
    `SELECT
        COUNT(CASE WHEN status <> 'cancelled' THEN 1 END) AS today_orders,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending,
        COUNT(CASE WHEN status = 'preparing' THEN 1 END) AS preparing,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled,
        COUNT(CASE WHEN payment_status = 'unpaid' AND status <> 'cancelled' THEN 1 END) AS unpaid
       FROM orders
      WHERE created_at >= CURDATE()${bf}`,
    bp
  );

  const [trendRows] = await pool.query(
    `SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS day, SUM(total) AS sales, COUNT(*) AS orders
       FROM orders
      WHERE payment_status = 'paid' AND status <> 'cancelled'
        AND paid_at >= CURDATE() - INTERVAL ? DAY${bf}
      GROUP BY day`,
    [TREND_DAYS - 1, ...bp]
  );
  const byDay = new Map(trendRows.map((r) => [r.day, r]));
  const salesTrend = lastDays(today, TREND_DAYS).map((day) => ({
    date: day,
    sales: baht(byDay.get(day)?.sales),
    orders: Number(byDay.get(day)?.orders || 0),
  }));

  const [topMenus] = await pool.query(
    `SELECT oi.menu_name AS name, MAX(oi.menu_name_en) AS name_en, SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS sales
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.payment_status = 'paid' AND o.status <> 'cancelled'
        AND o.paid_at >= CURDATE() - INTERVAL ? DAY${obf}
      GROUP BY oi.menu_name
      ORDER BY quantity DESC, sales DESC
      LIMIT 5`,
    [TREND_DAYS - 1, ...bp]
  );

  // สถานะเมนู/วัตถุดิบใกล้หมด (Phase 9.3): ของสาขาที่ทำงานอยู่ — admin ทุกสาขา = นับแยกทุกสาขาที่เปิดใช้งาน
  const menus = await require('./menu.service').list({ branchId });
  const activeCategories = await pool.query('SELECT id FROM categories WHERE is_active = 1');
  const activeCatIds = new Set(activeCategories[0].map((c) => c.id));
  const sellable = menus.filter((m) => activeCatIds.has(m.categoryId));
  const menuStats = {
    total: sellable.length,
    // ทุกสาขา: เมนูที่หมดอย่างน้อย 1 สาขา นับเป็น "หมด"
    sold_out: sellable.filter((m) => (branchId == null ? m.soldOutBranches?.length > 0 : m.status === 'sold_out')).length,
    categories: activeCatIds.size,
  };
  menuStats.available = menuStats.total - menuStats.sold_out;

  const branchFilter = branchId != null ? 'AND b.id = ?' : '';
  const lowStockFrom = `
       FROM ingredients i
       JOIN branches b ON b.is_active = 1 ${branchFilter}
       LEFT JOIN ingredient_stocks s ON s.ingredient_id = i.id AND s.branch_id = b.id
      WHERE i.is_active = 1 AND COALESCE(s.quantity, 0) <= i.min_quantity`;
  const lowParams = branchId != null ? [branchId] : [];
  const [lowStock] = await pool.query(
    `SELECT i.id, i.name, i.unit, COALESCE(s.quantity, 0) AS quantity, i.min_quantity, b.id AS branch_id, b.name AS branch_name
       ${lowStockFrom}
      ORDER BY (COALESCE(s.quantity, 0) / NULLIF(i.min_quantity, 0)), i.name, b.id
      LIMIT 10`,
    lowParams
  );
  const [[{ n: lowStockCount }]] = await pool.query(`SELECT COUNT(*) AS n ${lowStockFrom}`, lowParams);

  const [recentOrders] = await pool.query(
    `SELECT o.id, o.order_no, o.branch_id, b.name AS branch_name, o.order_type, o.table_no, o.status, o.payment_status, o.total, o.created_at
       FROM orders o JOIN branches b ON b.id = o.branch_id
      WHERE 1 = 1${obf}
      ORDER BY o.created_at DESC, o.id DESC LIMIT 5`,
    bp
  );

  // ทุกสาขา: ยอดขายวันนี้แยกรายสาขา (สาขาที่เปิด + สาขาที่ปิดแล้วแต่มียอดวันนี้)
  let byBranch = null;
  if (!one) {
    const [rows] = await pool.query(
      `SELECT b.id, b.name, b.is_active, COUNT(o.id) AS bills, COALESCE(SUM(o.total), 0) AS sales
         FROM branches b
         LEFT JOIN orders o ON o.branch_id = b.id AND o.payment_status = 'paid' AND o.status <> 'cancelled'
              AND o.paid_at >= CURDATE()
        GROUP BY b.id, b.name, b.is_active
       HAVING b.is_active = 1 OR COUNT(o.id) > 0
        ORDER BY b.id`
    );
    byBranch = rows.map((r) => ({ branchId: r.id, branchName: r.name, bills: Number(r.bills), sales: baht(r.sales) }));
  }

  const todaySales = baht(sales.today_sales);
  const todayPaid = Number(sales.today_paid_orders);

  return {
    date: today,
    today: {
      sales: todaySales,
      paidOrders: todayPaid,
      averagePerBill: todayPaid ? toBaht(Math.round(toSatang(todaySales) / todayPaid)) : 0,
      yesterdaySales: baht(sales.yesterday_sales),
      orders: Number(orders.today_orders),
      pending: Number(orders.pending),
      preparing: Number(orders.preparing),
      cancelled: Number(orders.cancelled),
      unpaid: Number(orders.unpaid),
    },
    salesTrend,
    byBranch,
    topMenus: topMenus.map((r) => ({ name: r.name, nameEn: r.name_en ?? null, quantity: Number(r.quantity), sales: baht(r.sales) })),
    menus: {
      total: Number(menuStats.total),
      available: Number(menuStats.available),
      soldOut: Number(menuStats.sold_out),
      categories: Number(menuStats.categories),
    },
    lowStock: lowStock.map((r) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      quantity: r.quantity,
      minQuantity: r.min_quantity,
      branchId: r.branch_id,
      branchName: r.branch_name,
    })),
    lowStockCount: Number(lowStockCount), // ทั้งหมด (lowStock แสดงแค่ 10 รายการแรก)
    recentOrders: recentOrders.map((r) => ({
      id: r.id,
      orderNo: r.order_no,
      branchId: r.branch_id,
      branchName: r.branch_name,
      orderType: r.order_type,
      tableNo: r.table_no,
      status: r.status,
      paymentStatus: r.payment_status,
      total: r.total,
      createdAt: r.created_at,
    })),
  };
}

module.exports = { getSummary };
