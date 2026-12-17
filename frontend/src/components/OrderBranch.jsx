import { Building2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

/** admin โหมด "ทุกสาขา" (currentBranchId = null จาก /auth/me) เห็นออเดอร์ปนกันหลายสาขา (เลขออเดอร์ซ้ำได้) จึงต้องแสดงชื่อสาขากำกับ */
export function useShowOrderBranch() {
  const { user } = useAuth();
  return user?.role === 'admin' && user.currentBranchId == null;
}

/** ป้ายชื่อสาขาของออเดอร์ — แสดงเฉพาะ admin โหมดทุกสาขา (Phase 9.2) */
export default function OrderBranch({ order, className = '' }) {
  const show = useShowOrderBranch();
  if (!show || !order?.branchName) return null;
  return (
    <span className={`badge bg-sky-50 align-middle text-sky-800 ${className}`}>
      <Building2 size={12} /> {order.branchName}
    </span>
  );
}
