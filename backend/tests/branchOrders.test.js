/**
 * Phase 9.2 — ออเดอร์แยกสาขา: เลขออเดอร์ต่อสาขา, บาร์โค้ดมีรหัสสาขา, พนักงานเห็น/แก้เฉพาะสาขาตัวเอง,
 * admin เห็นสาขาที่เลือก (X-Branch-Id) หรือทุกสาขา, Socket.IO ส่ง event เฉพาะห้องสาขา
 */
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { startServer, findMenu } = require('./helpers');

let ctx;
let kaprao;
let b2; // สาขาที่ 2
const tok = {}; // token พนักงานสาขา 2
let o1; // ออเดอร์สาขา 1 (cashier เดิม)
let o2; // ออเดอร์สาขา 2

const req = (method, path, role, { body, branch } = {}) =>
  ctx.request(method, path, {
    token: tok[role] ?? ctx.tokens[role],
    body,
    headers: branch ? { 'X-Branch-Id': String(branch) } : undefined,
  });

const code = (branchId, orderNo) => `${String(branchId).padStart(2, '0')}${orderNo}`;
const orderBody = (quantity = 1) => ({ items: [{ menuId: kaprao.id, quantity }] });

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');

  const br = await req('POST', '/branches', 'admin', { body: { name: 'สาขาบางแสน' } });
  assert.equal(br.status, 201, JSON.stringify(br.body));
  b2 = br.body.data;
  // Phase 9.3: สาขาใหม่ยังไม่มีวัตถุดิบ (เมนูหมด) — รับเข้าวัตถุดิบให้สาขา 2 เท่ากับสาขาแรกเพื่อทดสอบออเดอร์
  await ctx.pool.query(
    'INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) SELECT ?, ingredient_id, quantity FROM ingredient_stocks WHERE branch_id = 1',
    [b2.id]
  );
  await require('../src/services/menuAvailability.service').sync();

  for (const role of ['cashier', 'kitchen']) {
    const username = `b2.${role}`;
    const u = await req('POST', '/users', 'admin', {
      body: { username, password: 'password123', fullName: `${role} สาขา 2`, role, branchId: b2.id },
    });
    assert.equal(u.status, 201, JSON.stringify(u.body));
    const login = await ctx.request('POST', '/auth/login', { body: { username, password: 'password123' } });
    tok[`${role}2`] = login.body.data.token;
  }
});
after(async () => {
  await ctx?.close();
});

describe('สร้างออเดอร์ตามสาขา', () => {
  test('admin โหมด "ทุกสาขา" ขายไม่ได้ -> 400 ให้เลือกสาขา', async () => {
    const res = await req('POST', '/orders', 'admin', { body: orderBody() });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /เลือกสาขา/);
  });

  test('เลขออเดอร์นับแยกสาขา (เลขเดียวกันได้ระหว่างสาขา)', async () => {
    const r1 = await req('POST', '/orders', 'cashier', { body: orderBody(2) });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    o1 = r1.body.data;
    assert.equal(o1.branchId, 1);
    assert.equal(o1.branchName, 'สาขาหลัก');

    const r2 = await req('POST', '/orders', 'cashier2', { body: orderBody(1) });
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    o2 = r2.body.data;
    assert.equal(o2.branchId, b2.id);
    assert.equal(o2.orderNo, o1.orderNo); // ต่างสาขา เริ่ม 0001 ทั้งคู่
    assert.match(o2.orderNo, /-0001$/);
  });

  test('admin ขายในสาขาที่เลือก, พนักงานส่ง X-Branch-Id ของสาขาอื่นไม่มีผล', async () => {
    const a = await req('POST', '/orders', 'admin', { body: orderBody(), branch: b2.id });
    assert.equal(a.status, 201);
    assert.equal(a.body.data.branchId, b2.id);
    assert.match(a.body.data.orderNo, /-0002$/);

    const c = await req('POST', '/orders', 'cashier', { body: orderBody(), branch: b2.id });
    assert.equal(c.status, 201);
    assert.equal(c.body.data.branchId, 1);
    assert.match(c.body.data.orderNo, /-0002$/);
  });
});

