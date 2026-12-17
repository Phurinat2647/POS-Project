const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler');
const v = require('../utils/validate');
const { authenticate, authorize } = require('../middlewares/auth');
const service = require('../services/settings.service');

const { promptpayId, taxId, vatRate } = require('../utils/shopFields');

router.use(authenticate);

/**
 * GET /api/settings — ข้อมูลร้านที่ใช้จริงของสาขา (PromptPay / VAT / ที่อยู่ของสาขาทับค่าร้าน — Phase 9.4)
 *   ?scope=shop        (admin) ค่าของร้านล้วน ๆ สำหรับหน้าตั้งค่า
 *   ?branchId=<id>     (admin) ของสาขาที่ระบุ เช่น ชำระออเดอร์ของสาขาอื่นในโหมดทุกสาขา — พนักงานได้สาขาตัวเองเสมอ
 */
router.get(
  '/',
  authorize('admin', 'cashier'),
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === 'admin';
    if (isAdmin && req.query.scope === 'shop') return res.json({ success: true, data: await service.getAll() });
    const branchId = isAdmin && req.query.branchId ? v.id(req.query.branchId, 'สาขา') : req.branchId;
    res.json({ success: true, data: await service.getForBranch(branchId) });
  })
);

/** PUT /api/settings — admin */
router.put(
  '/',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const data = await service.update({
      shopName: v.requiredString(b.shopName, 'ชื่อร้าน', 150),
      shopAddress: v.optionalString(b.shopAddress, 'ที่อยู่', 300) ?? '',
      shopPhone: v.optionalString(b.shopPhone, 'เบอร์โทร', 30) ?? '',
      taxId: taxId(b.taxId),
      promptpayId: promptpayId(b.promptpayId),
      receiptFooter: v.optionalString(b.receiptFooter, 'ข้อความท้ายใบเสร็จ', 200) ?? '',
      vatEnabled: b.vatEnabled === undefined ? undefined : v.bool(b.vatEnabled),
      vatRate: vatRate(b.vatRate),
    });
    res.json({ success: true, data, message: 'บันทึกการตั้งค่าร้านสำเร็จ' });
  })
);

module.exports = router;
