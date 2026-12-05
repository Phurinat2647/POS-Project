/**
 * แปลงหน่วยของปริมาณในสูตรอาหาร (ต้องตรงกับ frontend/src/utils/units.js)
 *
 * วัตถุดิบเก็บยอดคงเหลือ/ตัดสต็อกเป็น "หน่วยหลัก" ของวัตถุดิบเสมอ (ingredients.unit)
 * สูตรเลือกหน่วยที่ใช้พิมพ์ได้ (menu_ingredients.display_unit) เช่น หมูสับเก็บเป็นกิโลกรัม แต่สูตรใส่ 100 กรัม
 * -> บันทึก quantity = 0.1 (กิโลกรัม) + display_unit = 'กรัม'
 * แปลงได้เฉพาะหน่วยกลุ่มเดียวกัน (น้ำหนัก / ปริมาตร) — หน่วยนับ เช่น ฟอง ขวด ใช้หน่วยหลักอย่างเดียว
 */

// ขนาดของแต่ละหน่วยเทียบกับหน่วยเล็กสุดของกลุ่ม (กรัม / มิลลิลิตร)
const FAMILIES = [
  { 'กิโลกรัม': 1000, 'ขีด': 100, 'กรัม': 1 },
  { 'ลิตร': 1000, 'มิลลิลิตร': 1, 'ช้อนโต๊ะ': 15, 'ช้อนชา': 5 },
];

// ชื่อหน่วยหลักที่ร้านอาจพิมพ์แบบย่อ/ภาษาอังกฤษ
const ALIASES = {
  'กก.': 'กิโลกรัม', 'กก': 'กิโลกรัม', kg: 'กิโลกรัม', kilogram: 'กิโลกรัม',
  'ก.': 'กรัม', g: 'กรัม', gram: 'กรัม',
  'ล.': 'ลิตร', l: 'ลิตร', liter: 'ลิตร', litre: 'ลิตร',
  'มล.': 'มิลลิลิตร', 'มล': 'มิลลิลิตร', ml: 'มิลลิลิตร', 'ซีซี': 'มิลลิลิตร', cc: 'มิลลิลิตร',
  'ช้อนโต๊ะ': 'ช้อนโต๊ะ', tbsp: 'ช้อนโต๊ะ', 'ช้อนชา': 'ช้อนชา', tsp: 'ช้อนชา',
};

function canonical(unit) {
  const u = String(unit ?? '').trim();
  return ALIASES[u.toLowerCase()] || u;
}

function familyOf(unit) {
  const c = canonical(unit);
  return FAMILIES.find((f) => f[c] !== undefined) || null;
}

/** หน่วยที่ใช้ในสูตรของวัตถุดิบนี้ได้ — หน่วยหลัก (ตามที่บันทึกไว้) ก่อน แล้วตามด้วยหน่วยอื่นในกลุ่มเดียวกัน */
function unitOptions(baseUnit) {
  const fam = familyOf(baseUnit);
  if (!fam) return [baseUnit];
  const base = canonical(baseUnit);
  return [baseUnit, ...Object.keys(fam).filter((u) => u !== base)];
}

/** ตัวคูณจากหน่วยที่เลือกเป็นหน่วยหลัก (null = แปลงไม่ได้) */
function ratio(baseUnit, displayUnit) {
  if (!displayUnit || displayUnit === baseUnit) return { num: 1, den: 1 };
  const fam = familyOf(baseUnit);
  const d = canonical(displayUnit);
  if (!fam || fam[d] === undefined) return null;
  return { num: fam[d], den: fam[canonical(baseUnit)] };
}

/**
 * ปริมาณในหน่วยที่เลือก -> หน่วยหลัก (ทศนิยม 3 ตำแหน่งตามคอลัมน์ DECIMAL(12,3))
 * คืน null ถ้าละเอียดเกินกว่าที่เก็บได้ (เช่น 0.5 กรัม ของวัตถุดิบที่เก็บเป็นกิโลกรัม)
 */
function toBase(quantity, baseUnit, displayUnit) {
  const r = ratio(baseUnit, displayUnit);
  if (!r) return null;
  const milli = (Math.round(quantity * 1000) * r.num) / r.den;
  const rounded = Math.round(milli);
  if (Math.abs(milli - rounded) > 1e-6) return null;
  return rounded / 1000;
}

/** ปริมาณหน่วยหลัก -> หน่วยที่เลือก (ปัดทศนิยม 3 ตำแหน่ง) */
function fromBase(quantity, baseUnit, displayUnit) {
  const r = ratio(baseUnit, displayUnit) || { num: 1, den: 1 };
  return Math.round((quantity * 1000 * r.den) / r.num) / 1000;
}

/** ปริมาณที่ละเอียดที่สุดที่ใส่ได้ในหน่วยที่เลือก (ใช้ในข้อความแจ้งเตือน) */
function minStep(baseUnit, displayUnit) {
  const r = ratio(baseUnit, displayUnit) || { num: 1, den: 1 };
  return Math.max(0.001, r.den / r.num / 1000);
}

module.exports = { unitOptions, ratio, toBase, fromBase, minStep, canonical };
