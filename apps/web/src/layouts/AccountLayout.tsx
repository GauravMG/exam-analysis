import { NavLink, Outlet } from 'react-router-dom';
import { Award, BookOpen, History, LayoutDashboard, ShoppingBag, UserCog } from 'lucide-react';
import { useSiteSettings } from '@/lib/auth';
import { cn } from '@/components/ui';

export function AccountLayout() {
  const { data: site } = useSiteSettings();
  const items = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/my-exams', label: 'My Exams', icon: BookOpen },
    { to: '/attempts', label: 'Attempts & Results', icon: History },
    { to: '/certificates', label: 'Certificates', icon: Award },
    ...(site?.['commerce.enabled'] ? [{ to: '/purchases', label: 'Purchases', icon: ShoppingBag }] : []),
    { to: '/profile', label: 'Profile & Security', icon: UserCog },
  ];
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 lg:flex-row">
      <aside className="lg:w-56 lg:shrink-0">
        <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 lg:sticky lg:top-20 lg:flex-col" aria-label="Account">
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => cn('flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50')}>
              <Icon className="h-4 w-4" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
