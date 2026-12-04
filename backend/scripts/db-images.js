/**
 * ใส่รูปเมนูตั้งต้น (database/menu-images.js) ให้เมนูที่ยังไม่มีรูป — จับคู่ด้วยชื่อเมนู
 *   npm run db:images                 ใส่เฉพาะเมนูที่ image_url ว่าง
 *   npm run db:images -- --replace    ทับรูปเดิมด้วยรูปตั้งต้น
 * ใช้กับ DB อื่น: $env:ENV_FILE='.env.aiven'; npm run db:images; Remove-Item Env:ENV_FILE
 */
const { pool } = require('../src/config/database');
const { applyMenuImages } = require('../database/menu-images');

(async () => {
  try {
    const replace = process.argv.includes('--replace');
    const n = await applyMenuImages(pool, { replace });
    console.log(`> ใส่รูปเมนูแล้ว ${n} เมนู${replace ? ' (--replace)' : ''}`);
  } catch (err) {
    console.error('✖ db:images failed:', err.code || '', err.sqlMessage || err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
