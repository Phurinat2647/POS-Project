const { pool } = require('../config/database');

/** คีย์ใน settings ที่อนุญาต (camelCase ฝั่ง API -> setting_key ใน DB) */
const KEYS = {
  shopName: 'shop_name',
  shopAddress: 'shop_address',
  shopPhone: 'shop_phone',
  taxId: 'tax_id',
  promptpayId: 'promptpay_id',
  receiptFooter: 'receipt_footer',
  vatEnabled: 'vat_enabled',
  vatRate: 'vat_rate',
};

const DEFAULT_VAT_RATE = 7;

/** แปลงค่าที่เก็บเป็นข้อความใน DB ให้เป็นชนิดที่ใช้งาน (คีย์อื่นเป็นข้อความ) */
const PARSE = {
  vatEnabled: (s) => s === '1',
  vatRate: (s) => {
    const n = Number(s);
    return s !== '' && Number.isFinite(n) ? n : DEFAULT_VAT_RATE;
  },
};

/** แปลงค่าจาก API เป็นข้อความก่อนเก็บ */
const SERIALIZE = {
  vatEnabled: (v) => (v ? '1' : '0'),
  vatRate: (v) => String(v),
};

async function getAll(conn = pool) {
  const [rows] = await conn.query('SELECT setting_key, setting_value FROM settings WHERE setting_key IN (?)', [
    Object.values(KEYS),
  ]);
  const byKey = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
  return Object.fromEntries(
    Object.entries(KEYS).map(([k, dbKey]) => {
      const raw = byKey.get(dbKey) ?? '';
      return [k, PARSE[k] ? PARSE[k](raw) : raw];
    })
  );
}

/** data: object ที่มีเฉพาะคีย์ใน KEYS (ผ่าน validate แล้ว) */
async function update(data) {
  const entries = Object.entries(data).filter(([k, value]) => KEYS[k] && value !== undefined);
  if (entries.length) {
    await pool.query(
      `INSERT INTO settings (setting_key, setting_value) VALUES ?
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [entries.map(([k, value]) => [KEYS[k], SERIALIZE[k] ? SERIALIZE[k](value) : value ?? ''])]
    );
  }
  return getAll();
}

/**
 * ค่าที่ใช้จริงของสาขา (Phase 9.4): ค่าของร้าน + ทับด้วยค่าของสาขาที่ตั้งไว้
 * - shopAddress/shopPhone: ที่อยู่/เบอร์ของสาขา (ว่าง = ของร้าน)
 * - promptpayId / vatEnabled / vatRate: ของสาขา (NULL = ของร้าน)
 * - branchId / branchName: แสดงบนใบเสร็จ — branchId = null (admin ทุกสาขา) = ค่าของร้าน
 */
async function getForBranch(branchId, conn = pool) {
  const shop = await getAll(conn);
  if (branchId == null) return { ...shop, branchId: null, branchName: null };
  const [[b]] = await conn.query('SELECT id, name, address, phone, promptpay_id, vat_enabled, vat_rate FROM branches WHERE id = ?', [
    branchId,
  ]);
  if (!b) return { ...shop, branchId: null, branchName: null };
  return {
    ...shop,
    shopAddress: b.address || shop.shopAddress,
    shopPhone: b.phone || shop.shopPhone,
    promptpayId: b.promptpay_id ?? shop.promptpayId,
    vatEnabled: b.vat_enabled == null ? shop.vatEnabled : !!b.vat_enabled,
    vatRate: b.vat_rate ?? shop.vatRate,
    branchId: b.id,
    branchName: b.name,
  };
}

module.exports = { getAll, getForBranch, update, KEYS, DEFAULT_VAT_RATE };
