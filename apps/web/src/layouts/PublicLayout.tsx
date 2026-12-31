import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { GraduationCap, LayoutDashboard, LogOut, Menu, Search, Shield, User, X } from 'lucide-react';
import { useAuth, useSiteSettings } from '@/lib/auth';
import { Button, cn } from '@/components/ui';

export function Logo({ className }: { className?: string }) {
  const { data } = useSiteSettings();
  return (
    <Link to="/" className={cn('flex items-center gap-2 font-bold text-slate-900', className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-700 text-white">
        <GraduationCap className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-lg tracking-tight">{data?.['site.name'] ?? 'ExamPrep Portal'}</span>
    </Link>
  );
}

const navLinks = [
  { to: '/exams', label: 'Exams' },
  { to: '/categories', label: 'Categories' },
  { to: '/verify', label: 'Verify Certificate' },
  { to: '/contact', label: 'Contact' },
];

export function PublicLayout() {
  const { me, logout } = useAuth();
  const { data: site } = useSiteSettings();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    nav(`/exams?q=${encodeURIComponent(q.trim())}`);
    setOpen(false);
  };
  const doLogout = async () => {
    await logout();
    setOpen(false);
    nav('/');
  };
  return (
    <div className="flex min-h-screen flex-col">
      {site?.['site.banner'] && <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">{site['site.banner']}</div>}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
          <Logo />
          <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Main">
            {navLinks.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => cn('rounded-md px-3 py-2 text-sm font-medium', isActive ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900')}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <form onSubmit={submitSearch} className="ml-auto hidden max-w-xs flex-1 lg:block" role="search">
            <label className="relative block">
              <span className="sr-only">Search exams</span>
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder="Search exams…" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
            </label>
          </form>
          <div className="ml-auto hidden items-center gap-2 md:flex lg:ml-0">
            {me ? (
              <>
                {me.isStaff && (
                  <Button to="/admin" variant="ghost" size="sm" icon={<Shield className="h-4 w-4" />}>
                    Admin
                  </Button>
                )}
                <Button to="/dashboard" variant="secondary" size="sm" icon={<LayoutDashboard className="h-4 w-4" />}>
                  {me.user.firstName}
                </Button>
                <Button variant="ghost" size="sm" aria-label="Log out" onClick={doLogout} icon={<LogOut className="h-4 w-4" />} />
              </>
            ) : (
              <>
                <Button to="/login" variant="ghost" size="sm">
                  Log in
                </Button>
                <Button to="/register" size="sm">
                  Register
                </Button>
              </>
            )}
          </div>
          <button className="ml-auto rounded-md p-2 md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Toggle menu" aria-expanded={open}>
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            <form onSubmit={submitSearch} className="mb-3" role="search">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search exams…" aria-label="Search exams" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </form>
            <div className="flex flex-col">
              {navLinks.map((l) => (
                <Link key={l.to} to={l.to} onClick={() => setOpen(false)} className="rounded px-2 py-2 text-sm font-medium text-slate-700">
                  {l.label}
                </Link>
              ))}
              {me ? (
                <>
                  <Link to="/dashboard" onClick={() => setOpen(false)} className="rounded px-2 py-2 text-sm font-medium text-slate-700">
                    <User className="mr-1 inline h-4 w-4" /> My dashboard
                  </Link>
                  {me.isStaff && (
                    <Link to="/admin" onClick={() => setOpen(false)} className="rounded px-2 py-2 text-sm font-medium text-slate-700">
                      Admin portal
                    </Link>
                  )}
                  <button onClick={doLogout} className="rounded px-2 py-2 text-left text-sm font-medium text-red-600">
                    Log out
                  </button>
                </>
              ) : (
                <div className="mt-2 flex gap-2">
                  <Button to="/login" variant="secondary" className="flex-1" onClick={() => setOpen(false)}>
                    Log in
                  </Button>
                  <Button to="/register" className="flex-1" onClick={() => setOpen(false)}>
                    Register
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
          <div>
            <Logo className="mb-2" />
            <p>{site?.['site.tagline']}</p>
          </div>
          <nav className="flex flex-wrap gap-4" aria-label="Footer">
            <Link to="/exams" className="hover:text-slate-900">Exams</Link>
            <Link to="/verify" className="hover:text-slate-900">Verify certificate</Link>
            <Link to="/contact" className="hover:text-slate-900">Contact</Link>
            <Link to="/terms" className="hover:text-slate-900">Terms</Link>
            <Link to="/privacy" className="hover:text-slate-900">Privacy</Link>
          </nav>
          <p>
            © {new Date().getFullYear()} {site?.['site.name'] ?? 'ExamPrep Portal'} · {site?.['site.supportEmail']}
          </p>
        </div>
      </footer>
    </div>
  );
}
