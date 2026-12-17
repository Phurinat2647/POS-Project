const v = require('../utils/validate');
const { promptpayId, vatRate } = require('../utils/shopFields');
const service = require('../services/branch.service');
const menuAvailability = require('../services/menuAvailability.service');

function parseBody(body = {}) {
  return {
    name: v.requiredString(body.name, 'ชื่อสาขา', 100),
    address: v.optionalString(body.address, 'ที่อยู่', 255),
    phone: v.optionalString(body.phone, 'เบอร์โทร', 20),
    // ค่าเฉพาะสาขา (Phase 9.4): ว่าง/null = ใช้ค่าของร้าน
    promptpayId: promptpayId(body.promptpayId) || null,
    vatEnabled: body.vatEnabled == null || body.vatEnabled === '' ? null : v.bool(body.vatEnabled),
    vatRate: body.vatRate == null || body.vatRate === '' ? null : vatRate(body.vatRate),
    isActive: v.bool(body.isActive, true),
  };
}

async function list(req, res) {
  // สาขาที่ปิดใช้งานแสดงเฉพาะ admin
  const includeInactive = req.user.role === 'admin' && v.bool(req.query.includeInactive);
  res.json({ success: true, data: await service.list({ includeInactive }) });
}

async function create(req, res) {
  const data = await service.create(parseBody(req.body));
  // สาขาใหม่ยังไม่มีวัตถุดิบ — เมนูที่มีสูตรเป็น "หมด" ในสาขานี้จนกว่าจะรับเข้า (Phase 9.3)
  await menuAvailability.syncAndNotify();
  res.status(201).json({ success: true, data, message: `เพิ่มสาขา ${data.name} สำเร็จ` });
}

async function update(req, res) {
  const data = await service.update(v.id(req.params.id), parseBody(req.body));
  await menuAvailability.syncAndNotify(); // เปิดใช้งานสาขาอีกครั้ง -> สถานะเมนูตามยอดของสาขา
  res.json({ success: true, data, message: 'บันทึกข้อมูลสาขาสำเร็จ' });
}

async function remove(req, res) {
  await service.remove(v.id(req.params.id));
  res.json({ success: true, data: null, message: 'ลบสาขาสำเร็จ' });
}

module.exports = { list, create, update, remove };
