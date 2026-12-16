const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

let ctx;
before(async () => {
  ctx = await startServer();
});
after(async () => {
  await ctx?.close();
});

const asAdmin = (method, path, body, headers) => ctx.request(method, path, { token: ctx.tokens.admin, body, headers });
const me = async (role, headers) => (await ctx.request('GET', '/auth/me', { token: ctx.tokens[role], headers })).body.data;

describe('สาขา (Phase 9.1)', () => {
  let branch2;

  test('ข้อมูลเดิมเป็นของ "สาขาหลัก" — พนักงานผูกสาขา, admin ไม่ผูก (เห็นทุกสาขา)', async () => {
    const res = await ctx.request('GET', '/branches', { token: ctx.tokens.cashier });
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.map((b) => [b.id, b.name]),
      [[1, 'สาขาหลัก']]
    );
    assert.equal(res.body.data[0].userCount, 2);

    const admin = await me('admin');
    assert.equal(admin.branchId, null);
    // มีสาขาที่เปิดใช้งานสาขาเดียว -> admin ทำงานในสาขานั้นอัตโนมัติ (Topbar ไม่มีตัวเลือกสาขา)
    assert.equal(admin.currentBranchId, 1);
    assert.equal((await me('admin', { 'X-Branch-Id': '999' })).currentBranchId, 1);
  });

  test('มีสาขาเดียว: admin ขายได้โดยไม่ต้องเลือกสาขา', async () => {
    const menus = await asAdmin('GET', '/pos/catalog');
    const menu = menus.body.data.menus.find((m) => m.status === 'available');
    const res = await asAdmin('POST', '/orders', { items: [{ menuId: menu.id, quantity: 1 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.branchId, 1);
    for (const role of ['cashier', 'kitchen']) {
      const u = await me(role);
      assert.equal(u.branchId, 1);
      assert.equal(u.branchName, 'สาขาหลัก');
      assert.equal(u.currentBranchId, 1);
    }
  });

  test('เฉพาะ admin เพิ่ม/แก้/ลบสาขาได้', async () => {
    for (const role of ['cashier', 'kitchen']) {
      const res = await ctx.request('POST', '/branches', { token: ctx.tokens[role], body: { name: 'สาขาแอบเพิ่ม' } });
      assert.equal(res.status, 403);
    }
  });

  test('เพิ่มสาขา + ตรวจข้อมูล', async () => {
    assert.equal((await asAdmin('POST', '/branches', { name: '' })).status, 400);
    assert.equal((await asAdmin('POST', '/branches', { name: 'ก'.repeat(101) })).status, 400);

    const res = await asAdmin('POST', '/branches', { name: 'สาขาบางแสน', address: 'ชลบุรี', phone: '038000000' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    branch2 = res.body.data;
    assert.equal(branch2.isActive, true);
    assert.equal(branch2.userCount, 0);

    assert.equal((await asAdmin('POST', '/branches', { name: 'สาขาบางแสน' })).status, 409);
    assert.equal((await asAdmin('PUT', '/branches/1', { name: 'สาขาบางแสน' })).status, 409);
  });

  test('พนักงานต้องเลือกสาขา, admin ถูกเก็บเป็นไม่ผูกสาขา', async () => {
    const base = { password: 'password123', fullName: 'พนักงานสาขา 2', role: 'cashier' };
    assert.equal((await asAdmin('POST', '/users', { ...base, username: 'nobranch' })).status, 400);
    assert.equal((await asAdmin('POST', '/users', { ...base, username: 'badbranch', branchId: 999 })).status, 400);

    const staff = await asAdmin('POST', '/users', { ...base, username: 'bangsaen.cashier', branchId: branch2.id });
    assert.equal(staff.status, 201, JSON.stringify(staff.body));
    assert.equal(staff.body.data.branchId, branch2.id);
    assert.equal(staff.body.data.branchName, 'สาขาบางแสน');

    const boss = await asAdmin('POST', '/users', {
      ...base,
      username: 'owner2',
      fullName: 'เจ้าของร้าน',
      role: 'admin',
      branchId: branch2.id,
    });
    assert.equal(boss.status, 201);
    assert.equal(boss.body.data.branchId, null);
  });

  test('admin เลือกสาขาที่ทำงานผ่าน header X-Branch-Id — พนักงานเปลี่ยนสาขาเองไม่ได้', async () => {
    assert.equal((await me('admin', { 'X-Branch-Id': String(branch2.id) })).currentBranchId, branch2.id);
    assert.equal((await me('admin', { 'X-Branch-Id': '999' })).currentBranchId, null); // ไม่พบ = ทุกสาขา
    assert.equal((await me('admin', { 'X-Branch-Id': 'abc' })).currentBranchId, null);
    assert.equal((await me('cashier', { 'X-Branch-Id': String(branch2.id) })).currentBranchId, 1);
  });

  test('ปิด/ลบสาขาที่ยังมีพนักงานไม่ได้ และย้ายพนักงานเข้าสาขาที่ปิดอยู่ไม่ได้', async () => {
    const off = await asAdmin('PUT', `/branches/${branch2.id}`, { name: 'สาขาบางแสน', isActive: false });
    assert.equal(off.status, 409);
    assert.equal((await asAdmin('DELETE', `/branches/${branch2.id}`)).status, 409);

    // ย้ายพนักงานกลับสาขาหลัก แล้วจึงปิดสาขาได้
    const list = await asAdmin('GET', '/users');
    const staff = list.body.data.find((u) => u.username === 'bangsaen.cashier');
    const move = await asAdmin('PUT', `/users/${staff.id}`, { fullName: staff.fullName, role: 'cashier', branchId: 1, isActive: true });
    assert.equal(move.status, 200);
    assert.equal(move.body.data.branchName, 'สาขาหลัก');

    const closed = await asAdmin('PUT', `/branches/${branch2.id}`, { name: 'สาขาบางแสน', isActive: false });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.data.isActive, false);

    const back = await asAdmin('PUT', `/users/${staff.id}`, {
      fullName: staff.fullName,
      role: 'cashier',
      branchId: branch2.id,
      isActive: true,
    });
    assert.equal(back.status, 400);

    // สาขาที่ปิดแสดงเฉพาะเมื่อ admin ขอ และไม่ถูกเลือกเป็นสาขาที่ทำงาน
    const active = await asAdmin('GET', '/branches');
    assert.ok(!active.body.data.some((b) => b.id === branch2.id));
    const all = await asAdmin('GET', '/branches?includeInactive=1');
    assert.ok(all.body.data.some((b) => b.id === branch2.id));
    // เลือกสาขาที่ปิดอยู่ = ไม่ได้เลือก -> เหลือสาขาที่เปิดสาขาเดียว จึงใช้สาขาหลัก
    assert.equal((await me('admin', { 'X-Branch-Id': String(branch2.id) })).currentBranchId, 1);
  });

  test('ต้องเหลือสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา', async () => {
    const res = await asAdmin('PUT', '/branches/1', { name: 'สาขาหลัก', isActive: false });
    assert.equal(res.status, 409);
    assert.equal((await asAdmin('DELETE', '/branches/1')).status, 409);
  });

  test('ลบสาขาที่ไม่มีพนักงาน', async () => {
    const res = await asAdmin('DELETE', `/branches/${branch2.id}`);
    assert.equal(res.status, 200);
    assert.equal((await asAdmin('DELETE', `/branches/${branch2.id}`)).status, 404);
  });
});
