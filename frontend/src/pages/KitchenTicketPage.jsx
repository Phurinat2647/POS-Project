import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer, X } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/States';
import TicketSizeSelect from '../components/TicketSizeSelect';
import { optionText } from '../components/OrderItems';
import { getOrder } from '../services/order.service';
import { formatDateTime } from '../utils/format';
import { loadTicketSize } from '../utils/kitchenTicket';
import { ORDER_TYPE } from '../utils/labels';
import { localName, t } from '../i18n';

/**
 * ใบสั่งครัว (ไม่มีราคา) เน้นชื่อเมนู ตัวเลือก หมายเหตุ ให้อ่านง่ายหน้าเตา — ขนาดตามที่เลือกในเครื่อง (utils/kitchenTicket.js)
 * - 80 มม. : หน้าละ 80x80 มม. รายการเยอะเกิน 1 แผ่นจะต่อแผ่นถัดไปโดยไม่ตัดกลางรายการ
 * - 57 มม. : กระดาษม้วนใบเสร็จ (พื้นที่พิมพ์ ~48 มม.) ความยาวตามเนื้อหา (วัดความสูงจริง เพราะ Chrome ไม่รองรับ auto)
 * ?print=1 สั่งพิมพ์อัตโนมัติเมื่อโหลดเสร็จ (ใช้จาก utils/kitchenTicket.js ผ่าน iframe)
 * ข้อมูลอ่านจาก snapshot ของออเดอร์
 */
export default function KitchenTicketPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [size, setSize] = useState(loadTicketSize);
  const [heightMm, setHeightMm] = useState(100);
  const ticketRef = useRef(null);
  const printed = useRef(false);
  const embedded = window.self !== window.top;

  useEffect(() => {
    getOrder(id)
      .then(setOrder)
      .catch((err) => setError(err.userMessage));
  }, [id]);

  // กระดาษ 57 มม.: วัดความสูงใบ (มม.) ให้พิมพ์พอดี 1 หน้า ไม่เปลืองกระดาษ
  useEffect(() => {
    if (!ticketRef.current) return;
    setHeightMm(Math.ceil((ticketRef.current.getBoundingClientRect().height * 25.4) / 96) + 2);
  }, [order, size]);

  useEffect(() => {
    if (order && params.get('print') === '1' && !printed.current) {
      printed.current = true;
      setTimeout(() => window.print(), 300);
    }
  }, [order, params]);

  if (error) return <ErrorState message={error} />;
  if (!order) return <LoadingState />;

  const place = order.orderType === 'dine_in' && order.tableNo ? t('โต๊ะ {0}', [order.tableNo]) : ORDER_TYPE[order.orderType];
  const count = order.items.reduce((s, i) => s + i.quantity, 0);
  const narrow = size.key === 'w57';
  const pageCss = narrow ? `@page { size: 57mm ${heightMm}mm; margin: 0; }` : '@page { size: 80mm 80mm; margin: 3mm; }';

  return (
    <div className="min-h-full bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{`@media print { ${pageCss} html, body { margin: 0; } }`}</style>

      {!embedded && (
        <div className="mx-auto mb-4 flex flex-wrap items-center justify-center gap-2 print:hidden">
          <TicketSizeSelect value={size} onChange={setSize} />
          <button className="btn-primary" onClick={() => window.print()}>
            <Printer size={16} /> {t('พิมพ์ใบสั่งครัว')}
          </button>
          <button className="btn-outline" onClick={() => window.close()}>
            <X size={16} /> {t('ปิด')}
          </button>
        </div>
      )}

      <article
        ref={ticketRef}
        className={`mx-auto box-border bg-white ${narrow ? 'text-[14px]' : 'text-[12px]'} leading-snug text-black shadow print:shadow-none ${
          narrow ? 'w-[57mm] px-[1mm] py-[2mm]' : 'min-h-[80mm] w-[80mm] p-[3mm] print:min-h-0 print:w-auto print:p-0'
        }`}
      >
        <header className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold">{t('ใบสั่งครัว')}</p>
            <p className={`${narrow ? 'text-[28px]' : 'text-[24px]'} leading-none font-bold`}>#{order.orderNo.split('-')[1]}</p>
          </div>
          <p className={`pt-2.5 text-right ${narrow ? 'text-[19px]' : 'text-[17px]'} leading-tight font-bold`}>{place}</p>
        </header>
        <div className={`mt-0.5 flex gap-x-2 ${narrow ? 'text-[12px]' : 'text-[10px]'} ${narrow ? 'flex-col' : 'justify-between'}`}>
          <span>
            {order.orderNo}
            {order.branchName && ` · ${order.branchName}`}
          </span>
          <span>{formatDateTime(order.createdAt)}</span>
        </div>
        {order.cashierName && <p className={narrow ? 'text-[12px]' : 'text-[10px]'}>{t('พนักงาน:')} {order.cashierName}</p>}
        <hr className="my-1 border-t-2 border-dashed border-black" />

        <ul className="space-y-1">
          {order.items.map((i) => (
            <li key={i.id} className="break-inside-avoid">
              <p className={`${narrow ? 'text-[18px]' : 'text-[15px]'} leading-tight font-bold`}>
                {i.quantity} × {localName(i, 'menuName')}
              </p>
              {i.options.length > 0 && (
                <p className={`pl-5 ${narrow ? 'text-[14px]' : 'text-[12px]'} leading-tight`}>+ {optionText(i.options)}</p>
              )}
              {i.note && <p className={`pl-5 ${narrow ? 'text-[15px]' : 'text-[13px]'} leading-tight font-bold`}>* {i.note}</p>}
            </li>
          ))}
        </ul>

        {order.note && (
          <p className="mt-2 break-inside-avoid border-2 border-black px-1.5 py-1 text-[13px] font-semibold">{t('หมายเหตุ:')} {order.note}</p>
        )}
        <hr className="my-1 border-t-2 border-dashed border-black" />
        <p className={`text-center ${narrow ? 'text-[13px]' : 'text-[11px]'}`}>{t('รวม')} {count} {t('รายการ')}</p>
      </article>
    </div>
  );
}
