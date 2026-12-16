import axios from 'axios';
import { t, tApi } from '../i18n';

export const TOKEN_KEY = 'food_pos_token';
/** event ที่ยิงเมื่อ API ตอบ 401 (token หมดอายุ/ไม่ถูกต้อง) — AuthContext ฟังเพื่อออกจากระบบ */
export const UNAUTHORIZED_EVENT = 'food-pos:unauthorized';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null; // storage ไม่พร้อมใช้งาน
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage ไม่พร้อมใช้งาน */
  }
}

/** สาขาที่ admin เลือกทำงาน (Phase 9) — เก็บต่อเครื่อง, ส่งใน header X-Branch-Id; ว่าง = ทุกสาขา */
export const BRANCH_KEY = 'food_pos_branch';

export function getSelectedBranchId() {
  try {
    const id = Number(localStorage.getItem(BRANCH_KEY));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

export function setSelectedBranchId(id) {
  try {
    if (id) localStorage.setItem(BRANCH_KEY, String(id));
    else localStorage.removeItem(BRANCH_KEY);
  } catch {
    /* storage ไม่พร้อมใช้งาน */
  }
}

/**
 * Axios instance กลางสำหรับเรียก REST API
 * - แนบ JWT token อัตโนมัติ
 * - แปลง error ให้มีข้อความภาษาไทยที่อ่านง่าย (error.userMessage)
 * - 401 -> ล้าง token และแจ้ง AuthContext ให้กลับไปหน้า Login
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // backend ใช้ค่านี้เฉพาะ admin (พนักงานถูกล็อกกับสาขาที่ประจำ)
  const branchId = getSelectedBranchId();
  if (branchId) config.headers['X-Branch-Id'] = String(branchId);
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    const message =
      error.response?.data?.message ||
      (error.code === 'ECONNABORTED'
        ? t('หมดเวลาการเชื่อมต่อกับเซิร์ฟเวอร์')
        : error.response
          ? t('เกิดข้อผิดพลาด ({0})', [error.response.status])
          : t('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้'));
    error.userMessage = tApi(message); // ข้อความจาก backend เป็นภาษาไทย — แปลเมื่อเลือก EN

    // 401 จากหน้า login คือรหัสผ่านผิด ไม่ใช่ session หมดอายุ
    const isLoginRequest = error.config?.url?.includes('/auth/login');
    if (error.response?.status === 401 && !isLoginRequest) {
      setToken(null);
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { message } }));
    }
    return Promise.reject(error);
  }
);

export default api;
