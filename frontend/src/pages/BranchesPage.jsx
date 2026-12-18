import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Modal from '../components/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { createBranch, deleteBranch, getBranches, updateBranch } from '../services/branch.service';
import { confirmDelete, showError, toastSuccess } from '../utils/alert';
import { t } from '../i18n';

const EMPTY = { name: '', address: '', phone: '', promptpayId: null, vatEnabled: null, vatRate: null, isActive: true };

/** VAT ของสาขา: shop = ใช้ค่าของร้าน (null), on/off = ทับค่าของร้าน (Phase 9.4) */
const vatMode = (b) => (b.vatEnabled == null ? 'shop' : b.vatEnabled ? 'on' : 'off');

/** จัดการสาขา (admin) — Phase 9: เมนู/ราคาใช้ร่วมกันทุกสาขา, พนักงานประจำ 1 สาขา */
export default function BranchesPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState(null); // null = ปิด, EMPTY = เพิ่ม, {id..} = แก้ไข

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await getBranches({ includeInactive: showInactive }));
    } catch (err) {
      setError(err.userMessage);
    } finally {
      setLoading(false);
    }
  }, [showInactive]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async (b) => {
    if (b.userCount > 0) {
      showError(t('สาขา "{0}" ยังมีพนักงานประจำ {1} คน กรุณาย้ายพนักงานไปสาขาอื่นก่อน', [b.name, b.userCount]), t('ไม่สามารถลบได้'));
      return;
    }
    if (!(await confirmDelete(t('ลบสาขา "{0}"?', [b.name]), t('การลบไม่สามารถย้อนกลับได้')))) return;
    try {
      const res = await deleteBranch(b.id);
      toastSuccess(res.message);
      load();
    } catch (err) {
      showError(err.userMessage);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t('สาขา')}
        description={t('เมนูและราคาใช้ร่วมกันทุกสาขา — กำหนดสาขาที่พนักงานประจำได้ที่หน้า "ผู้ใช้งาน"')}
        actions={
          <button className="btn-primary" onClick={() => setEditing(EMPTY)}>
            <Plus size={16} /> {t('เพิ่มสาขา')}
          </button>
        }
      />

      <div className="card overflow-hidden">
        <div className="flex items-center justify-end border-b border-slate-200 px-4 py-2.5">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-primary-800" />
            {t('แสดงสาขาที่ปิดใช้งาน')}
          </label>
        </div>

        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState text={t('ยังไม่มีสาขา')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t('ชื่อสาขา')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('เบอร์โทร')}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{t('พนักงาน')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('สถานะ')}</th>
                  <th className="w-24 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((b) => (
                  <tr key={b.id} className={b.isActive ? '' : 'bg-slate-50 text-slate-400'}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{b.name}</div>
                      {b.address && <div className="text-xs text-slate-500">{b.address}</div>}
                      {(b.promptpayId || b.vatEnabled != null) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {b.promptpayId && <span className="badge bg-sky-100 text-sky-800">PromptPay {b.promptpayId}</span>}
                          {b.vatEnabled != null && (
                            <span className="badge bg-amber-100 text-amber-800">
                              {b.vatEnabled ? t('VAT {0}%', [b.vatRate ?? t('ตามร้าน')]) : t('ไม่คิด VAT')}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{b.phone || '-'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{b.userCount}</td>
                    <td className="px-4 py-3">
                      <span className={`badge ${b.isActive ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'}`}>
                        {b.isActive ? t('ใช้งาน') : t('ปิดใช้งาน')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button className="btn-icon" onClick={() => setEditing(b)} aria-label={t('แก้ไข {0}', [b.name])} title={t('แก้ไข')}>
                          <Pencil size={16} />
                        </button>
                        <button
                          className="btn-icon hover:text-danger"
                          onClick={() => handleDelete(b)}
                          aria-label={t('ลบ {0}', [b.name])}
                          title={t('ลบ')}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <BranchForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function BranchForm({ initial, onClose, onSaved }) {
  const isEdit = !!initial.id;
  const [form, setForm] = useState({
    name: initial.name,
    address: initial.address || '',
    phone: initial.phone || '',
    promptpayId: initial.promptpayId || '',
    vatMode: vatMode(initial),
    vatRate: initial.vatRate ?? '',
    isActive: initial.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return setError(t('กรุณากรอกชื่อสาขา'));
    setSaving(true);
    setError(null);
    try {
      const { vatMode: mode, ...rest } = form;
      const payload = {
        ...rest,
        vatEnabled: mode === 'shop' ? null : mode === 'on',
        vatRate: mode === 'on' && form.vatRate !== '' ? form.vatRate : null, // ว่าง = อัตราของร้าน
      };
      const res = isEdit ? await updateBranch(initial.id, payload) : await createBranch(payload);
      toastSuccess(res.message);
      onSaved();
    } catch (err) {
      setError(err.userMessage);
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={isEdit ? t('แก้ไขสาขา') : t('เพิ่มสาขา')}
      onClose={onClose}
      busy={saving}
      size="sm"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={saving}>
            {t('ยกเลิก')}
          </button>
          <button className="btn-primary" type="submit" form="branch-form" disabled={saving}>
            {saving ? t('กำลังบันทึก...') : t('บันทึก')}
          </button>
        </>
      }
    >
      <form id="branch-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <div role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-danger">{error}</div>}
        <div>
          <label className="label" htmlFor="branch-name">{t('ชื่อสาขา *')}</label>
          <input id="branch-name" className="input" value={form.name} onChange={set('name')} maxLength={100} autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="branch-address">{t('ที่อยู่')}</label>
          <input id="branch-address" className="input" value={form.address} onChange={set('address')} maxLength={255} />
        </div>
        <div>
          <label className="label" htmlFor="branch-phone">{t('เบอร์โทร')}</label>
          <input id="branch-phone" type="tel" className="input" value={form.phone} onChange={set('phone')} maxLength={20} />
          <p className="mt-1 text-xs text-slate-500">{t('ที่อยู่/เบอร์โทรแสดงบนใบเสร็จของสาขา — ว่างไว้ = ใช้ของร้าน (หน้าตั้งค่าร้าน)')}</p>
        </div>
        <div>
          <label className="label" htmlFor="branch-promptpay">{t('PromptPay ของสาขา')}</label>
          <input
            id="branch-promptpay"
            className="input"
            inputMode="numeric"
            value={form.promptpayId}
            onChange={set('promptpayId')}
            maxLength={30}
            placeholder={t('ว่าง = ใช้ PromptPay ของร้าน')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="branch-vat">{t('VAT ของสาขา')}</label>
            <select id="branch-vat" className="input" value={form.vatMode} onChange={set('vatMode')}>
              <option value="shop">{t('ตามค่าของร้าน')}</option>
              <option value="on">{t('คิด VAT')}</option>
              <option value="off">{t('ไม่คิด VAT')}</option>
            </select>
          </div>
          {form.vatMode === 'on' && (
            <div>
              <label className="label" htmlFor="branch-vat-rate">{t('อัตรา VAT (%)')}</label>
              <input
                id="branch-vat-rate"
                type="number"
                min="0.01"
                max="30"
                step="0.01"
                className="input"
                value={form.vatRate}
                onChange={set('vatRate')}
                placeholder={t('ตามร้าน')}
              />
            </div>
          )}
        </div>
        {isEdit && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={set('isActive')} className="accent-primary-800" />
            {t('เปิดใช้งาน')}
          </label>
        )}
      </form>
    </Modal>
  );
}
