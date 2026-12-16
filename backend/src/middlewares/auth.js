const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { verifyToken } = require('../utils/jwt');
const authService = require('../services/auth.service');
const branchService = require('../services/branch.service');

/**
 * สาขาที่ request นี้ทำงานอยู่ (Phase 9) -> req.branchId
 * - cashier/kitchen: สาขาที่ประจำเสมอ (ส่ง header มาก็ไม่มีผล)
 * - admin: สาขาที่เลือกที่ Topbar ส่งมาใน header `X-Branch-Id` — ไม่ส่ง/ไม่พบ/ปิดใช้งาน = null (ทุกสาขา)
 */
async function resolveBranchId(user, header) {
  if (user.role !== 'admin') return user.branchId;
  const id = Number(header);
  if (!Number.isInteger(id) || id <= 0) return null;
  return branchService.findActiveId(id);
}

/**
 * ตรวจสอบ JWT จาก header `Authorization: Bearer <token>`
 * และโหลดผู้ใช้จาก DB ทุกครั้ง (ผู้ใช้ที่ถูกปิดหรือเปลี่ยน role จะมีผลทันที)
 * ผลลัพธ์: req.user = { id, username, fullName, role, branchId, ... }, req.branchId (สาขาที่ทำงาน — null = ทุกสาขา)
 */
const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw ApiError.unauthorized('กรุณาเข้าสู่ระบบ');

  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    throw ApiError.unauthorized(
      err.name === 'TokenExpiredError'
        ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'
        : 'Token ไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่'
    );
  }

  const user = await authService.findActiveUserById(Number(payload.sub));
  if (!user) throw ApiError.unauthorized('บัญชีนี้ไม่พร้อมใช้งาน กรุณาเข้าสู่ระบบใหม่');

  req.user = user;
  req.branchId = await resolveBranchId(user, req.headers['x-branch-id']);
  next();
});

/**
 * จำกัดสิทธิ์ตาม role — ใช้หลัง authenticate
 *   router.get('/', authenticate, authorize('admin', 'cashier'), handler)
 */
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden('คุณไม่มีสิทธิ์ใช้งานส่วนนี้'));
    next();
  };
}

module.exports = { authenticate, authorize };
