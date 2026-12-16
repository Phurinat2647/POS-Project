const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler');
const ctrl = require('../controllers/branch.controller');
const { authenticate, authorize } = require('../middlewares/auth');

// ทุก role ดูรายชื่อสาขาได้ — เพิ่ม/แก้/ลบ เฉพาะ admin
router.use(authenticate);

router.get('/', asyncHandler(ctrl.list));
router.post('/', authorize('admin'), asyncHandler(ctrl.create));
router.put('/:id', authorize('admin'), asyncHandler(ctrl.update));
router.delete('/:id', authorize('admin'), asyncHandler(ctrl.remove));

module.exports = router;
