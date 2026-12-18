/**
 * Phase 9.6 — ข้อมูลไม่รั่วข้ามสาขา (3 สาขา)
 * พนักงานของแต่ละสาขาอ่าน/แก้ข้อมูลของอีก 2 สาขาไม่ได้ทุก endpoint ที่ผูกสาขา (ออเดอร์, ชำระเงิน, ใบเสร็จ,
 * บาร์โค้ด, สต็อก, เมนูหมด, Dashboard, ตั้งค่า, Socket) — ส่ง X-Branch-Id ของสาขาอื่นมาเองก็ไม่มีผล;
 * admin เลือกสาขาได้ และโหมดทุกสาขารวมครบ 3 สาขา
 */
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { startServer, findMenu } = require('./helpers');

let ctx;
let kaprao; // 50 บาท
let ingredientId; // วัตถุดิบในสูตรกะเพรา
const B = {}; // key -> { id, name, cashier, kitchen, order (ชำระแล้ว), open (ยังไม่ชำระ) }
const KEYS = ['A', 'B', 'C'];

const req = (method, path, token, { body, branch } = {}) =>
  ctx.request(method, path, { token, body, headers: branch ? { 'X-Branch-Id': String(branch) } : undefined });
const code = (branchId, orderNo) => `${String(branchId).padStart(2, '0')}${orderNo}`;
const others = (k) => KEYS.filter((x) => x !== k);

