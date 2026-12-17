/**
 * Phase 9.4 — ตั้งค่าต่อสาขา: PromptPay / VAT / ที่อยู่ / เบอร์ของสาขาทับค่าของร้าน (ว่าง = ใช้ค่าของร้าน),
 * VAT ตอนชำระและหัวใบเสร็จใช้ค่าของสาขาของออเดอร์
 */
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, findMenu } = require('./helpers');

let ctx;
let kaprao; // 50 บาท
let b2;
const tok = {};

const req = (method, path, role, { body, branch } = {}) =>
  ctx.request(method, path, {
    token: tok[role] ?? ctx.tokens[role],
    body,
    headers: branch ? { 'X-Branch-Id': String(branch) } : undefined,
  });

const branchBody = (patch = {}) => ({ name: b2.name, address: b2.address, phone: b2.phone, isActive: true, ...patch });

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');

  const br = await req('POST', '/branches', 'admin', {
    body: { name: 'สาขาศรีราชา', address: '9 ถนนสุขุมวิท ศรีราชา', phone: '038-111-222', promptpayId: '089-999-9999', vatEnabled: true, vatRate: 10 },
  });
  assert.equal(br.status, 201, JSON.stringify(br.body));
  b2 = br.body.data;

  const u = await req('POST', '/users', 'admin', {
    body: { username: 'cs.b2', password: 'password123', fullName: 'แคชเชียร์ศรีราชา', role: 'cashier', branchId: b2.id },
  });
  assert.equal(u.status, 201, JSON.stringify(u.body));
  tok.cashier2 = (await ctx.request('POST', '/auth/login', { body: { username: 'cs.b2', password: 'password123' } })).body.data.token;

  // สาขาใหม่ยังไม่มีวัตถุดิบ (Phase 9.3) — ให้ยอดเท่าสาขาแรกเพื่อขายได้
  await ctx.pool.query(
    'INSERT INTO ingredient_stocks (branch_id, ingredient_id, quantity) SELECT ?, ingredient_id, quantity FROM ingredient_stocks WHERE branch_id = 1',
    [b2.id]
  );
  await require('../src/services/menuAvailability.service').sync();
});
after(async () => {
  await ctx?.close();
});

describe('ค่าเฉพาะสาขา', () => {
  test('สร้างสาขาพร้อม PromptPay (ตัดขีด) และ VAT ของสาขา', () => {
    assert.equal(b2.promptpayId, '0899999999');
    assert.equal(b2.vatEnabled, true);
    assert.equal(b2.vatRate, 10);
  });

  test('ข้อมูลไม่ถูกต้อง -> 400', async () => {
    assert.equal((await req('PUT', `/branches/${b2.id}`, 'admin', { body: branchBody({ promptpayId: '1234' }) })).status, 400);
    assert.equal((await req('PUT', `/branches/${b2.id}`, 'admin', { body: branchBody({ vatRate: 0 }) })).status, 400);
    assert.equal((await req('PUT', `/branches/${b2.id}`, 'admin', { body: branchBody({ vatRate: 31 }) })).status, 400);
  });

  test('แคชเชียร์สาขา 2 ได้ค่าของสาขา, สาขาแรกได้ค่าของร้าน', async () => {
    const s2 = (await req('GET', '/settings', 'cashier2')).body.data;
    assert.equal(s2.promptpayId, '0899999999');
    assert.equal(s2.vatEnabled, true);
    assert.equal(s2.vatRate, 10);
    assert.equal(s2.shopAddress, '9 ถนนสุขุมวิท ศรีราชา');
    assert.equal(s2.shopPhone, '038-111-222');
    assert.equal(s2.branchName, 'สาขาศรีราชา');

    const shop = (await req('GET', '/settings?scope=shop', 'admin')).body.data;
    const s1 = (await req('GET', '/settings', 'cashier')).body.data;
    assert.equal(s1.promptpayId, shop.promptpayId);
    assert.equal(s1.vatEnabled, false);
    assert.equal(s1.shopAddress, shop.shopAddress); // สาขาแรกไม่มีที่อยู่ = ใช้ของร้าน
    assert.equal(s1.branchId, 1);
  });

  test('admin ขอค่าของสาขาที่ระบุได้ แต่พนักงานได้สาขาตัวเองเสมอ', async () => {
    const a = (await req('GET', `/settings?branchId=${b2.id}`, 'admin')).body.data;
    assert.equal(a.vatRate, 10);
    const c = (await req('GET', `/settings?branchId=${b2.id}`, 'cashier')).body.data;
    assert.equal(c.vatEnabled, false);
    assert.equal(c.branchId, 1);
    const shop = (await req('GET', '/settings?scope=shop', 'admin')).body.data;
    assert.equal(shop.branchId, undefined);
    assert.equal(shop.vatEnabled, false);
  });
});

