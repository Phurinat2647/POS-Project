import { LABEL_SIZES, saveLabelSize } from '../utils/boxLabels';
import { t } from '../i18n';

/**
 * เลือกขนาดสติ๊กเกอร์กล่องของเครื่องนี้ (จำไว้ใน localStorage)
 * ใช้ที่หน้าสติ๊กเกอร์ หน้าครัว และหน้าใบเสร็จ — การพิมพ์อัตโนมัติก็ใช้ขนาดนี้
 */
export default function LabelSizePicker({ value, onChange, className = '' }) {
  const change = (key) => {
    saveLabelSize(key);
    onChange(LABEL_SIZES[key]);
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('ขนาดสติ๊กเกอร์')}
      title={t('ขนาดสติ๊กเกอร์กล่องของเครื่องนี้ — ใช้ทั้งการพิมพ์เองและพิมพ์อัตโนมัติ')}
      className={`inline-flex rounded-xl border border-slate-300 bg-white p-0.5 text-sm ${className}`}
    >
      {Object.values(LABEL_SIZES).map((s) => (
        <button
          key={s.key}
          type="button"
          role="radio"
          aria-checked={value.key === s.key}
          onClick={() => change(s.key)}
          className={`rounded-lg px-3 py-1.5 transition ${value.key === s.key ? 'bg-primary-800 font-medium text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
