const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, findMenu, findOption } = require('./helpers');

/** หมวด "ผัดไทย หอยทอด" — เมนู สูตร ชื่ออังกฤษ ตัวเลือก และการตัดสต็อก */

let ctx;
let ings;
before(async () => {
  ctx = await startServer();
  const list = (await ctx.request('GET', '/ingredients', { token: ctx.tokens.admin })).body.data;
  ings = Object.fromEntries(list.map((i) => [i.name, i]));
});
after(async () => {
  await ctx?.close();
});

const stockOf = async (name) => (await ctx.request('GET', `/ingredients/${ings[name].id}`, { token: ctx.tokens.admin })).body.data.quantity;
const round3 = (v) => Math.round(v * 1000) / 1000;

test('ติดตั้งใหม่: หมวดผัดไทย หอยทอด มี 6 เมนู พร้อมขาย มีสูตรและชื่ออังกฤษ', async () => {
  const [rows] = await ctx.pool.query(
    `SELECT m.name, m.name_en, IF(EXISTS (SELECT 1 FROM menu_branch_sold_out so WHERE so.menu_id = m.id AND so.branch_id = 1), 'sold_out', 'available') AS status, (SELECT COUNT(*) FROM menu_ingredients mi WHERE mi.menu_id = m.id) AS n
       FROM menus m JOIN categories c ON c.id = m.category_id
      WHERE c.name = 'ผัดไทย หอยทอด' ORDER BY m.id`
  );
  assert.deepEqual(
    rows.map((r) => r.name),
    ['ผัดไทยกุ้งสด', 'ผัดไทยหมู', 'ผัดไทยห่อไข่กุ้งสด', 'ผัดไทยวุ้นเส้นกุ้งสด', 'หอยทอด', 'ออส่วน']
  );
  for (const r of rows) {
    assert.ok(r.name_en, `${r.name} ไม่มีชื่ออังกฤษ`);
    assert.equal(r.status, 'available', `${r.name} ควรพร้อมขาย`);
    assert.ok(Number(r.n) > 0, `${r.name} ไม่มีสูตร`);
  }
});

test('ตัวเลือก: ขนาดธรรมดา/พิเศษของหมวด และเพิ่มกุ้ง/หอย เฉพาะเมนู', async () => {
  const catalog = (await ctx.request('GET', '/pos/catalog', { token: ctx.tokens.cashier })).body.data;
  const byName = Object.fromEntries(catalog.menus.map((m) => [m.name, m]));
  const toppings = (name) => byName[name].toppings.map((o) => o.name);
  assert.deepEqual(toppings('ผัดไทยหมู'), []);
  assert.deepEqual(toppings('ผัดไทยห่อไข่กุ้งสด'), ['เพิ่มกุ้ง']);
  assert.deepEqual(toppings('หอยทอด'), ['เพิ่มหอยแมลงภู่']);
  assert.deepEqual(toppings('ออส่วน'), ['เพิ่มหอยนางรม']);
  assert.equal(byName['หอยทอด'].toppings[0].nameEn, 'Extra Mussels');
});

test('หอยทอด + เพิ่มหอยแมลงภู่: ราคา 90 ตัดหอย 0.08 + 0.05 และแป้งหอยทอด', async () => {
  const menu = await findMenu(ctx, 'หอยทอด');
  const extra = await findOption(ctx, menu.id, 'topping', 'เพิ่มหอยแมลงภู่');
  const mussel = await stockOf('หอยแมลงภู่ (เนื้อ)');
  const flour = await stockOf('แป้งหอยทอด');
  const res = await ctx.request('POST', '/orders', {
    token: ctx.tokens.cashier,
    body: { items: [{ menuId: menu.id, optionIds: [extra.id], quantity: 1 }] },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.total, 90);
  assert.equal(await stockOf('หอยแมลงภู่ (เนื้อ)'), round3(mussel - 0.13));
  assert.equal(await stockOf('แป้งหอยทอด'), round3(flour - 0.06));
});

test('ผัดไทยห่อไข่กุ้งสด 2 จาน: ตัดไข่ 6 ฟอง และเส้นจันท์ 0.16', async () => {
  const menu = await findMenu(ctx, 'ผัดไทยห่อไข่กุ้งสด');
  const egg = await stockOf('ไข่ไก่');
  const noodle = await stockOf('เส้นจันท์');
  const res = await ctx.request('POST', '/orders', {
    token: ctx.tokens.cashier,
    body: { items: [{ menuId: menu.id, quantity: 2 }] },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.total, 160);
  assert.equal(await stockOf('ไข่ไก่'), round3(egg - 6));
  assert.equal(await stockOf('เส้นจันท์'), round3(noodle - 0.16));
});
