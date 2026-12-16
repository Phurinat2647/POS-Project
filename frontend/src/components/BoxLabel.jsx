import { Tag } from 'lucide-react';
import Barcode from './Barcode';
import { optionText } from './OrderItems';
import { LABEL_SIZES, boxCode } from '../utils/boxLabels';
import { ORDER_TYPE } from '../utils/labels';
import { localName, t } from '../i18n';

/**
 * ฉลากติดกล่อง 1 ดวง = 1 กล่อง — มีบาร์โค้ด "<รหัสสาขา 2 หลัก><เลขออเดอร์>-<ลำดับกล่อง>" ให้จุดส่งมอบสแกน (อ่านจาก snapshot ของรายการ)
 * ขนาดตาม size จาก LABEL_SIZES:
 * - สติ๊กเกอร์ 60x40 มม. : 1 ดวงต่อหน้า ความสูงคงที่ (ตัดข้อความที่ยาวเกินแทนการล้นไปดวงถัดไป)
 * - กระดาษใบเสร็จ 57 มม. : ต่อกันเป็นแถบ ความสูงตามเนื้อหา ตัวใหญ่เต็มความกว้าง คั่นด้วยเส้นประให้ฉีก
 * box: { item, no, total } จาก buildBoxLabels()
 */
export default function BoxLabel({ box, order, size = LABEL_SIZES.sticker }) {
  const { item, no, total } = box;
  const code = boxCode(order, no);
  const place = order.orderType === 'dine_in' && order.tableNo ? t('โต๊ะ {0}', [order.tableNo]) : ORDER_TYPE[order.orderType];
  const detail = [item.options.length > 0 && optionText(item.options), item.note && `* ${item.note}`].filter(Boolean);
  const strip = !size.heightMm;

  if (strip) {
    return (
      <article
        style={{ width: `${size.widthMm}mm`, paddingLeft: `${size.padXMm}mm`, paddingRight: `${size.padXMm}mm` }}
        className="box-border border border-dashed border-slate-400 bg-white pt-[2mm] pb-[3mm] text-[13px] leading-tight text-black print:break-inside-avoid print:border-0 print:border-b-2 print:border-black"
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[26px] leading-none font-bold">#{order.orderNo.split('-')[1]}</span>
          <span className="shrink-0 text-[22px] leading-none font-bold">
            <Tag size={14} className="mr-0.5 inline" />
            {no}/{total}
          </span>
        </div>
        <p className="mt-0.5 text-[14px] font-semibold">{place}</p>
        <hr className="my-1 border-t-2 border-dashed border-black" />
        <p className="text-center text-[22px] leading-tight font-bold">{localName(item, 'menuName')}</p>
        {detail.length > 0 && <p className="mt-0.5 text-center text-[15px] font-semibold">{detail.join(' ')}</p>}
        {order.note && <p className="mt-0.5 text-center text-[13px]">{t('หมายเหตุ:')} {order.note}</p>}
        <div className="mt-1.5 flex flex-col items-center">
          <Barcode value={code} heightMm={14} moduleMm={0.3} />
          <span className="text-[12px] tracking-wide">{code}</span>
        </div>
      </article>
    );
  }

  return (
    <article
      style={{ width: `${size.widthMm}mm`, height: `${size.heightMm}mm`, paddingLeft: `${size.padXMm}mm`, paddingRight: `${size.padXMm}mm` }}
      className="box-border flex flex-col overflow-hidden border border-dashed border-slate-400 bg-white py-[1.5mm] text-[10px] leading-tight text-black print:break-after-page print:border-0 print:last:break-after-auto"
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[13px] font-bold">#{order.orderNo.split('-')[1]}</span>
        <span className="min-w-0 flex-1 truncate">{place}</span>
        <span className="shrink-0 text-[12px] font-bold">
          <Tag size={9} className="mr-0.5 inline" />
          {no}/{total}
        </span>
      </div>
      <hr className="my-[0.5mm] border-t border-dashed border-black/60" />
      <div className="flex min-h-0 flex-1 flex-col justify-center text-center">
        <p className="line-clamp-2 text-[15px] leading-tight font-bold">{localName(item, 'menuName')}</p>
        {detail.length > 0 && <p className="mt-0.5 line-clamp-2 text-[10px] font-semibold">{detail.join(' ')}</p>}
        {order.note && <p className="truncate text-[9px]">{t('หมายเหตุ:')} {order.note}</p>}
      </div>
      <div className="flex flex-col items-center">
        <Barcode value={code} heightMm={7} />
        <span className="text-[8px] tracking-wide">{code}</span>
      </div>
    </article>
  );
}
