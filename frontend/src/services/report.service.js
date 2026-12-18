import api from './api';

/**
 * รายงานยอดขาย from..to (YYYY-MM-DD รวมทั้งสองวัน)
 * branchId: ไม่ส่ง = สาขาที่ทำงานอยู่ (X-Branch-Id), 'all' = ทุกสาขา, ตัวเลข = สาขานั้น (admin)
 */
export const getSalesReport = async ({ from, to, branchId }) =>
  (await api.get('/reports/sales', { params: { from, to, ...(branchId != null && branchId !== '' ? { branchId } : {}) } })).data.data;
