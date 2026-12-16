import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Building2,
  Activity,
  ChartColumn,
  ChefHat,
  Package,
  Store,
  ClipboardList,
  FolderTree,
  KeyRound,
  LayoutDashboard,
  ListPlus,
  LogOut,
  PackageCheck,
  Menu,
  ShoppingCart,
  Soup,
  Users,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../contexts/AuthContext';
import { SocketProvider, useSocketStatus } from '../contexts/SocketContext';
import { ROLES } from '../utils/roles';
import { t, tApi } from '../i18n';
import LanguageSwitcher from '../components/LanguageSwitcher';
import BranchSwitcher from '../components/BranchSwitcher';

/**
 * เมนูใน Sidebar — roles ว่าง = ทุก role
 * เพิ่มรายการของโมดูลใหม่ที่นี่เมื่อพัฒนาเสร็จ
 */
const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true, roles: [ROLES.ADMIN, ROLES.CASHIER] },
  { to: '/pos', label: t('ขายหน้าร้าน (POS)'), icon: ShoppingCart, roles: [ROLES.ADMIN, ROLES.CASHIER] },
  { to: '/orders', label: t('ออเดอร์'), icon: ClipboardList, roles: [ROLES.ADMIN, ROLES.CASHIER] },
  { to: '/kitchen', label: t('ครัว'), icon: ChefHat },
  { to: '/handover', label: t('ส่งมอบ'), icon: PackageCheck, roles: [ROLES.ADMIN, ROLES.CASHIER] },
  { to: '/inventory', label: t('คลังวัตถุดิบ'), icon: Package, roles: [ROLES.ADMIN, ROLES.KITCHEN] },
  { to: '/reports', label: t('รายงานยอดขาย'), icon: ChartColumn, roles: [ROLES.ADMIN] },
  { to: '/menus', label: t('เมนูอาหาร'), icon: Soup },
  { to: '/categories', label: t('หมวดหมู่'), icon: FolderTree, roles: [ROLES.ADMIN] },
  { to: '/menu-options', label: t('ตัวเลือกเมนู'), icon: ListPlus, roles: [ROLES.ADMIN] },
  { to: '/users', label: t('ผู้ใช้งาน'), icon: Users, roles: [ROLES.ADMIN] },
  { to: '/branches', label: t('สาขา'), icon: Building2, roles: [ROLES.ADMIN] },
  { to: '/settings', label: t('ตั้งค่าร้าน'), icon: Store, roles: [ROLES.ADMIN] },
  { to: '/system-status', label: t('สถานะระบบ'), icon: Activity, roles: [ROLES.ADMIN] },
];

/** สถานะการเชื่อมต่อ Real-time บน Topbar */
function ConnectionStatus() {
  const connected = useSocketStatus();
  return connected ? (
    <span className="hidden items-center gap-1.5 text-xs text-green-700 sm:flex" title={t('เชื่อมต่อ Real-time แล้ว')}>
      <Wifi size={15} /> {t('ออนไลน์')}
    </span>
  ) : (
    <span className="flex items-center gap-1.5 text-xs text-danger" title={t('ขาดการเชื่อมต่อ Real-time — ข้อมูลอาจไม่อัปเดตอัตโนมัติ')}>
      <WifiOff size={15} /> <span className="hidden sm:inline">{t('ขาดการเชื่อมต่อ')}</span>
    </span>
  );
}

export default function MainLayout() {
  return (
    <SocketProvider>
      <LayoutShell />
    </SocketProvider>
  );
}

function LayoutShell() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  const items = NAV_ITEMS.filter((i) => !i.roles || i.roles.includes(user.role));

  const handleLogout = async () => {
    const { isConfirmed } = await Swal.fire({
      title: t('ออกจากระบบ?'),
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: t('ออกจากระบบ'),
      cancelButtonText: t('ยกเลิก'),
      confirmButtonColor: '#166534',
    });
    if (isConfirmed) logout();
  };

  return (
    <div className="flex min-h-full">
      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-primary-900 text-white transition-transform lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <div className="flex items-center gap-2 font-semibold">
            <UtensilsCrossed size={22} /> Food POS
          </div>
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label={t('ปิดเมนู')}>
            <X size={20} />
          </button>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={label}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                  isActive ? 'bg-white/15 font-medium' : 'text-white/80 hover:bg-white/10'
                }`
              }
            >
              <Icon size={18} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 p-3">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-white/80 hover:bg-white/10"
          >
            <LogOut size={18} /> {t('ออกจากระบบ')}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button className="btn-outline px-2.5 lg:hidden" onClick={() => setOpen(true)} aria-label={t('เปิดเมนู')}>
            <Menu size={20} />
          </button>
          <div className="flex-1" />
          <div className="flex items-center gap-2 sm:gap-3">
            <BranchSwitcher />
            <ConnectionStatus />
            <LanguageSwitcher />
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-medium">{user.fullName}</div>
              <div className="text-xs text-slate-500">{tApi(user.roleDisplayName)}</div>
            </div>
            <NavLink to="/change-password" className="btn-outline px-2.5" title={t('เปลี่ยนรหัสผ่าน')}>
              <KeyRound size={18} />
            </NavLink>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