describe('ชำระเงินและใบเสร็จตามสาขา', () => {
  test('ออเดอร์สาขา 2 คิด VAT 10% ของสาขา, ใบเสร็จใช้หัวของสาขา', async () => {
    const order = (await req('POST', '/orders', 'cashier2', { body: { items: [{ menuId: kaprao.id, quantity: 2 }] } })).body.data;
    const pay = await req('POST', `/orders/${order.id}/payment`, 'cashier2', { body: { method: 'cash', receivedAmount: 200 } });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.equal(pay.body.data.vatRate, 10);
    assert.equal(pay.body.data.vatAmount, 10);
    assert.equal(pay.body.data.total, 110);

    const receipt = (await req('GET', `/orders/${order.id}/receipt`, 'cashier2')).body.data;
    assert.equal(receipt.shop.branchName, 'สาขาศรีราชา');
    assert.equal(receipt.shop.shopAddress, '9 ถนนสุขุมวิท ศรีราชา');
    assert.equal(receipt.shop.promptpayId, '0899999999');
  });

  test('ออเดอร์สาขาแรกไม่มี VAT (ค่าของร้าน)', async () => {
    const order = (await req('POST', '/orders', 'cashier', { body: { items: [{ menuId: kaprao.id, quantity: 2 }] } })).body.data;
    const pay = await req('POST', `/orders/${order.id}/payment`, 'cashier', { body: { method: 'cash', receivedAmount: 100 } });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.equal(pay.body.data.vatRate, 0);
    assert.equal(pay.body.data.total, 100);
  });

  test('admin โหมดทุกสาขาชำระออเดอร์สาขา 2 -> ใช้ VAT ของสาขา 2', async () => {
    const order = (await req('POST', '/orders', 'cashier2', { body: { items: [{ menuId: kaprao.id, quantity: 1 }] } })).body.data;
    const pay = await req('POST', `/orders/${order.id}/payment`, 'admin', { body: { method: 'cash', receivedAmount: 100 } });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.equal(pay.body.data.vatRate, 10);
    assert.equal(pay.body.data.total, 55);
  });

  test('ล้างค่าเฉพาะสาขา (ว่าง) -> กลับไปใช้ค่าของร้าน; ใบเสร็จเก่าไม่เปลี่ยน', async () => {
    const res = await req('PUT', `/branches/${b2.id}`, 'admin', { body: branchBody({ promptpayId: '', vatEnabled: null, vatRate: '' }) });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.promptpayId, null);
    assert.equal(res.body.data.vatEnabled, null);
    assert.equal(res.body.data.vatRate, null);

    const s2 = (await req('GET', '/settings', 'cashier2')).body.data;
    const shop = (await req('GET', '/settings?scope=shop', 'admin')).body.data;
    assert.equal(s2.vatEnabled, shop.vatEnabled);
    assert.equal(s2.promptpayId, shop.promptpayId);

    const [[old]] = await ctx.pool.query('SELECT vat_rate FROM orders WHERE branch_id = ? AND payment_status = ? ORDER BY id LIMIT 1', [
      b2.id,
      'paid',
    ]);
    assert.equal(old.vat_rate, 10);
  });

  test('ปิด VAT เฉพาะสาขา ทั้งที่ร้านเปิด VAT', async () => {
    const shop = (await req('GET', '/settings?scope=shop', 'admin')).body.data;
    assert.equal((await req('PUT', '/settings', 'admin', { body: { ...shop, vatEnabled: true, vatRate: 7 } })).status, 200);
    assert.equal((await req('PUT', `/branches/${b2.id}`, 'admin', { body: branchBody({ vatEnabled: false }) })).status, 200);
    assert.equal((await req('GET', '/settings', 'cashier2')).body.data.vatEnabled, false);
    assert.equal((await req('GET', '/settings', 'cashier')).body.data.vatEnabled, true);
    await req('PUT', '/settings', 'admin', { body: { ...shop, vatEnabled: false } });
  });
});
