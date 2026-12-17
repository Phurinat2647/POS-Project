/**
 * Phase 9.3 — สต็อกวัตถุดิบแยกสาขา: ยอดคงเหลือ/ประวัติต่อสาขา, ตัด/คืนสต็อกจากคลังของสาขาที่ขาย,
 * เมนูหมด (อัตโนมัติ/ตั้งเอง) แยกสาขา, admin โหมดทุกสาขาเห็นยอดรวม + รายสาขา แต่ทำรายการสต็อกไม่ได้
 */
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, findMenu } = require('./helpers');

let ctx;
let kaprao; // ข้าวกะเพราหมูสับ (มีสูตร)
let recipe; // [{ ingredient_id, quantity }]
let b2;
const tok = {};

const req = (method, path, role, { body, branch } = {}) =>
  ctx.request(method, path, {
    token: tok[role] ?? ctx.tokens[role],
    body,
    headers: branch ? { 'X-Branch-Id': String(branch) } : undefined,
  });

const stockIn = async (branchId, ingredientId) => {
  const [[row]] = await ctx.pool.query('SELECT quantity FROM ingredient_stocks WHERE branch_id = ? AND ingredient_id = ?', [
    branchId,
    ingredientId,
  ]);
  return row ? row.quantity : 0;
};
const menuIn = async (role, menuId, branch) => (await req('GET', `/menus/${menuId}`, role, { branch })).body.data;

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');
  [recipe] = await ctx.pool.query('SELECT ingredient_id, quantity FROM menu_ingredients WHERE menu_id = ? ORDER BY ingredient_id', [
    kaprao.id,
  ]);
  assert.ok(recipe.length > 0);

  const br = await req('POST', '/branches', 'admin', { body: { name: 'สาขาสต็อกทดสอบ' } });
  assert.equal(br.status, 201, JSON.stringify(br.body));
  b2 = br.body.data;
  for (const role of ['cashier', 'kitchen']) {
    const username = `st2.${role}`;
    const u = await req('POST', '/users', 'admin', {
      body: { username, password: 'password123', fullName: `${role} สต็อก 2`, role, branchId: b2.id },
    });
    assert.equal(u.status, 201, JSON.stringify(u.body));
    const login = await ctx.request('POST', '/auth/login', { body: { username, password: 'password123' } });
    tok[`${role}2`] = login.body.data.token;
  }
});
after(async () => {
  await ctx?.close();
});

describe('สาขาใหม่: ยังไม่มีวัตถุดิบ', () => {
  test('ยอดของสาขาใหม่เป็น 0 ขณะที่สาขาแรกยังมีของ', async () => {
    const ing2 = await req('GET', '/ingredients', 'kitchen2');
    assert.equal(ing2.status, 200);
    assert.ok(ing2.body.data.length > 0);
    assert.ok(ing2.body.data.every((i) => i.quantity === 0));
    const ing1 = await req('GET', '/ingredients', 'kitchen');
    assert.ok(ing1.body.data.some((i) => i.quantity > 0));
  });

  test('เมนูที่มีสูตรหมดอัตโนมัติเฉพาะสาขาใหม่', async () => {
    const m2 = await menuIn('cashier2', kaprao.id);
    assert.equal(m2.status, 'sold_out');
    assert.equal(m2.autoSoldOut, true);
    assert.equal((await menuIn('cashier', kaprao.id)).status, 'available');

    const cat = await req('GET', '/pos/catalog', 'cashier2');
    assert.equal(cat.body.data.menus.find((m) => m.id === kaprao.id).status, 'sold_out');
  });

  test('สั่งเมนูที่หมดในสาขาใหม่ -> 400 แต่สาขาแรกสั่งได้', async () => {
    const body = { items: [{ menuId: kaprao.id, quantity: 1 }] };
    const r2 = await req('POST', '/orders', 'cashier2', { body });
    assert.equal(r2.status, 400);
    assert.match(r2.body.message, /หมดแล้ว/);
    const r1 = await req('POST', '/orders', 'cashier', { body });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
  });

  test('admin ทุกสาขา: เมนูไม่ถือว่าหมด (ยังขายได้บางสาขา) และบอกว่าหมดที่สาขาไหน', async () => {
    // มี 2 สาขาที่เปิดใช้งาน admin ไม่ส่ง X-Branch-Id = ทุกสาขา
    const m = await menuIn('admin', kaprao.id);
    assert.equal(m.status, 'available');
    assert.deepEqual(
      m.soldOutBranches.map((b) => [b.branchId, b.auto]),
      [[b2.id, true]]
    );
  });
});

