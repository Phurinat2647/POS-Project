const ApiError = require('./ApiError');
const v = require('./validate');

/**
 * ตรวจข้อมูลร้าน/สาขาที่ใช้ร่วมกันระหว่าง /settings และ /branches (Phase 9.4)
 */

/** เลข PromptPay: เบอร์มือถือ 10 หลัก (ขึ้นต้น 0), เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก — ว่าง = '' */
function promptpayId(value) {
  const raw = v.optionalString(value, 'PromptPay', 30);
  if (!raw) return '';
  const digits = raw.replace(/[\s-]/g, '');
  const valid = /^\d+$/.test(digits) && ((digits.length === 10 && digits.startsWith('0')) || [13, 15].includes(digits.length));
  if (!valid) throw ApiError.badRequest('PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก, เลขประจำตัว 13 หลัก หรือ e-Wallet 15 หลัก');
  return digits;
}

function taxId(value) {
  const raw = v.optionalString(value, 'เลขประจำตัวผู้เสียภาษี', 20);
  if (!raw) return '';
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d{13}$/.test(digits)) throw ApiError.badRequest('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
  return digits;
}

/** อัตรา VAT (%) มากกว่า 0 ไม่เกิน 30 ทศนิยมไม่เกิน 2 ตำแหน่ง — ไม่ส่งมา = undefined */
function vatRate(value) {
  if (value === undefined) return undefined;
  const n = v.money(value, 'อัตรา VAT', { max: 30 });
  if (n <= 0) throw ApiError.badRequest('อัตรา VAT ต้องมากกว่า 0');
  return n;
}

module.exports = { promptpayId, taxId, vatRate };
