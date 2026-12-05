const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, findMenu, findOption } = require('./helpers');
const units = require('../src/utils/units');

/**
 * เลือกหน่วยในสูตรอาหาร: ใส่เป็นกรัม/ขีด/มิลลิลิตร/ช้อนโต๊ะ ได้ แต่เก็บและตัดสต็อกเป็นหน่วยหลักของวัตถุดิบ
 */

let ctx;
let kaprao;
let friedEgg;
let ings;

before(async () => {
  ctx = await startServer();
  kaprao = await findMenu(ctx, 'ข้าวกะเพราหมูสับ');
  friedEgg = await findOption(ctx, kaprao.id, 'topping', 'ไข่ดาว');
  const list = (await ctx.request('GET', '/ingredients', { token: ctx.tokens.admin })).body.data;
  ings = Object.fromEntries(list.map((i) => [i.name, i]));
});
after(async () => {
  await ctx?.close();
});

const getRecipe = (id, role = 'admin') => ctx.request('GET', `/menus/${id}/recipe`, { token: ctx.tokens[role] });
const setRecipe = (id, items) => ctx.request('PUT', `/menus/${id}/recipe`, { token: ctx.tokens.admin, body: { items } });
const stockOf = async (id) => (await ctx.request('GET', `/ingredients/${id}`, { token: ctx.tokens.admin })).body.data.quantity;

describe('utils/units', () => {
  test('หน่วยที่เลือกได้ตามกลุ่ม', () => {
    assert.deepEqual(units.unitOptions('กิโลกรัม'), ['กิโลกรัม', 'ขีด', 'กรัม']);
    assert.deepEqual(units.unitOptions('ลิตร'), ['ลิตร', 'มิลลิลิตร', 'ช้อนโต๊ะ', 'ช้อนชา']);
    assert.deepEqual(units.unitOptions('kg'), ['kg', 'ขีด', 'กรัม']);
    assert.deepEqual(units.unitOptions('ฟอง'), ['ฟอง']);
  });

  test('แปลงเป็นหน่วยหลักและกลับ', () => {
    assert.equal(units.toBase(100, 'กิโลกรัม', 'กรัม'), 0.1);
    assert.equal(units.toBase(1.5, 'กิโลกรัม', 'ขีด'), 0.15);
    assert.equal(units.toBase(2, 'ลิตร', 'ช้อนโต๊ะ'), 0.03);
    assert.equal(units.toBase(3, 'ฟอง', null), 3);
    assert.equal(units.toBase(0.5, 'กิโลกรัม', 'กรัม'), null); // ละเอียดเกิน 0.001 กิโลกรัม
    assert.equal(units.toBase(1, 'กิโลกรัม', 'ลิตร'), null); // คนละกลุ่ม
    assert.equal(units.fromBase(0.008, 'กิโลกรัม', 'กรัม'), 8);
    assert.equal(units.fromBase(0.015, 'ลิตร', 'มิลลิลิตร'), 15);
    assert.equal(units.minStep('กิโลกรัม', 'กรัม'), 1);
  });
});

