/**
 * สติ๊กเกอร์กล่อง: 1 ดวงต่อ 1 กล่อง (2 × ข้าวกะเพรา = 2 ดวง) เลขกล่องนับต่อกันทั้งออเดอร์
 * บาร์โค้ด (Code128) = "<เลขออเดอร์>-<ลำดับกล่อง>" เช่น 20261128-0001-2 — ตรงกับ parseBoxCode ใน backend order.service
 */

import { t } from '../i18n';

/**
 * ขนาดสติ๊กเกอร์ (เลือกได้ต่อเครื่อง — ขึ้นกับเครื่องพิมพ์ที่ต่ออยู่)
 * - sticker : สติ๊กเกอร์ 60x40 มม. (เครื่องพิมพ์สติ๊กเกอร์)
 * - receipt : กระดาษม้วนใบเสร็จกว้าง 57 มม. (พื้นที่พิมพ์จริง ~48 มม.) 1 ดวงต่อ 1 หน้า — พิมพ์ด้วยเครื่องพิมพ์ใบเสร็จเครื่องเดียวได้
 */
export const LABEL_SIZES = {
  sticker: { key: 'sticker', widthMm: 60, heightMm: 40, padXMm: 2.5, label: t('สติ๊กเกอร์ 60×40 มม.') },
  receipt: { key: 'receipt', widthMm: 57, heightMm: 50, padXMm: 4.5, label: t('กระดาษใบเสร็จ 57 มม.') },
};
const SIZE_KEY = 'food_pos_label_size';

export function loadLabelSize() {
  try {
    return LABEL_SIZES[localStorage.getItem(SIZE_KEY)] || LABEL_SIZES.sticker;
  } catch {
    return LABEL_SIZES.sticker;
  }
}

export function saveLabelSize(key) {
  try {
    localStorage.setItem(SIZE_KEY, key);
  } catch {
    /* storage ไม่พร้อมใช้งาน — ใช้ค่าเฉพาะครั้งนี้ */
  }
}

/** @page ของสติ๊กเกอร์ (1 ดวง = 1 หน้า) */
export const labelPageCss = (size) => `@page { size: ${size.widthMm}mm ${size.heightMm}mm; margin: 0; }`;

/** รายการสติ๊กเกอร์ของออเดอร์: [{ key, item, no, total }] */
export function buildBoxLabels(items) {
  const total = items.reduce((sum, i) => sum + i.quantity, 0);
  const labels = [];
  for (const item of items) {
    for (let n = 0; n < item.quantity; n += 1) {
      labels.push({ key: `${item.id}-${n}`, item, no: labels.length + 1, total });
    }
  }
  return labels;
}

export const boxCode = (orderNo, no) => `${orderNo}-${no}`;

/**
 * เครื่องสแกนแบบคีย์บอร์ดส่งรหัสปุ่ม — ถ้าเครื่องเปิดแป้นไทยอยู่ ตัวเลขจะกลายเป็นอักษรไทย (ปุ่ม 1 = "ๅ", ปุ่ม - = "ข")
 * แปลงกลับเป็นปุ่มของแป้นอังกฤษ (แป้นเกษมณี แถวตัวเลขแบบไม่กด Shift)
 */
const THAI_KEYS = { 'ๅ': '1', '/': '2', '-': '3', 'ภ': '4', 'ถ': '5', 'ุ': '6', 'ึ': '7', 'ค': '8', 'ต': '9', 'จ': '0', 'ข': '-' };

export function normalizeScan(raw) {
  const s = String(raw ?? '').trim();
  if (!/[฀-๿]/.test(s)) return s;
  return [...s].map((c) => THAI_KEYS[c] ?? c).join('');
}

/** ตรวจรูปแบบฝั่ง client ก่อนเรียก API: { orderNo, box } หรือ null */
export function parseBoxCode(code) {
  const m = /^(\d{8}-\d{4})(?:-(\d{1,3}))?$/.exec(normalizeScan(code));
  return m ? { orderNo: m[1], box: m[2] ? Number(m[2]) : null } : null;
}
