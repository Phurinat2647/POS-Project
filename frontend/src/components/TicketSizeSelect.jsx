import { Printer } from 'lucide-react';
import { TICKET_SIZES, saveTicketSize } from '../utils/kitchenTicket';
import { t } from '../i18n';

/**
 * เลือกขนาดใบสั่งครัวของเครื่องนี้ (80 มม. / 57 มม.) — จำไว้ใน localStorage
 * ใช้ที่หน้า POS (พิมพ์อัตโนมัติเมื่อส่งออเดอร์), หน้าครัว และหน้าใบสั่งครัว
 */
export default function TicketSizeSelect({ value, onChange, className = '' }) {
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-sm text-slate-600 ${className}`}
      title={t('ขนาดกระดาษใบสั่งครัวของเครื่องนี้')}
    >
      <Printer size={15} className="shrink-0" />
      <span className="whitespace-nowrap">{t('ใบสั่งครัว')}</span>
      <select
        className="input w-auto px-2 py-1.5 text-sm"
        value={value.key}
        onChange={(e) => {
          saveTicketSize(e.target.value);
          onChange(TICKET_SIZES[e.target.value]);
        }}
        aria-label={t('ขนาดกระดาษใบสั่งครัว')}
      >
        {Object.values(TICKET_SIZES).map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}