describe('อ่านข้อมูลไม่รั่วข้ามสาขา', () => {
  test('รายการออเดอร์: พนักงานเห็นเฉพาะสาขาตัวเอง, admin ตามสาขาที่เลือก / ทุกสาขา', async () => {
    const ids = async (role, branch) => {
      const res = await req('GET', '/orders?pageSize=100', role, { branch });
      assert.equal(res.status, 200);
      return res.body.data.orders.map((o) => o.branchId);
    };
    assert.ok((await ids('cashier')).every((b) => b === 1));
    assert.ok((await ids('cashier2')).every((b) => b === b2.id));
    assert.equal((await ids('cashier2')).length, 2);
    assert.ok((await ids('admin', b2.id)).every((b) => b === b2.id));
    const all = await ids('admin');
    assert.ok(all.includes(1) && all.includes(b2.id));
  });

  test('คิวครัวแยกสาขา', async () => {
    const q = async (role, branch) => {
      const res = await req('GET', '/orders/kitchen', role, { branch });
      assert.equal(res.status, 200);
      return res.body.data.active.map((o) => o.id);
    };
    const k1 = await q('kitchen');
    const k2 = await q('kitchen2');
    assert.ok(k1.includes(o1.id) && !k1.includes(o2.id));
    assert.ok(k2.includes(o2.id) && !k2.includes(o1.id));
    const adminAll = await q('admin');
    assert.ok(adminAll.includes(o1.id) && adminAll.includes(o2.id));
  });

  test('ดูออเดอร์/ใบเสร็จของสาขาอื่น -> 404', async () => {
    assert.equal((await req('GET', `/orders/${o1.id}`, 'cashier2')).status, 404);
    assert.equal((await req('GET', `/orders/${o2.id}`, 'kitchen')).status, 404);
    assert.equal((await req('GET', `/orders/${o2.id}`, 'cashier2')).status, 200);
    assert.equal((await req('GET', `/orders/${o2.id}`, 'admin', { branch: 1 })).status, 404);
    assert.equal((await req('GET', `/orders/${o2.id}`, 'admin')).status, 200);
    assert.equal((await req('GET', `/orders/${o1.id}/receipt`, 'cashier2')).status, 404);
  });
});

describe('บาร์โค้ดกล่อง (GET /orders/lookup)', () => {
  const lookup = (code, role, branch) =>
    req('GET', `/orders/lookup?code=${encodeURIComponent(code)}`, role, { branch });

  test('รหัสใหม่ <สาขา 2 หลัก><เลขออเดอร์>-<กล่อง> ระบุออเดอร์ได้แม้เลขซ้ำ', async () => {
    const a = await lookup(`${code(b2.id, o2.orderNo)}-1`, 'admin');
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(a.body.data.order.id, o2.id);
    assert.equal(a.body.data.box, 1);

    const b = await lookup(`${code(1, o1.orderNo)}-2`, 'cashier');
    assert.equal(b.body.data.order.id, o1.id);
    assert.equal(b.body.data.boxes, 2);
  });

  test('parseBoxCode: สาขา 2 หลักติดวันที่, สาขา id ≥ 100 ใช้ขีด, รหัสเดิมไม่มีสาขา', () => {
    const { parseBoxCode } = require('../src/services/order.service');
    assert.deepEqual(parseBoxCode('0220261128-0001-3'), { branchId: 2, orderNo: '20261128-0001', box: 3 });
    assert.deepEqual(parseBoxCode('123-20261128-0001'), { branchId: 123, orderNo: '20261128-0001', box: null });
    assert.deepEqual(parseBoxCode('20261128-0001-2'), { branchId: null, orderNo: '20261128-0001', box: 2 });
    assert.equal(parseBoxCode('220261128-0001'), null);
  });

  test('สแกนบาร์โค้ดของสาขาอื่น -> 404', async () => {
    assert.equal((await lookup(`${code(1, o1.orderNo)}-1`, 'cashier2')).status, 404);
    assert.equal((await lookup(`${code(b2.id, o2.orderNo)}-1`, 'cashier')).status, 404);
    assert.equal((await lookup(`${code(1, o1.orderNo)}`, 'admin', b2.id)).status, 404);
  });

  test('รหัสแบบเดิม (ไม่มีสาขา) ค้นในสาขาที่ทำงานอยู่ — admin ทุกสาขาเจอเลขซ้ำ -> 409', async () => {
    const c1 = await lookup(o1.orderNo, 'cashier');
    assert.equal(c1.body.data.order.id, o1.id);
    const c2 = await lookup(`${o2.orderNo}-1`, 'cashier2');
    assert.equal(c2.body.data.order.id, o2.id);
    const adminPicked = await lookup(o2.orderNo, 'admin', b2.id);
    assert.equal(adminPicked.body.data.order.id, o2.id);
    assert.equal((await lookup(o1.orderNo, 'admin')).status, 409);
  });
});

