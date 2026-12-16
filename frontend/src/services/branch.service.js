import api from './api';

/** สาขา (Phase 9) — ทุก role ดูรายชื่อได้, เพิ่ม/แก้/ลบ เฉพาะ admin */
export const getBranches = async ({ includeInactive = false } = {}) => {
  const { data } = await api.get('/branches', { params: includeInactive ? { includeInactive: 1 } : {} });
  return data.data;
};

/** payload: { name, address, phone } */
export const createBranch = async (payload) => (await api.post('/branches', payload)).data;

/** payload: { name, address, phone, isActive } */
export const updateBranch = async (id, payload) => (await api.put(`/branches/${id}`, payload)).data;

export const deleteBranch = async (id) => (await api.delete(`/branches/${id}`)).data;