async function newOrder(token, quantity = 1) {
  const r = await req('POST', '/orders', token, { body: { items: [{ menuId: kaprao.id, quantity }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.data;
}
async function pay(token, order) {
  const r = await req('POST', `/orders/${order.id}/payment`, token, { body: { method: 'cash', receivedAmount: 1000 } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
async function login(username) {
  const r = await ctx.request('POST', '/auth/login', { body: { username, password: 'password123' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.data.token;
}

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');
  [[{ ingredient_id: ingredientId }]] = await ctx.pool.query(
    'SELECT ingredient_id FROM menu_ingredients WHERE menu_id = ? ORDER BY ingredient_id LIMIT 1',
    [kaprao.id]
  );

  B.A = { id: 1, name: 'สาขาหลัก', cashier: ctx.tokens.cashier, kitchen: ctx.tokens.kitchen };
  for (const [k, name] of [['B', 'สาขาบางแสน'], ['C', 'สาขาศรีราชา']]) {
    const br = await req('POST', '/branches', ctx.tokens.admin, { body: { name } });
    assert.equal(br.status, 201, JSON.stringify(br.body));
    B[k] = { id: br.body.data.id, name };
    for (const role of ['cashier', 'kitchen']) {
      const username = `${role}.${k.toLowerCase()}`;
      const u = await req('POST', '/users', ctx.tokens.admin, {
        body: { username, password: 'password123', fullName: `${role} ${name}`, role, branchId: B[k].id },
      });
      assert.equal(u.status, 201, JSON.stringify(u.body));
      B[k][role] = await login(username);
    }
    await ctx.pool.query(
      'INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) SELECT ?, ingredient_id, quantity FROM ingredient_stocks WHERE branch_id = 1',
      [B[k].id]
    );
  }
  await require('../src/services/menuAvailability.service').sync();

  // ทุกสาขา: บิลที่ชำระแล้ว (A 1 จาน, B 2 จาน, C 3 จาน) + ออเดอร์ค้างชำระ 1 ใบ
  for (const [i, k] of KEYS.entries()) {
    B[k].order = await newOrder(B[k].cashier, i + 1);
    await pay(B[k].cashier, B[k].order);
    B[k].open = await newOrder(B[k].cashier);
  }
});
after(async () => {
  await ctx?.close();
});

describe('3 สาขา: เลขออเดอร์', () => {
  test('เลขออเดอร์นับแยกสาขา — บิลแรกของวันทุกสาขาได้ -0001', () => {
    for (const k of KEYS) {
      assert.equal(B[k].order.branchId, B[k].id);
      assert.match(B[k].order.orderNo, /-0001$/);
      assert.match(B[k].open.orderNo, /-0002$/);
    }
  });
});

describe('พนักงานเข้าถึงออเดอร์ของสาขาอื่นไม่ได้', () => {
  test('รายการออเดอร์และคิวครัวมีเฉพาะสาขาตัวเอง (X-Branch-Id ปลอมไม่มีผล)', async () => {
    for (const k of KEYS) {
      for (const spoof of [undefined, ...others(k).map((o) => B[o].id)]) {
        const list = await req('GET', '/orders?pageSize=100', B[k].cashier, { branch: spoof });
        assert.equal(list.status, 200);
        assert.deepEqual(
          list.body.data.orders.map((o) => o.id).sort((a, b) => a - b),
          [B[k].order.id, B[k].open.id].sort((a, b) => a - b),
          `cashier ${k} spoof=${spoof}`
        );
        const queue = await req('GET', '/orders/kitchen', B[k].kitchen, { branch: spoof });
        assert.equal(queue.status, 200);
        assert.ok(queue.body.data.active.every((o) => o.branchId === B[k].id), `kitchen ${k} spoof=${spoof}`);
      }
    }
  });

  test('ดู/ใบเสร็จ/บาร์โค้ด/เปลี่ยนสถานะ/ชำระ/ยกเลิก ออเดอร์สาขาอื่น -> 404 และข้อมูลไม่เปลี่ยน', async () => {
    for (const k of KEYS) {
      const { cashier, kitchen } = B[k];
      for (const o of others(k)) {
        const paid = B[o].order;
        const open = B[o].open;
        const ctxMsg = `${k} -> ${o}`;
        assert.equal((await req('GET', `/orders/${paid.id}`, cashier)).status, 404, ctxMsg);
        assert.equal((await req('GET', `/orders/${paid.id}`, kitchen)).status, 404, ctxMsg);
        assert.equal((await req('GET', `/orders/${paid.id}/receipt`, cashier)).status, 404, ctxMsg);
        assert.equal(
          (await req('GET', `/orders/lookup?code=${encodeURIComponent(`${code(B[o].id, paid.orderNo)}-1`)}`, cashier)).status,
          404,
          ctxMsg
        );
        assert.equal((await req('PATCH', `/orders/${open.id}/status`, kitchen, { body: { status: 'preparing' } })).status, 404, ctxMsg);
        assert.equal((await req('PATCH', `/orders/${open.id}/status`, cashier, { body: { status: 'cancelled' } })).status, 404, ctxMsg);
        assert.equal(
          (await req('POST', `/orders/${open.id}/payment`, cashier, { body: { method: 'cash', receivedAmount: 1000 } })).status,
          404,
          ctxMsg
        );
      }
    }
    const [rows] = await ctx.pool.query(
      'SELECT status, payment_status FROM orders WHERE id IN (?)',
      [KEYS.map((k) => B[k].open.id)]
    );
    assert.deepEqual(rows.map((r) => [r.status, r.payment_status]), KEYS.map(() => ['pending', 'unpaid']));
  });

  test('เลขคิวสั้น (ไม่มีรหัสสาขา) ค้นในสาขาของพนักงาน; admin ทุกสาขาเจอซ้ำ 3 สาขา -> 409', async () => {
    for (const k of KEYS) {
      const r = await req('GET', `/orders/lookup?code=${B[k].order.orderNo}`, B[k].cashier);
      assert.equal(r.status, 200);
      assert.equal(r.body.data.order.id, B[k].order.id);
    }
    assert.equal((await req('GET', `/orders/lookup?code=${B.A.order.orderNo}`, ctx.tokens.admin)).status, 409);
    const picked = await req('GET', `/orders/lookup?code=${B.C.order.orderNo}`, ctx.tokens.admin, { branch: B.C.id });
    assert.equal(picked.body.data.order.id, B.C.order.id);
  });
});

describe('สต็อกแยก 3 สาขา', () => {
  const stockOf = async (token, branch) => {
    const r = await req('GET', `/ingredients/${ingredientId}`, token, { branch });
    assert.equal(r.status, 200);
    return r.body.data.quantity;
  };

  test('ออเดอร์ตัดเฉพาะคลังของสาขาตัวเอง', async () => {
    const [rows] = await ctx.pool.query(
      `SELECT t.branch_id, SUM(t.quantity) AS used, COUNT(DISTINCT o.branch_id) AS order_branches, MIN(o.branch_id = t.branch_id) AS same
         FROM inventory_transactions t JOIN orders o ON o.id = t.order_id
        WHERE t.ingredient_id = ? AND t.type = 'out' GROUP BY t.branch_id`,
      [ingredientId]
    );
    // ตัดจากคลังของสาขาเดียวกับออเดอร์เสมอ
    assert.ok(rows.every((r) => Number(r.same) === 1 && Number(r.order_branches) === 1));
    const used = Object.fromEntries(rows.map((r) => [r.branch_id, Math.round(r.used * 1000)]));
    // A สั่ง 1 + 1 จาน, B 2 + 1, C 3 + 1
    assert.ok(used[B.A.id] > 0);
    assert.equal(used[B.B.id], (used[B.A.id] / 2) * 3);
    assert.equal(used[B.C.id], used[B.A.id] * 2);
  });

  test('รับเข้าที่สาขา B (พนักงานส่ง X-Branch-Id สาขา C มา) เพิ่มเฉพาะสาขา B', async () => {
    const before = Object.fromEntries(await Promise.all(KEYS.map(async (k) => [k, await stockOf(B[k].kitchen)])));
    const r = await req('POST', `/ingredients/${ingredientId}/transactions`, B.B.kitchen, {
      branch: B.C.id,
      body: { type: 'in', quantity: 5, note: 'ทดสอบแยกสาขา' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(await stockOf(B.A.kitchen), before.A);
    assert.equal(await stockOf(B.B.kitchen), Math.round((before.B + 5) * 1000) / 1000);
    assert.equal(await stockOf(B.C.kitchen), before.C);
    assert.equal(await stockOf(ctx.tokens.admin, B.C.id), before.C);
  });

  test('ประวัติสต็อกของพนักงานมีเฉพาะสาขาตัวเอง, admin ทุกสาขาเห็นครบ 3', async () => {
    for (const k of KEYS) {
      const r = await req('GET', '/ingredients/transactions?pageSize=100', B[k].kitchen, { branch: B[others(k)[0]].id });
      assert.ok(r.body.data.transactions.length > 0);
      assert.ok(r.body.data.transactions.every((t) => t.branchId === B[k].id), k);
    }
    const all = await req('GET', '/ingredients/transactions?pageSize=100', ctx.tokens.admin);
    assert.deepEqual(new Set(all.body.data.transactions.map((t) => t.branchId)), new Set(KEYS.map((k) => B[k].id)));
  });

  test('admin ทุกสาขา: ยอดรวม = ผลรวม 3 สาขา', async () => {
    const r = (await req('GET', `/ingredients/${ingredientId}`, ctx.tokens.admin)).body.data;
    assert.equal(r.stocks.length, 3);
    const sum = r.stocks.reduce((s, x) => s + x.quantity, 0);
    assert.equal(Math.round(r.quantity * 1000), Math.round(sum * 1000));
  });
});

describe('เมนูหมดแยก 3 สาขา + Socket', () => {
  const sockets = [];
  const connect = (token, branchId) =>
    new Promise((resolve, reject) => {
      const s = ioClient(ctx.baseUrl, { auth: { token, branchId }, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });
  const record = (s) => {
    const got = [];
    for (const ev of ['order:created', 'order:updated', 'menu:updated']) s.on(ev, (p) => got.push([ev, p.order?.id ?? p.menu?.id, p.menu?.status]));
    return got;
  };
  after(() => sockets.forEach((s) => s.close()));
  const statusIn = async (token) => {
    const cat = (await req('GET', '/pos/catalog', token)).body.data;
    return cat.menus.find((m) => m.id === kaprao.id).status;
  };

  test('สาขา C ตั้งเมนูหมด: มีผลและแจ้งเฉพาะสาขา C + admin, ออเดอร์ใหม่ของ C แจ้งเฉพาะ C', async () => {
    const sock = {};
    for (const k of KEYS) sock[k] = record(await connect(B[k].kitchen, B.C.id)); // ส่ง branchId ปลอมมาก็ได้ห้องสาขาตัวเอง
    const adminAll = record(await connect(ctx.tokens.admin));

    const r = await req('PATCH', `/menus/${kaprao.id}/status`, B.C.cashier, { body: { status: 'sold_out' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await statusIn(B.C.cashier), 'sold_out');
    assert.equal(await statusIn(B.A.cashier), 'available');
    assert.equal(await statusIn(B.B.cashier), 'available');
    assert.equal((await req('POST', '/orders', B.C.cashier, { body: { items: [{ menuId: kaprao.id, quantity: 1 }] } })).status, 400);

    const back = await req('PATCH', `/menus/${kaprao.id}/status`, B.C.cashier, { body: { status: 'available' } });
    assert.equal(back.status, 200);
    const order = await newOrder(B.C.cashier);
    await new Promise((resolve) => setTimeout(resolve, 300));

    assert.deepEqual(sock.A, []);
    assert.deepEqual(sock.B, []);
    assert.deepEqual(sock.C, [
      ['menu:updated', kaprao.id, 'sold_out'],
      ['menu:updated', kaprao.id, 'available'],
      ['order:created', order.id, undefined],
    ]);
    assert.deepEqual(adminAll.map((e) => e[0]), ['menu:updated', 'menu:updated', 'order:created']);
  });
});

describe('Dashboard / รายงาน / ตั้งค่า 3 สาขา', () => {
  test('Dashboard ของพนักงานเป็นยอดสาขาตัวเอง, admin ทุกสาขามีครบ 3 สาขา', async () => {
    for (const [i, k] of KEYS.entries()) {
      const d = (await req('GET', '/dashboard/summary', B[k].cashier, { branch: B[others(k)[0]].id })).body.data;
      assert.equal(d.today.sales, 50 * (i + 1), k);
      assert.ok(d.recentOrders.every((o) => o.branchId === B[k].id), k);
    }
    const all = (await req('GET', '/dashboard/summary', ctx.tokens.admin)).body.data;
    assert.equal(all.today.sales, 300);
    assert.deepEqual(all.byBranch.map((b) => [b.branchId, b.sales]), KEYS.map((k, i) => [B[k].id, 50 * (i + 1)]));
  });

  test('รายงานทุกสาขา = ผลรวมรายสาขา', async () => {
    const [[{ today }]] = await ctx.pool.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today");
    const all = (await req('GET', `/reports/sales?from=${today}&to=${today}&branchId=all`, ctx.tokens.admin)).body.data;
    assert.equal(all.byBranch.length, 3);
    assert.equal(all.summary.netSales, all.byBranch.reduce((s, b) => s + b.netSales, 0));
    for (const k of KEYS) {
      const one = (await req('GET', `/reports/sales?from=${today}&to=${today}&branchId=${B[k].id}`, ctx.tokens.admin)).body.data;
      assert.equal(one.summary.netSales, all.byBranch.find((b) => b.branchId === B[k].id).netSales);
      assert.ok(one.orders.every((o) => o.branchId === B[k].id));
    }
  });

  test('ตั้งค่าของพนักงานเป็นของสาขาตัวเอง แม้ส่ง ?branchId= หรือ X-Branch-Id ของสาขาอื่น', async () => {
    for (const k of KEYS) {
      const o = B[others(k)[0]].id;
      const s = (await req('GET', `/settings?branchId=${o}`, B[k].cashier, { branch: o })).body.data;
      assert.equal(s.branchId, B[k].id);
      assert.equal(s.branchName, B[k].name);
    }
  });

  test('พนักงานแก้ข้อมูลสาขา/ผู้ใช้/รายงานไม่ได้ (403)', async () => {
    assert.equal((await req('PUT', `/branches/${B.B.id}`, B.A.cashier, { body: { name: 'x', isActive: true } })).status, 403);
    assert.equal((await req('GET', '/users', B.B.cashier)).status, 403);
    assert.equal((await req('GET', '/reports/sales', B.C.cashier)).status, 403);
  });
});
