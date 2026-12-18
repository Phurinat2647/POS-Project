import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer, X } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/States';
import { getSalesReport } from '../services/report.service';
import { getSettings } from '../services/settings.service';
import { formatCurrency, formatDateTime, formatNumber, formatShortDate } from '../utils/format';
import { ORDER_TYPE } from '../utils/labels';
import { getLocale, localName, t } from '../i18n';

const METHOD_LABEL = { cash: t('เงินสด'), promptpay: 'PromptPay' };

const thaiDate = (ymd) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString(getLocale(), { year: 'numeric', month: 'long', day: 'numeric' });

/**
 * รายงานยอดขายสำหรับพิมพ์ / บันทึกเป็น PDF (กระดาษ A4) — เปิดในแท็บใหม่จากหน้ารายงาน
 *   /reports/print?from=YYYY-MM-DD&to=YYYY-MM-DD&branch=<id|all>&print=1 (ไม่มี branch = สาขาที่ทำงานอยู่)
 * ใช้ข้อมูลชุดเดียวกับหน้ารายงาน (นับเฉพาะออเดอร์ที่ชำระแล้ว ตามวันที่ชำระ)
 */
export default function ReportPrintPage() {
  const [params] = useSearchParams();
  const from = params.get('from');
  const to = params.get('to') || from;
  const branch = params.get('branch') || undefined;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const printed = useRef(false);

  useEffect(() => {
    if (!from) {
      setError(t('ไม่ได้ระบุช่วงวันที่'));
      return;
    }
    Promise.all([getSalesReport({ from, to, branchId: branch }), getSettings({ scope: 'shop' })])
      .then(([report, shop]) => setData({ report, shop }))
      .catch((err) => setError(err.userMessage));
  }, [from, to, branch]);

  useEffect(() => {
    if (data && params.get('print') === '1' && !printed.current) {
      printed.current = true;
      setTimeout(() => window.print(), 300);
    }
  }, [data, params]);

  useEffect(() => {
    if (from) document.title = t('รายงานยอดขาย {0}', [from === to ? from : `${from}_${to}`]);
  }, [from, to]);

  if (error) return <ErrorState message={error} />;
  if (!data) return <LoadingState />;

  const { report, shop } = data;
  const s = report.summary;
  const singleDay = report.range.from === report.range.to;
  const allBranches = !report.branch;
  const showBranches = allBranches && report.byBranch.length > 1;
  const rangeText = singleDay ? thaiDate(report.range.from) : `${thaiDate(report.range.from)} – ${thaiDate(report.range.to)}`;

  return (
    <div className="min-h-full bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{'@media print { @page { size: A4; margin: 12mm; } }'}</style>

      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-center gap-2 px-4 print:hidden">
        <button className="btn-primary" onClick={() => window.print()}>
          <Printer size={16} /> {t('พิมพ์ / บันทึกเป็น PDF')}
        </button>
        <button className="btn-outline" onClick={() => window.close()}>
          <X size={16} /> {t('ปิด')}
        </button>
        <p className="w-full text-center text-xs text-slate-500">
          {t('บันทึกเป็นไฟล์ PDF: กดพิมพ์ แล้วเลือกเครื่องพิมพ์ปลายทางเป็น “บันทึกเป็น PDF” (Save as PDF)')}
        </p>
      </div>

      <article className="mx-auto w-[210mm] max-w-full bg-white px-10 py-8 text-[12px] leading-relaxed text-black shadow print:w-full print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-3">
          <div>
            <h1 className="text-lg font-bold">{shop.shopName}</h1>
            {shop.shopAddress && <p className="text-slate-600">{shop.shopAddress}</p>}
            {shop.shopPhone && <p className="text-slate-600">{t('โทร')} {shop.shopPhone}</p>}
          </div>
          <div className="text-right">
            <h2 className="text-base font-bold">{t('รายงานยอดขาย')}</h2>
            <p className="font-semibold">{report.branch ? t('สาขา: {0}', [report.branch.name]) : t('ทุกสาขา (รวม)')}</p>
            <p>{rangeText}</p>
            <p className="text-[10px] text-slate-500">{t('พิมพ์เมื่อ')} {formatDateTime(new Date())}</p>
          </div>
        </header>

        <Section title={t('สรุป')}>
          <div className="grid grid-cols-4 gap-2">
            <Stat label={t('ยอดขายสุทธิ')} value={formatCurrency(s.netSales)} strong />
            <Stat label={t('จำนวนบิล')} value={formatNumber(s.bills)} />
            <Stat label={t('เฉลี่ยต่อบิล')} value={formatCurrency(s.averagePerBill)} />
            <Stat label={t('จำนวนจาน/แก้ว')} value={formatNumber(s.itemsSold)} />
          </div>
          <table className="mt-3 w-full">
            <tbody>
              <KV label={t('ยอดก่อนส่วนลด')} value={formatCurrency(s.grossSales)} />
              <KV label={t('ส่วนลดรวม')} value={`- ${formatCurrency(s.discount)}`} />
              {s.vat > 0 && <KV label={t('VAT รวม')} value={`+ ${formatCurrency(s.vat)}`} />}
              <KV label={t('ยอดขายสุทธิ')} value={formatCurrency(s.netSales)} bold />
              <KV label={t('ออเดอร์ที่ยกเลิก ({0} ออเดอร์)', [formatNumber(s.cancelledOrders)])} value={formatCurrency(s.cancelledAmount)} muted />
              <KV label={t('ออเดอร์ค้างชำระ ({0} ออเดอร์) — ไม่นับในยอดขาย', [formatNumber(s.unpaidOrders)])} value={formatCurrency(s.unpaidAmount)} muted />
            </tbody>
          </table>
        </Section>

        {showBranches && (
          <Section title={t('แยกตามสาขา')}>
            <Table
              head={[t('สาขา'), t('บิล'), t('เฉลี่ยต่อบิล'), t('ส่วนลด'), 'VAT', t('ยอดขายสุทธิ')]}
              rows={report.byBranch.map((b) => [
                b.branchName,
                formatNumber(b.bills),
                formatCurrency(b.averagePerBill),
                formatCurrency(b.discount),
                formatCurrency(b.vat),
                formatCurrency(b.netSales),
              ])}
            />
          </Section>
        )}

        <div className="grid grid-cols-2 gap-6">
          <Section title={t('แยกตามวิธีชำระเงิน')}>
            <Table
              head={[t('วิธีชำระ'), t('บิล'), t('ยอดขาย')]}
              rows={report.byMethod.map((m) => [METHOD_LABEL[m.method] || m.method, formatNumber(m.bills), formatCurrency(m.sales)])}
            />
          </Section>
          <Section title={t('แยกตามหมวดหมู่ (ก่อนส่วนลด)')}>
            <Table
              head={[t('หมวดหมู่'), t('จำนวน'), t('ยอดขาย')]}
              rows={report.byCategory.map((c) => [c.name || '-', formatNumber(c.quantity), formatCurrency(c.sales)])}
              empty={t('ไม่มีข้อมูล')}
            />
          </Section>
        </div>

        {!singleDay && (
          <Section title={t('ยอดขายรายวัน')}>
            <Table
              head={[t('วันที่'), t('บิล'), t('ยอดขาย')]}
              rows={report.daily.map((d) => [formatShortDate(d.date), formatNumber(d.bills), formatCurrency(d.sales)])}
            />
          </Section>
        )}

        <Section title={t('ยอดขายรายเมนู (ก่อนส่วนลด)')}>
          <Table
            head={['#', t('เมนู'), t('หมวดหมู่'), t('จำนวน'), t('ยอดขาย')]}
            rows={report.topMenus.map((m, i) => [i + 1, localName(m), m.category || '-', formatNumber(m.quantity), formatCurrency(m.sales)])}
            empty={t('ไม่มีรายการขาย')}
          />
        </Section>

        <Section title={t('รายการบิล ({0} บิล)', [formatNumber(report.orders.length)])}>
          <Table
            head={[t('เลขออเดอร์'), ...(showBranches ? [t('สาขา')] : []), t('วันเวลาชำระ'), t('ประเภท'), t('รายการ'), t('ยอดรวม'), t('ส่วนลด'), 'VAT', t('สุทธิ'), t('ชำระด้วย')]}
            rows={report.orders.map((o) => [
              o.orderNo,
              ...(showBranches ? [o.branchName] : []),
              formatDateTime(o.paidAt),
              o.orderType === 'dine_in' && o.tableNo ? t('โต๊ะ {0}', [o.tableNo]) : ORDER_TYPE[o.orderType],
              formatNumber(o.itemCount),
              formatCurrency(o.subtotal),
              o.discount ? formatCurrency(o.discount) : '-',
              o.vatAmount ? formatCurrency(o.vatAmount) : '-',
              formatCurrency(o.total),
              METHOD_LABEL[o.method] || o.method,
            ])}
            empty={t('ไม่มีบิลที่ชำระแล้วในช่วงนี้')}
          />
        </Section>

        <footer className="mt-6 border-t border-slate-300 pt-2 text-[10px] text-slate-500">
          {t('นับเฉพาะออเดอร์ที่ชำระเงินแล้ว ตามวันที่ชำระ · ยอดสุทธิรวม VAT · ยอดแยกหมวด/เมนูเป็นยอดก่อนส่วนลดท้ายบิลและไม่รวม VAT')}
        </footer>
      </article>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-5 break-inside-avoid-page">
      <h3 className="mb-1.5 text-[13px] font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Stat({ label, value, strong }) {
  return (
    <div className="rounded border border-slate-300 px-3 py-2">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={`tabular-nums ${strong ? 'text-[15px] font-bold' : 'text-[13px] font-semibold'}`}>{value}</div>
    </div>
  );
}

function KV({ label, value, bold, muted }) {
  return (
    <tr className={`${bold ? 'font-bold' : ''} ${muted ? 'text-slate-500' : ''}`}>
      <td className="py-0.5">{label}</td>
      <td className="py-0.5 text-right tabular-nums">{value}</td>
    </tr>
  );
}

/** ตาราง: คอลัมน์แรกชิดซ้าย ที่เหลือชิดขวา (ตัวเลข) ยกเว้นคอลัมน์ข้อความ */
function Table({ head, rows, empty = t('ไม่มีข้อมูล') }) {
  const textCols = new Set(head.map((h, i) => ([t('เมนู'), t('หมวดหมู่'), t('ประเภท'), t('ชำระด้วย'), t('วันเวลาชำระ'), t('สาขา')].includes(h) || i === 0 ? i : -1)));
  return (
    <table className="w-full border-collapse">
      <thead className="table-header-group">
        <tr className="border-b border-slate-400 text-[11px] text-slate-600">
          {head.map((h, i) => (
            <th key={h} className={`px-1.5 py-1 font-semibold ${textCols.has(i) ? 'text-left' : 'text-right'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={head.length} className="px-1.5 py-2 text-center text-slate-500">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((r, ri) => (
            <tr key={ri} className="break-inside-avoid border-b border-slate-200">
              {r.map((c, ci) => (
                <td key={ci} className={`px-1.5 py-1 ${textCols.has(ci) ? 'text-left' : 'text-right tabular-nums'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
