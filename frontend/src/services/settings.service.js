import api from './api';

/**
 * { shopName, shopAddress, shopPhone, taxId, promptpayId, receiptFooter, vatEnabled, vatRate, branchId?, branchName? }
 * params: {} = ค่าที่ใช้จริงของสาขาที่ทำงาน (Phase 9.4), { branchId } = ของสาขาที่ระบุ (admin), { scope: 'shop' } = ค่าของร้าน (admin)
 */
export const getSettings = async (params = {}) => (await api.get('/settings', { params })).data.data;

export const updateSettings = async (payload) => (await api.put('/settings', payload)).data;
