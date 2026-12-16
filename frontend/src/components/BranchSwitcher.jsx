import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getSelectedBranchId, setSelectedBranchId } from '../services/api';
import { getBranches } from '../services/branch.service';
import { t } from '../i18n';

/**
 * สาขาที่ทำงานอยู่ บน Topbar (Phase 9)
 * - admin: เลือกสาขาหรือ "ทุกสาขา" — จำต่อเครื่องแล้วโหลดหน้าใหม่ให้ทุกหน้าดึงข้อมูลของสาขาที่เลือก
 * - พนักงาน: แสดงชื่อสาขาที่ประจำ (เปลี่ยนเองไม่ได้)
 */
export default function BranchSwitcher() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [branches, setBranches] = useState([]);
  const selected = getSelectedBranchId();

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    getBranches()
      .then((list) => {
        if (!alive) return;
        setBranches(list);
        // สาขาที่เคยเลือกถูกปิด/ลบไปแล้ว -> กลับเป็นทุกสาขา (backend ก็ถือเป็นทุกสาขาอยู่แล้ว)
        if (selected && !list.some((b) => b.id === selected)) setSelectedBranchId(null);
      })
      .catch(() => {
        /* โหลดรายชื่อสาขาไม่ได้ — ซ่อนตัวเลือกไว้ */
      });
    return () => {
      alive = false;
    };
  }, [isAdmin, selected]);

  if (!isAdmin) {
    return user.branchName ? (
      <span className="hidden items-center gap-1.5 text-sm text-slate-600 md:flex" title={t('สาขาที่ประจำ')}>
        <Building2 size={16} className="text-primary-800" /> {user.branchName}
      </span>
    ) : null;
  }

  // มีสาขาเดียวไม่ต้องให้เลือก
  if (branches.length < 2) return null;

  const handleChange = (e) => {
    setSelectedBranchId(Number(e.target.value) || null);
    window.location.reload(); // ทุกหน้าโหลดข้อมูลใหม่ตามสาขาที่เลือก
  };

  return (
    <label className="flex items-center gap-1.5" title={t('สาขาที่ทำงานอยู่')}>
      <Building2 size={16} className="hidden text-primary-800 sm:block" />
      <span className="sr-only">{t('สาขาที่ทำงานอยู่')}</span>
      <select
        className="max-w-[9rem] rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-primary-600 sm:max-w-[12rem]"
        value={branches.some((b) => b.id === selected) ? selected : ''}
        onChange={handleChange}
      >
        <option value="">{t('ทุกสาขา')}</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}
