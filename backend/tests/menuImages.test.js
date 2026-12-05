const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * รูปเมนูตั้งต้น (database/menu-images) — db:setup ใส่ image_url ให้ทุกเมนูตั้งต้น
 * และเสิร์ฟได้แม้โฟลเดอร์ uploads ว่าง (เหมือนบน Render หลัง deploy ใหม่)
 */

// โฟลเดอร์อัปโหลดว่าง -> ต้องได้รูปจาก database/menu-images แทน (ตั้งก่อนโหลดโมดูลใน src)
const emptyUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'food-pos-uploads-'));
process.env.UPLOAD_DIR = emptyUploads;

const { startServer } = require('./helpers');
const { MENU_IMAGES } = require('../database/menu-images');

let ctx;
before(async () => {
  ctx = await startServer();
});
after(async () => {
  await ctx?.close();
  fs.rmSync(emptyUploads, { recursive: true, force: true });
});

test('เมนูตั้งต้นทุกรายการมีรูปหลัง db:setup', async () => {
  const res = await ctx.request('GET', '/menus', { token: ctx.tokens.admin });
  assert.equal(res.status, 200);
  const byName = Object.fromEntries(res.body.data.map((m) => [m.name, m]));
  for (const [name, file] of Object.entries(MENU_IMAGES)) {
    assert.ok(byName[name], `ไม่พบเมนู ${name}`);
    assert.equal(byName[name].imageUrl, `/uploads/menus/${file}`, name);
  }
});

test('เสิร์ฟรูปตั้งต้นได้แม้ไม่มีไฟล์ใน uploads/menus', async () => {
  const file = Object.values(MENU_IMAGES)[0];
  assert.equal(fs.existsSync(path.join(emptyUploads, 'menus', file)), false);
  const res = await fetch(`${ctx.baseUrl}/uploads/menus/${file}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^image\//);
  assert.ok((await res.arrayBuffer()).byteLength > 1000);
});

test('ไฟล์ที่ไม่มีทั้งสองที่ได้ 404', async () => {
  const res = await fetch(`${ctx.baseUrl}/uploads/menus/not-exist.jpg`);
  assert.equal(res.status, 404);
});
