import api from './api';

/** params: { categoryId, status, search } */
export const getMenus = async (params = {}) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  const { data } = await api.get('/menus', { params: clean });
  return data.data;
};

export const getMenu = async (id) => (await api.get(`/menus/${id}`)).data.data;

/** แปลงข้อมูลฟอร์มเป็น FormData (รองรับรูปภาพ) */
function toFormData({ categoryId, name, nameEn, description, price, status, imageFile, removeImage }) {
  const fd = new FormData();
  fd.append('categoryId', categoryId);
  fd.append('name', name);
  fd.append('nameEn', nameEn || '');
  fd.append('description', description || '');
  fd.append('price', price);
  if (status) fd.append('status', status); // สถานะของสาขาที่ทำงานอยู่ — โหมดทุกสาขาไม่ส่ง
  if (imageFile) fd.append('image', imageFile);
  if (removeImage) fd.append('removeImage', 'true');
  return fd;
}

export const createMenu = async (form) => (await api.post('/menus', toFormData(form))).data;

export const updateMenu = async (id, form) => (await api.put(`/menus/${id}`, toFormData(form))).data;

export const updateMenuStatus = async (id, status) => (await api.patch(`/menus/${id}/status`, { status })).data;

/** ต้นทุนอื่นต่อจาน (admin) -> { data: costing } */
export const setMenuExtraCost = async (id, extraCost) => (await api.patch(`/menus/${id}/extra-cost`, { extraCost })).data;

export const deleteMenu = async (id) => (await api.delete(`/menus/${id}`)).data;

/** สูตรอาหาร: [{ ingredientId, name, unit, quantity, stock, isActive }] */
export const getMenuRecipe = async (id) => (await api.get(`/menus/${id}/recipe`)).data.data;

/** items: [{ ingredientId, quantity }] — แทนที่สูตรทั้งหมด */
export const saveMenuRecipe = async (id, items) => (await api.put(`/menus/${id}/recipe`, { items })).data;
