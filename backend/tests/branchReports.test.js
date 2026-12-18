/**
 * Phase 9.5 — Dashboard และรายงานยอดขายตามสาขา:
 * พนักงานเห็นเฉพาะสาขาตัวเอง, admin เห็นสาขาที่เลือก หรือทุกสาขา + ยอดแยกรายสาขา
 */
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, findMenu } = require('./helpers');

let ctx;
let kaprao; // 50 บาท
let b2;
let today;
const tok = {};

const req = (method, path, role, { body, branch } = {}) =>
  ctx.request(method, path, {
    token: tok[role] ?? ctx.tokens[role],
    body,
    headers: branch ? { 'X-Branch-Id': String(branch) } : undefined,
  });

async function sell(role, quantity, { branch, pay = true } = {}) {
  const o = await req('POST', '/orders', role, { body: { items: [{ menuId: kaprao.id, quantity }] }, branch });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  if (pay) {
    const p = await req('POST', `/orders/${o.body.data.id}/payment`, role, { body: { method: 'cash', receivedAmount: 1000 }, branch });
    assert.equal(p.status, 201, JSON.stringify(p.body));
  }
  return o.body.data;
}

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');
  [[{ today }]] = await ctx.pool.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");

  const br = await req('POST', '/branches', 'admin', { body: { name: 'สาขาบางแสน' } });
  assert.equal(br.status, 201, JSON.stringify(br.body));
  b2 = br.body.data;
  const u = await req('POST', '/users', 'admin', {
    body: { username: 'cs.bs', password: 'password123', fullName: 'แคชเชียร์บางแสน', role: 'cashier', branchId: b2.id },
  });
  assert.equal(u.status, 201, JSON.stringify(u.body));
  tok.cashier2 = (await ctx.request('POST', '/auth/login', { body: { username: 'cs.bs', password: 'password123' } })).body.data.token;

  await ctx.pool.query(
    'INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) SELECT ?, ingredient_id, quantity FROM ingredient_stocks WHERE branch_id = 1',
    [b2.id]
  );
  await require('../src/services/menuAvailability.service').sync();

  // สาขาแรก: ชำระ 2 บิล (100 + 50), ค้างชำระ 1 บิล; สาขาบางแสน: ชำระ 1 บิล (150)
  await sell('cashier', 2);
  await sell('cashier', 1);
  await sell('cashier', 1, { pay: false });
  await sell('cashier2', 3);
});
after(async () => {
  await ctx?.close();
});

describe('Dashboard ตามสาขา', () => {
  test('แคชเชียร์เห็นเฉพาะยอด/ออเดอร์ของสาขาตัวเอง', async () => {
    const d1 = (await req('GET', '/dashboard/summary', 'cashier')).body.data;
    assert.equal(d1.today.sales, 150);
    assert.equal(d1.today.paidOrders, 2);
    assert.equal(d1.today.orders, 3);
    assert.equal(d1.today.unpaid, 1);
    assert.equal(d1.byBranch, null);
    assert.ok(d1.recentOrders.every((o) => o.branchId === 1));
    assert.equal(d1.topMenus[0].quantity, 3);

    const d2 = (await req('GET', '/dashboard/summary', 'cashier2')).body.data;
    assert.equal(d2.today.sales, 150);
    assert.equal(d2.today.paidOrders, 1);
    assert.equal(d2.today.orders, 1);
    assert.equal(d2.recentOrders.length, 1);
    assert.equal(d2.recentOrders[0].branchName, 'สาขาบางแสน');
    assert.equal(d2.salesTrend.at(-1).sales, 150);
  });

  test('admin ทุกสาขา: ยอดรวม + byBranch, เลือกสาขาแล้วเหลือของสาขานั้น', async () => {
    const all = (await req('GET', '/dashboard/summary', 'admin')).body.data;
    assert.equal(all.today.sales, 300);
    assert.equal(all.today.orders, 4);
    assert.deepEqual(
      all.byBranch.map((b) => [b.branchId, b.bills, b.sales]),
      [[1, 2, 150], [b2.id, 1, 150]]
    );
    assert.equal(all.topMenus[0].quantity, 6);

    const one = (await req('GET', '/dashboard/summary', 'admin', { branch: b2.id })).body.data;
    assert.equal(one.today.sales, 150);
    assert.equal(one.byBranch, null);
  });
});

describe('รายงานยอดขายตามสาขา', () => {
  const url = (q = '') => `/reports/sales?from=${today}&to=${today}${q}`;

  test('ทุกสาขา: ยอดรวม + ยอดรายสาขา + ชื่อสาขาในรายการบิล', async () => {
    const r = (await req('GET', url(), 'admin')).body.data;
    assert.equal(r.branch, null);
    assert.equal(r.summary.bills, 3);
    assert.equal(r.summary.netSales, 300);
    assert.equal(r.summary.unpaidOrders, 1);
    assert.deepEqual(
      r.byBranch.map((b) => [b.branchId, b.bills, b.netSales, b.averagePerBill]),
      [[1, 2, 150, 75], [b2.id, 1, 150, 150]]
    );
    assert.deepEqual(r.orders.map((o) => o.branchName).sort(), ['สาขาบางแสน', 'สาขาหลัก', 'สาขาหลัก']);
  });

  test('เลือกสาขาด้วย X-Branch-Id หรือ ?branchId= (all = ทุกสาขา)', async () => {
    const h = (await req('GET', url(), 'admin', { branch: b2.id })).body.data;
    assert.deepEqual(h.branch, { id: b2.id, name: 'สาขาบางแสน' });
    assert.equal(h.summary.netSales, 150);
    assert.equal(h.summary.unpaidOrders, 0);
    assert.equal(h.summary.itemsSold, 3);
    assert.equal(h.byMethod.find((m) => m.method === 'cash').sales, 150);
    assert.equal(h.topMenus[0].quantity, 3);
    assert.equal(h.byBranch.length, 1);

    const q = (await req('GET', url('&branchId=1'), 'admin', { branch: b2.id })).body.data;
    assert.equal(q.branch.id, 1);
    assert.equal(q.summary.netSales, 150);
    assert.equal(q.summary.unpaidOrders, 1);

    const all = (await req('GET', url('&branchId=all'), 'admin', { branch: b2.id })).body.data;
    assert.equal(all.branch, null);
    assert.equal(all.summary.netSales, 300);
  });

  test('สาขาไม่ถูกต้อง -> 400 / 404', async () => {
    assert.equal((await req('GET', url('&branchId=abc'), 'admin')).status, 400);
    assert.equal((await req('GET', url('&branchId=9999'), 'admin')).status, 404);
  });

  test('ยกเลิกออเดอร์นับในสาขาของออเดอร์', async () => {
    const o = await sell('cashier2', 1, { pay: false });
    assert.equal((await req('PATCH', `/orders/${o.id}/status`, 'cashier2', { body: { status: 'cancelled' } })).status, 200);
    const r2 = (await req('GET', url(`&branchId=${b2.id}`), 'admin')).body.data;
    const r1 = (await req('GET', url('&branchId=1'), 'admin')).body.data;
    assert.equal(r2.summary.cancelledOrders, 1);
    assert.equal(r1.summary.cancelledOrders, 0);
  });
});