describe('เปลี่ยนสถานะ/ชำระเงินข้ามสาขาไม่ได้', () => {
  test('ครัว/แคชเชียร์สาขาอื่น -> 404 และสถานะไม่เปลี่ยน', async () => {
    const r = await req('PATCH', `/orders/${o1.id}/status`, 'kitchen2', { body: { status: 'preparing' } });
    assert.equal(r.status, 404);
    const c = await req('PATCH', `/orders/${o1.id}/status`, 'cashier2', { body: { status: 'cancelled' } });
    assert.equal(c.status, 404);
    const a = await req('PATCH', `/orders/${o1.id}/status`, 'admin', { body: { status: 'cancelled' }, branch: b2.id });
    assert.equal(a.status, 404);
    const now = await req('GET', `/orders/${o1.id}`, 'cashier');
    assert.equal(now.body.data.status, 'pending');
  });

  test('ชำระเงินออเดอร์สาขาอื่น -> 404, สาขาตัวเองได้', async () => {
    const body = { method: 'promptpay' };
    assert.equal((await req('POST', `/orders/${o1.id}/payment`, 'cashier2', { body })).status, 404);
    const now = await req('GET', `/orders/${o1.id}`, 'cashier');
    assert.equal(now.body.data.paymentStatus, 'unpaid');
    const ok = await req('POST', `/orders/${o2.id}/payment`, 'cashier2', { body });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });

  test('ครัวสาขาตัวเองเปลี่ยนสถานะได้', async () => {
    const r = await req('PATCH', `/orders/${o2.id}/status`, 'kitchen2', { body: { status: 'preparing' } });
    assert.equal(r.status, 200);
  });
});

describe('สาขาที่มีออเดอร์ลบไม่ได้', () => {
  test('ลบสาขา 2 (ไม่มีพนักงานแล้ว) แต่มีออเดอร์ -> 409', async () => {
    const users = await req('GET', '/users', 'admin');
    for (const u of users.body.data.filter((x) => x.branchId === b2.id)) {
      await req('PUT', `/users/${u.id}`, 'admin', {
        body: { fullName: u.fullName, role: u.role, branchId: 1, isActive: true },
      });
    }
    const del = await req('DELETE', `/branches/${b2.id}`, 'admin');
    assert.equal(del.status, 409);
    assert.match(del.body.message, /ออเดอร์/);
    // คืนพนักงานกลับสาขา 2 สำหรับชุดทดสอบ socket
    for (const u of users.body.data.filter((x) => x.branchId === b2.id)) {
      await req('PUT', `/users/${u.id}`, 'admin', {
        body: { fullName: u.fullName, role: u.role, branchId: b2.id, isActive: true },
      });
    }
  });
});

describe('Socket.IO แยกห้องสาขา', () => {
  const sockets = [];
  const connect = (token, branchId) =>
    new Promise((resolve, reject) => {
      const s = ioClient(ctx.baseUrl, { auth: { token, branchId }, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });
  /** เก็บ event order:* ที่ได้รับ */
  const record = (s) => {
    const got = [];
    s.on('order:created', ({ order }) => got.push(['created', order.id]));
    s.on('order:updated', ({ order }) => got.push(['updated', order.id]));
    return got;
  };
  after(() => sockets.forEach((s) => s.close()));

  test('ออเดอร์สาขา 2 ไปถึงเฉพาะสาขา 2 + admin (ทุกสาขา/เลือกสาขา 2)', async () => {
    const k1 = record(await connect(ctx.tokens.kitchen));
    const k2 = record(await connect(tok.kitchen2));
    const k1Spoof = record(await connect(ctx.tokens.kitchen, b2.id)); // พนักงานส่ง branchId มาเองไม่มีผล
    const adminAll = record(await connect(ctx.tokens.admin));
    const adminB2 = record(await connect(ctx.tokens.admin, b2.id));
    const adminB1 = record(await connect(ctx.tokens.admin, 1));

    const r = await req('POST', '/orders', 'cashier2', { body: orderBody() });
    assert.equal(r.status, 201);
    const id = r.body.data.id;
    await req('PATCH', `/orders/${id}/status`, 'kitchen2', { body: { status: 'preparing' } });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const expected = [
      ['created', id],
      ['updated', id],
    ];
    assert.deepEqual(k2, expected);
    assert.deepEqual(adminAll, expected);
    assert.deepEqual(adminB2, expected);
    assert.deepEqual(k1, []);
    assert.deepEqual(k1Spoof, []);
    assert.deepEqual(adminB1, []);
  });
});
