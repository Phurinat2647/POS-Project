const router = require('express').Router();

router.use('/health', require('./health.routes'));
router.use('/auth', require('./auth.routes'));
router.use('/users', require('./user.routes'));
router.use('/branches', require('./branch.routes'));
router.use('/dashboard', require('./dashboard.routes'));
router.use('/categories', require('./category.routes'));
router.use('/menus', require('./menu.routes'));
router.use('/menu-options', require('./menuOption.routes'));
router.use('/pos', require('./pos.routes'));
router.use('/orders', require('./order.routes'));
router.use('/settings', require('./settings.routes'));
router.use('/ingredients', require('./inventory.routes'));
router.use('/reports', require('./report.routes'));

module.exports = router;
