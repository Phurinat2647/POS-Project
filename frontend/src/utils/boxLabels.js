/**
 * สติ๊กเกอร์กล่อง: 1 ดวงต่อ 1 กล่อง (2 × ข้าวกะเพรา = 2 ดวง) เลขกล่องนับต่อกันทั้งออเดอร์
 * บาร์โค้ด (Code128) = "<รหัสสาขา 2 หลัก><เลขออเดอร์>-<ลำดับกล่อง>" เช่น 0220261128-0001-3 (สาขา 2) — ตรงกับ parseBoxCode ใน backend order.service
 * (Phase 9.2: เลขออเดอร์ซ้ำได้ระหว่างสาขา จึงนำหน้าด้วยรหัสสาขา — ไม่มีขีดเพื่อให้บาร์โค้ดสั้นพอสำหรับสติ๊กเกอร์ 60 มม.;
 *  สาขา id ≥ 100 ใช้ "<id>-<เลขออเดอร์>"; รหัสแบบเดิมไม่มีสาขายังสแกนได้ — ค้นในสาขาที่ทำงานอยู่)
 */

import { t } from '../i18n';

/**
 * ขนาดสติ๊กเกอร์ (เลือกได้ต่อเครื่อง — ขึ้นกับเครื่องพิมพ์ที่ต่ออยู่)
 * - sticker : สติ๊กเกอร์ 60x40 มม. (เครื่องพิมพ์สติ๊กเกอร์)
 * - receipt : กระดาษม้วนใบเสร็จกว้าง 57 มม. ทุกดวงต่อกันเป็นแถบเดียว (ความสูงตามเนื้อหา มีเส้นประให้ฉีก)
 *             ขอบ 1 มม. เพราะเครื่องพิมพ์ความร้อน (SUNMI) ย่อทั้งหน้าลงพื้นที่พิมพ์ ~48 มม. เองอยู่แล้ว
 *             — พิมพ์ด้วยเครื่องพิมพ์ใบเสร็จเครื่องเดียวได้ (heightMm = null)
 */
export const LABEL_SIZES = {
  sticker: { key: 'sticker', widthMm: 60, heightMm: 40, padXMm: 2.5, label: t('สติ๊กเกอร์ 60×40 มม.') },
  receipt: { key: 'receipt', widthMm: 57, heightMm: null, padXMm: 1, label: t('กระดาษใบเสร็จ 57 มม.') },
};

/** ขนาดสำหรับแสดงผล เช่น "60x40" หรือ "57" */
export const sizeMmText = (size) => (size.heightMm ? `${size.widthMm}x${size.heightMm}` : `${size.widthMm}`);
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

/** @page ของฉลาก — สติ๊กเกอร์ 1 ดวง = 1 หน้า, กระดาษใบเสร็จ = แถบเดียวสูง stripHeightMm (วัดจากเนื้อหา) */
export const labelPageCss = (size, stripHeightMm = 100) =>
  `@page { size: ${size.widthMm}mm ${size.heightMm ?? stripHeightMm}mm; margin: 0; }`;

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

/** รหัสอ้างอิงออเดอร์ที่ไม่ซ้ำข้ามสาขา: "<รหัสสาขา 2 หลัก><เลขออเดอร์>" เช่น 0220261128-0001 */
export const orderCode = (order) =>
  order.branchId < 100 ? `${String(order.branchId).padStart(2, '0')}${order.orderNo}` : `${order.branchId}-${order.orderNo}`;
export const boxCode = (order, no) => `${orderCode(order)}-${no}`;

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

/** ตรวจรูปแบบฝั่ง client ก่อนเรียก API: { branchId (null = ไม่ระบุสาขา), orderNo, box } หรือ null */
export function parseBoxCode(code) {
  const m = /^(?:(\d{2})|(\d{1,6})-)?(\d{8}-\d{4})(?:-(\d{1,3}))?$/.exec(normalizeScan(code));
  if (!m) return null;
  const branch = m[1] ?? m[2];
  return { branchId: branch ? Number(branch) : null, orderNo: m[3], box: m[4] ? Number(m[4]) : null };
}

/** รหัสที่สแกนเป็นของออเดอร์นี้หรือไม่ (รหัสไม่มีสาขา = เทียบแค่เลขออเดอร์) */
export const codeMatchesOrder = (parsed, order) =>
  parsed.orderNo === order.orderNo && (parsed.branchId == null || parsed.branchId === order.branchId);
