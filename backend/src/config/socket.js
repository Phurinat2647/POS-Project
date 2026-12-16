const { Server } = require('socket.io');
const env = require('./env');
const { verifyToken } = require('../utils/jwt');

let io = null;

/**
 * เริ่มต้น Socket.IO (แจ้งเตือนออเดอร์ใหม่/เปลี่ยนสถานะแบบ Real-time — ดู emitEvent)
 * ต้องส่ง JWT มาตอนเชื่อมต่อ: io({ auth: { token } })
 * socket ที่ผ่านการยืนยันจะเข้าห้อง `role:<role>` เช่น role:kitchen
 * และห้องสาขา (Phase 9.2): พนักงาน = `branch:<สาขาที่ประจำ>`,
 * admin = `branch:<id>` ตามที่เลือกที่ Topbar (ส่งมาใน auth.branchId) หรือ `branch:all` ถ้าเลือก "ทุกสาขา"
 */
function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.clientUrls, credentials: true },
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('กรุณาเข้าสู่ระบบ'));
    try {
      const payload = verifyToken(token);
      // require ตอนใช้งาน เพื่อเลี่ยง circular dependency กับ database/env ตอนเริ่มระบบ
      const { findActiveUserById } = require('../services/auth.service');
      const user = await findActiveUserById(Number(payload.sub));
      if (!user) return next(new Error('บัญชีนี้ไม่พร้อมใช้งาน'));
      socket.data.user = user;
      socket.data.branchId = await resolveSocketBranch(user, socket.handshake.auth?.branchId);
      next();
    } catch {
      next(new Error('Token ไม่ถูกต้องหรือหมดอายุ'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join(`role:${user.role}`);
    socket.join(branchRoom(socket.data.branchId));
    if (env.nodeEnv === 'development') {
      console.log(`[socket] connected ${socket.id} (${user.username}/${user.role})`);
    }
  });

  return io;
}

const ALL_BRANCHES_ROOM = 'branch:all';
const branchRoom = (branchId) => (branchId == null ? ALL_BRANCHES_ROOM : `branch:${branchId}`);

/** สาขาของ socket — กติกาเดียวกับ resolveBranchId ใน middlewares/auth.js (พนักงานเลือกเองไม่ได้) */
async function resolveSocketBranch(user, requested) {
  if (user.role !== 'admin') return user.branchId;
  const id = Number(requested);
  if (!Number.isInteger(id) || id <= 0) return null;
  const { findActiveId } = require('../services/branch.service');
  return findActiveId(id);
}

function getIO() {
  if (!io) throw new Error('Socket.IO ยังไม่ได้ถูก initialize');
  return io;
}

const STAFF_ROOMS = ['role:admin', 'role:cashier', 'role:kitchen'];

/**
 * ส่ง event ไปยังผู้ใช้ที่เข้าสู่ระบบ (ค่าเริ่มต้น: ทุก role)
 * เรียกหลัง commit transaction แล้วเท่านั้น — ถ้าส่งไม่สำเร็จจะไม่ทำให้ request ล้มเหลว
 *
 * Event ที่ใช้:
 *   order:created  { order }        ออเดอร์ใหม่          — ใช้ emitOrderEvent (เฉพาะสาขา)
 *   order:updated  { order }        เปลี่ยนสถานะออเดอร์  — ใช้ emitOrderEvent (เฉพาะสาขา)
 *   menu:updated   { menu }         เปลี่ยนสถานะพร้อมขาย/หมด
 */
function emitEvent(event, payload, rooms = STAFF_ROOMS) {
  if (!io) return;
  try {
    io.to(rooms).emit(event, payload);
  } catch (err) {
    console.error(`[socket] emit ${event} failed`, err);
  }
}

/**
 * event ของออเดอร์ (order:created / order:updated) ส่งเฉพาะห้องสาขาของออเดอร์ + admin โหมดทุกสาขา
 * — พนักงาน/admin ที่เลือกสาขาอื่นไม่ได้รับ (ครัวสาขาอื่นจึงไม่พิมพ์สติ๊กเกอร์ผิดสาขา)
 */
function emitOrderEvent(event, order) {
  emitEvent(event, { order }, [branchRoom(order.branchId), ALL_BRANCHES_ROOM]);
}

module.exports = { initSocket, getIO, emitEvent, emitOrderEvent, branchRoom };