describe('รับเข้า / ตัด / คืนสต็อกแยกสาขา', () => {
  test('admin ทุกสาขาทำรายการสต็อกไม่ได้ -> 400', async () => {
    const res = await req('POST', `/ingredients/${recipe[0].ingredient_id}/transactions`, 'admin', {
      body: { type: 'in', quantity: 1 },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /เลือกสาขา/);
  });

  test('ครัวสาขา 2 รับเข้าครบสูตร -> ยอดเพิ่มเฉพาะสาขา 2 และเมนูเปิดขายเองเฉพาะสาขา 2', async () => {
    const before1 = await stockIn(1, recipe[0].ingredient_id);
    for (const r of recipe) {
      const res = await req('POST', `/ingredients/${r.ingredient_id}/transactions`, 'kitchen2', {
        body: { type: 'in', quantity: Math.round(r.quantity * 3 * 1000) / 1000, note: 'รับเข้าสาขา 2' },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.data.transaction.branchId, b2.id);
    }
    assert.equal(await stockIn(1, recipe[0].ingredient_id), before1);
    assert.equal(await stockIn(b2.id, recipe[0].ingredient_id), Math.round(recipe[0].quantity * 3 * 1000) / 1000);

    const m2 = await menuIn('cashier2', kaprao.id);
    assert.equal(m2.status, 'available');
    assert.equal(m2.autoSoldOut, false);
  });

  test('admin เลือกสาขา 2 รับเข้าได้ (X-Branch-Id)', async () => {
    const id = recipe[0].ingredient_id;
    const before2 = await stockIn(b2.id, id);
    const res = await req('POST', `/ingredients/${id}/transactions`, 'admin', { branch: b2.id, body: { type: 'in', quantity: 1 } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(await stockIn(b2.id, id), Math.round((before2 + 1) * 1000) / 1000);
    // คืนยอดเดิม (ปรับยอด)
    const adj = await req('POST', `/ingredients/${id}/transactions`, 'admin', { branch: b2.id, body: { type: 'adjust', newBalance: before2 } });
    assert.equal(adj.status, 201);
  });

  test('ขายในสาขา 2 ตัดจากคลังสาขา 2 เท่านั้น, ยกเลิกแล้วคืนเข้าสาขา 2', async () => {
    const ids = recipe.map((r) => r.ingredient_id);
    const s1 = await Promise.all(ids.map((id) => stockIn(1, id)));
    const s2 = await Promise.all(ids.map((id) => stockIn(b2.id, id)));

    const res = await req('POST', '/orders', 'cashier2', { body: { items: [{ menuId: kaprao.id, quantity: 1 }] } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const order = res.body.data.order ?? res.body.data;
    for (const [i, id] of ids.entries()) {
      assert.equal(await stockIn(1, id), s1[i], 'สาขาแรกต้องไม่ถูกตัด');
      assert.equal(await stockIn(b2.id, id), Math.round((s2[i] - recipe[i].quantity) * 1000) / 1000);
    }
    const [txs] = await ctx.pool.query('SELECT DISTINCT branch_id FROM inventory_transactions WHERE order_id = ?', [order.id]);
    assert.deepEqual(txs.map((t) => t.branch_id), [b2.id]);

    const cancel = await req('PATCH', `/orders/${order.id}/status`, 'cashier2', { body: { status: 'cancelled' } });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    for (const [i, id] of ids.entries()) {
      assert.equal(await stockIn(b2.id, id), s2[i]);
      assert.equal(await stockIn(1, id), s1[i]);
    }
  });

  test('วัตถุดิบสาขา 2 ไม่พอ -> 409 ทั้งใบ แม้สาขาแรกมีพอ', async () => {
    const res = await req('POST', '/orders', 'cashier2', { body: { items: [{ menuId: kaprao.id, quantity: 50 }] } });
    assert.equal(res.status, 409);
    assert.ok(Array.isArray(res.body.details));
  });
});

describe('การมองเห็นคลังและประวัติ', () => {
  test('ประวัติสต็อก: ครัวสาขา 2 เห็นเฉพาะสาขา 2, admin ทุกสาขาเห็นทั้งหมดพร้อมชื่อสาขา', async () => {
    const t2 = await req('GET', '/ingredients/transactions?pageSize=100', 'kitchen2');
    assert.equal(t2.status, 200, JSON.stringify(t2.body));
    assert.ok(t2.body.data.transactions.length > 0);
    assert.ok(t2.body.data.transactions.every((t) => t.branchId === b2.id));
    const t1 = await req('GET', '/ingredients/transactions?pageSize=100', 'kitchen');
    assert.ok(t1.body.data.transactions.every((t) => t.branchId === 1));
    const all = await req('GET', '/ingredients/transactions?pageSize=100', 'admin');
    const branches = new Set(all.body.data.transactions.map((t) => t.branchId));
    assert.ok(branches.has(1) && branches.has(b2.id));
    assert.ok(all.body.data.transactions.every((t) => t.branchName));
  });

  test('admin ทุกสาขา: ยอดรวม = ผลรวมรายสาขา', async () => {
    const res = await req('GET', '/ingredients', 'admin');
    const id = recipe[0].ingredient_id;
    const item = res.body.data.find((i) => i.id === id);
    assert.equal(item.stocks.length, 2);
    const sum = item.stocks.reduce((s, b) => s + b.quantity, 0);
    assert.equal(item.quantity, Math.round(sum * 1000) / 1000);
    assert.equal(item.stocks.find((b) => b.branchId === b2.id).quantity, await stockIn(b2.id, id));
  });

  test('เพิ่มวัตถุดิบพร้อมยอดเริ่มต้น: เข้าคลังสาขาที่ทำงาน, admin ทุกสาขาใส่ยอดเริ่มต้นไม่ได้', async () => {
    const bad = await req('POST', '/ingredients', 'admin', { body: { name: 'พริกแห้งทดสอบ', unit: 'กิโลกรัม', quantity: 2 } });
    assert.equal(bad.status, 400);
    const zero = await req('POST', '/ingredients', 'admin', { body: { name: 'พริกแห้งทดสอบ', unit: 'กิโลกรัม', quantity: 0 } });
    assert.equal(zero.status, 201, JSON.stringify(zero.body));
    const ok = await req('POST', '/ingredients', 'admin', { branch: b2.id, body: { name: 'กระเทียมทดสอบ', unit: 'กิโลกรัม', quantity: 2 } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(await stockIn(b2.id, ok.body.data.id), 2);
    assert.equal(await stockIn(1, ok.body.data.id), 0);
  });
});

describe('ตั้งเมนูหมดเองแยกสาขา', () => {
  test('cashier สาขา 2 ตั้งหมด -> หมดเฉพาะสาขา 2', async () => {
    const res = await req('PATCH', `/menus/${kaprao.id}/status`, 'cashier2', { body: { status: 'sold_out' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.status, 'sold_out');
    assert.equal(res.body.data.autoSoldOut, false);
    assert.equal((await menuIn('cashier', kaprao.id)).status, 'available');
    const back = await req('PATCH', `/menus/${kaprao.id}/status`, 'cashier2', { body: { status: 'available' } });
    assert.equal(back.status, 200, JSON.stringify(back.body));
  });

  test('admin ทุกสาขาตั้งสถานะเมนูไม่ได้ -> 400', async () => {
    const res = await req('PATCH', `/menus/${kaprao.id}/status`, 'admin', { body: { status: 'sold_out' } });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /เลือกสาขา/);
  });

  test('แก้ข้อมูลเมนูในโหมดทุกสาขาไม่เปลี่ยนสถานะของสาขาใด', async () => {
    await req('PATCH', `/menus/${kaprao.id}/status`, 'cashier2', { body: { status: 'sold_out' } });
    const m = await menuIn('admin', kaprao.id);
    const res = await req('PUT', `/menus/${kaprao.id}`, 'admin', {
      body: { categoryId: m.categoryId, name: m.name, nameEn: m.nameEn, description: m.description, price: m.price, status: 'available' },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await menuIn('cashier2', kaprao.id)).status, 'sold_out');
    assert.equal((await menuIn('cashier', kaprao.id)).status, 'available');
    await req('PATCH', `/menus/${kaprao.id}/status`, 'cashier2', { body: { status: 'available' } });
  });
});

describe('ลบสาขา', () => {
  test('สาขาที่มีประวัติสต็อก (ไม่มีพนักงาน/ออเดอร์) ลบไม่ได้ -> 409', async () => {
    const br = await req('POST', '/branches', 'admin', { body: { name: 'สาขาลบทดสอบ' } });
    const id = br.body.data.id;
    const tx = await req('POST', `/ingredients/${recipe[0].ingredient_id}/transactions`, 'admin', {
      branch: id,
      body: { type: 'in', quantity: 1 },
    });
    assert.equal(tx.status, 201, JSON.stringify(tx.body));
    const del = await req('DELETE', `/branches/${id}`, 'admin');
    assert.equal(del.status, 409);
    assert.match(del.body.message, /สต็อก/);
  });

  test('ไม่มีวัตถุดิบติดลบทุกสาขา', async () => {
    const [[{ n }]] = await ctx.pool.query('SELECT COUNT(*) AS n FROM ingredient_stocks WHERE quantity < 0');
    assert.equal(Number(n), 0);
  });
});
