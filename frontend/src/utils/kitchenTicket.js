import { t } from '../i18n';
import { printInFrame } from './printFrame';
import { loadLabelSize } from './boxLabels';

/**
 * งานพิมพ์ของออเดอร์ผ่าน iframe ซ่อน (utils/printFrame.js) — เข้าคิวพิมพ์ทีละงาน
 * - ใบสั่งครัว 80x80 มม. หรือกว้าง 57 มม. ยาวตามเนื้อหา (เลือกต่อเครื่อง)  /orders/:id/kitchen-ticket?print=1
 * - สติ๊กเกอร์กล่อง + บาร์โค้ด (60x40 มม. หรือกระดาษใบเสร็จ 57 มม. ตามที่เลือกในเครื่อง)  /orders/:id/labels?print=1
 * - ใบเสร็จ 57 มม. (เฉพาะใบเสร็จ)      /orders/:id/receipt?print=1&only=receipt
 */
const AUTO_KEY = 'food_pos_auto_kitchen_ticket';
const AUTO_LABELS_KEY = 'food_pos_auto_box_labels';

/**
 * ขนาดใบสั่งครัว (เลือกได้ต่อเครื่อง ตามเครื่องพิมพ์ที่ต่ออยู่)
 * - w80 : กระดาษ 80 มม. หน้าละ 80x80 มม. (รายการเยอะต่อหน้าถัดไป)
 * - w57 : กระดาษม้วน 57/58 มม. (SUNMI V3) ความยาวตามเนื้อหา
 */
export const TICKET_SIZES = {
  w80: { key: 'w80', widthMm: 80, label: t('80 มม.') },
  w57: { key: 'w57', widthMm: 57, label: t('57 มม.') },
};
const TICKET_SIZE_KEY = 'food_pos_ticket_size';

export function loadTicketSize() {
  try {
    return TICKET_SIZES[localStorage.getItem(TICKET_SIZE_KEY)] || TICKET_SIZES.w80;
  } catch {
    return TICKET_SIZES.w80;
  }
}

export function saveTicketSize(key) {
  try {
    localStorage.setItem(TICKET_SIZE_KEY, key);
  } catch {
    /* storage ไม่พร้อมใช้งาน — ใช้ค่าเฉพาะครั้งนี้ */
  }
}

export function printKitchenTicket(orderId) {
  const size = loadTicketSize();
  printInFrame(`/orders/${orderId}/kitchen-ticket?print=1`, {
    title: t('ใบสั่งครัว'),
    width: `${size.widthMm}mm`,
    height: size.key === 'w57' ? '200mm' : '80mm',
  });
}

export function printBoxLabels(orderId) {
  const size = loadLabelSize();
  printInFrame(`/orders/${orderId}/labels?print=1`, {
    title: t('สติ๊กเกอร์กล่อง'),
    width: `${size.widthMm}mm`,
    height: size.heightMm ? `${size.heightMm}mm` : '200mm',
  });
}

/** ใบเสร็จอย่างเดียว — handover: true พิมพ์หัวเป็น "ใบส่งมอบสินค้า" (ใช้ที่จุดส่งมอบ) */
export function printReceiptOnly(orderId, { handover = false } = {}) {
  const doc = handover ? '&doc=handover' : '';
  printInFrame(`/orders/${orderId}/receipt?print=1&only=receipt${doc}`, {
    title: handover ? t('ใบส่งมอบสินค้า') : t('ใบเสร็จ'),
    width: '57mm',
    height: '200mm',
  });
}

function readFlag(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeFlag(key, on) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* storage ไม่พร้อมใช้งาน — ใช้ค่าเฉพาะครั้งนี้ */
  }
}

/** ตั้งค่า "พิมพ์ใบสั่งครัวอัตโนมัติเมื่อส่งออเดอร์" ของเครื่องนี้ (ค่าเริ่มต้น: เปิด) */
export const loadAutoKitchenTicket = () => readFlag(AUTO_KEY, true);
export const saveAutoKitchenTicket = (on) => writeFlag(AUTO_KEY, on);

/** ตั้งค่า "พิมพ์สติ๊กเกอร์อัตโนมัติเมื่อมีออเดอร์ใหม่" ของเครื่องนี้ (ค่าเริ่มต้น: ปิด — เปิดเฉพาะเครื่องที่ต่อเครื่องพิมพ์สติ๊กเกอร์) */
export const loadAutoBoxLabels = () => readFlag(AUTO_LABELS_KEY, false);
export const saveAutoBoxLabels = (on) => writeFlag(AUTO_LABELS_KEY, on);
