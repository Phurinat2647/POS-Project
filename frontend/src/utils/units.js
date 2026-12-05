/**
 * หน่วยที่เลือกได้ในสูตรอาหาร (ต้องตรงกับ backend/src/utils/units.js)
 * วัตถุดิบตัดสต็อกเป็นหน่วยหลักเสมอ — สูตรเลือกหน่วยที่พิมพ์ได้ในกลุ่มเดียวกัน
 * เช่น วัตถุดิบหน่วยกิโลกรัม ใส่สูตรเป็น กรัม/ขีด ได้ (backend แปลงกลับเป็นกิโลกรัม)
 */
const FAMILIES = [
  { 'กิโลกรัม': 1000, 'ขีด': 100, 'กรัม': 1 },
  { 'ลิตร': 1000, 'มิลลิลิตร': 1, 'ช้อนโต๊ะ': 15, 'ช้อนชา': 5 },
];

const ALIASES = {
  'กก.': 'กิโลกรัม', 'กก': 'กิโลกรัม', kg: 'กิโลกรัม', kilogram: 'กิโลกรัม',
  'ก.': 'กรัม', g: 'กรัม', gram: 'กรัม',
  'ล.': 'ลิตร', l: 'ลิตร', liter: 'ลิตร', litre: 'ลิตร',
  'มล.': 'มิลลิลิตร', 'มล': 'มิลลิลิตร', ml: 'มิลลิลิตร', 'ซีซี': 'มิลลิลิตร', cc: 'มิลลิลิตร',
  'ช้อนโต๊ะ': 'ช้อนโต๊ะ', tbsp: 'ช้อนโต๊ะ', 'ช้อนชา': 'ช้อนชา', tsp: 'ช้อนชา',
};

const canonical = (unit) => {
  const u = String(unit ?? '').trim();
  return ALIASES[u.toLowerCase()] || u;
};

const familyOf = (unit) => FAMILIES.find((f) => f[canonical(unit)] !== undefined) || null;

/** หน่วยที่ใช้ได้กับวัตถุดิบหน่วยหลัก baseUnit — หน่วยหลักก่อน */
export function unitOptions(baseUnit) {
  const fam = familyOf(baseUnit);
  if (!fam) return [baseUnit];
  const base = canonical(baseUnit);
  return [baseUnit, ...Object.keys(fam).filter((u) => u !== base)];
}

/** แปลงปริมาณระหว่างหน่วยในกลุ่มเดียวกัน (ปัดทศนิยม 3 ตำแหน่ง) — แปลงไม่ได้คืนค่าเดิม */
export function convert(quantity, fromUnit, toUnit) {
  const fam = familyOf(fromUnit);
  const a = fam?.[canonical(fromUnit)];
  const b = fam?.[canonical(toUnit)];
  if (!a || !b) return quantity;
  return Math.round((quantity * a * 1000) / b) / 1000;
}