describe('สูตรเมนูเลือกหน่วยได้', () => {
  test('บันทึกเป็นกรัม/มิลลิลิตร -> เก็บเป็นหน่วยหลัก และแสดงหน่วยที่เลือก', async () => {
    const res = await setRecipe(kaprao.id, [
      { ingredientId: ings['หมูสับ'].id, quantity: 120, displayUnit: 'กรัม' },
      { ingredientId: ings['น้ำมันพืช'].id, quantity: 15, displayUnit: 'มิลลิลิตร' },
      { ingredientId: ings['ใบกะเพรา'].id, quantity: 0.02 }, // ไม่ส่งหน่วย = หน่วยหลัก
    ]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const by = Object.fromEntries(res.body.data.map((r) => [r.name, r]));
    assert.equal(by['หมูสับ'].quantity, 0.12);
    assert.equal(by['หมูสับ'].unit, 'กิโลกรัม');
    assert.equal(by['หมูสับ'].displayUnit, 'กรัม');
    assert.equal(by['หมูสับ'].displayQuantity, 120);
    assert.deepEqual(by['หมูสับ'].units, ['กิโลกรัม', 'ขีด', 'กรัม']);
    assert.equal(by['น้ำมันพืช'].quantity, 0.015);
    assert.equal(by['น้ำมันพืช'].displayQuantity, 15);
    assert.equal(by['ใบกะเพรา'].displayUnit, 'กิโลกรัม');
    assert.equal(by['ใบกะเพรา'].displayQuantity, 0.02);

    // ครัวดูได้ เห็นหน่วยที่เลือกเหมือนกัน
    const view = await getRecipe(kaprao.id, 'kitchen');
    assert.equal(view.status, 200);
    assert.equal(view.body.data.find((r) => r.name === 'หมูสับ').displayQuantity, 120);

    // เลือกหน่วยหลักเอง = เก็บ NULL (ไม่ผูกกับชื่อหน่วย)
    const [[row]] = await ctx.pool.query('SELECT display_unit FROM menu_ingredients WHERE menu_id = ? AND ingredient_id = ?', [
      kaprao.id,
      ings['ใบกะเพรา'].id,
    ]);
    assert.equal(row.display_unit, null);
  });

  test('ตัดสต็อกตามหน่วยหลัก (120 กรัม = 0.12 กิโลกรัม)', async () => {
    const before = await stockOf(ings['หมูสับ'].id);
    const res = await ctx.request('POST', '/orders', {
      token: ctx.tokens.cashier,
      body: { items: [{ menuId: kaprao.id, quantity: 2 }] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(Math.round((before - (await stockOf(ings['หมูสับ'].id))) * 1000) / 1000, 0.24);
  });

  test('หน่วยที่ใช้ไม่ได้ / ละเอียดเกิน -> 400 และสูตรเดิมไม่เปลี่ยน', async () => {
    const wrongUnit = await setRecipe(kaprao.id, [{ ingredientId: ings['หมูสับ'].id, quantity: 1, displayUnit: 'ลิตร' }]);
    assert.equal(wrongUnit.status, 400);
    assert.match(wrongUnit.body.message, /หน่วย "ลิตร" ใช้กับ "หมูสับ" ไม่ได้/);

    const countUnit = await setRecipe(kaprao.id, [{ ingredientId: ings['ไข่ไก่'].id, quantity: 1, displayUnit: 'กรัม' }]);
    assert.equal(countUnit.status, 400);

    const tooFine = await setRecipe(kaprao.id, [{ ingredientId: ings['หมูสับ'].id, quantity: 0.5, displayUnit: 'กรัม' }]);
    assert.equal(tooFine.status, 400);
    assert.match(tooFine.body.message, /ละเอียดเกินไป — ใส่ได้ทีละ 1 กรัม/);

    const now = (await getRecipe(kaprao.id)).body.data;
    assert.equal(now.find((r) => r.name === 'หมูสับ').displayQuantity, 120);
  });

  test('สูตรของตัวเลือกเลือกหน่วยได้เหมือนกัน', async () => {
    const res = await ctx.request('PUT', `/menu-options/${friedEgg.id}/recipe`, {
      token: ctx.tokens.admin,
      body: {
        extraPercent: 0,
        items: [
          { ingredientId: ings['ไข่ไก่'].id, quantity: 1 },
          { ingredientId: ings['น้ำมันพืช'].id, quantity: 2, displayUnit: 'ช้อนโต๊ะ' },
        ],
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const oil = res.body.data.items.find((i) => i.name === 'น้ำมันพืช');
    assert.equal(oil.quantity, 0.03);
    assert.equal(oil.displayUnit, 'ช้อนโต๊ะ');
    assert.equal(oil.displayQuantity, 2);
  });
});
