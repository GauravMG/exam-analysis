import { useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import {
  Award, BarChart3, BookCopy, ClipboardList, FileQuestion, FolderTree, GraduationCap, Home, Image, LayoutDashboard, LogOut, Mail, Menu, MessageSquare, Receipt, ScrollText, Settings, Shield, Tag, Ticket, Upload, Users, Wallet, X, KeyRound, BookOpen,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { RequirePermission } from '@/components/guards';
import { cn } from '@/components/ui';
import AdminDashboard from './Dashboard';
import { UsersPage, UserDetail } from './Users';
import RolesPage from './Roles';
import { CategoriesPage, SubjectsPage } from './Catalog';
import ExamsPage from './Exams';
import ExamEditor from './ExamEditor';
import ExamPreview from './ExamPreview';
import QuestionsPage from './Questions';
import QuestionEditor from './QuestionEditor';
import { ImportsPage, ImportDetail } from './Imports';
import MediaPage from './Media';
import { AttemptsPage, AttemptDetail } from './Attempts';
import { CertificatesPage, TemplatesPage } from './Certificates';
import ReportsPage from './Reports';
import { OrdersPage, OrderDetail, PaymentsPage, CouponsPage, EntitlementsPage } from './Commerce';
import NotificationsPage from './Notifications';
import { AuditPage, SettingsPage, ContactPage } from './System';

const NAV: { group: string; items: { to: string; label: string; icon: typeof Home; perm: string }[] }[] = [
  { group: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, perm: 'admin.access' }] },
  {
    group: 'Content',
    items: [
      { to: '/admin/exams', label: 'Exams', icon: ClipboardList, perm: 'exam.read' },
      { to: '/admin/questions', label: 'Question Bank', icon: FileQuestion, perm: 'question.read' },
      { to: '/admin/imports', label: 'CSV Import', icon: Upload, perm: 'question.import' },
      { to: '/admin/media', label: 'Media Library', icon: Image, perm: 'media.upload' },
      { to: '/admin/categories', label: 'Categories', icon: FolderTree, perm: 'category.manage' },
      { to: '/admin/subjects', label: 'Subjects', icon: BookOpen, perm: 'subject.manage' },
    ],
  },
  {
    group: 'Delivery',
    items: [
      { to: '/admin/attempts', label: 'Attempts', icon: BookCopy, perm: 'attempt.read' },
      { to: '/admin/certificates', label: 'Certificates', icon: Award, perm: 'certificate.read' },
      { to: '/admin/reports', label: 'Reports & Analytics', icon: BarChart3, perm: 'report.read' },
    ],
  },
  {
    group: 'Commerce',
    items: [
      { to: '/admin/orders', label: 'Orders', icon: Receipt, perm: 'order.read' },
      { to: '/admin/payments', label: 'Payments', icon: Wallet, perm: 'payment.read' },
      { to: '/admin/coupons', label: 'Coupons', icon: Ticket, perm: 'coupon.manage' },
      { to: '/admin/entitlements', label: 'Entitlements', icon: KeyRound, perm: 'entitlement.manage' },
    ],
  },
  {
    group: 'Administration',
    items: [
      { to: '/admin/users', label: 'Users', icon: Users, perm: 'user.read' },
      { to: '/admin/roles', label: 'Roles & Permissions', icon: Shield, perm: 'role.read' },
      { to: '/admin/notifications', label: 'Notifications', icon: Mail, perm: 'notification.manage' },
      { to: '/admin/contact-messages', label: 'Contact Messages', icon: MessageSquare, perm: 'contact.read' },
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText, perm: 'audit.read' },
      { to: '/admin/settings', label: 'System Configuration', icon: Settings, perm: 'settings.manage' },
    ],
  },
];

export default function AdminApp() {
  const { me, can, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const sidebar = (
    <nav className="space-y-5 p-4" aria-label="Admin">
      {NAV.map((g) => {
        const items = g.items.filter((i) => can(i.perm));
        if (!items.length) return null;
        return (
          <div key={g.group}>
            <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{g.group}</p>
            {items.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/admin'} onClick={() => setOpen(false)} className={({ isActive }) => cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100')}>
                <Icon className="h-4 w-4" aria-hidden /> {label}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
  const P = (perm: string, el: React.ReactNode) => <RequirePermission perm={perm}>{el}</RequirePermission>;
  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block">
        <Link to="/admin" className="flex h-14 items-center gap-2 border-b border-slate-200 px-4 font-bold">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-700 text-white"><GraduationCap className="h-4 w-4" /></span> Admin Portal
        </Link>
        <div className="sticky top-0 max-h-[calc(100vh-3.5rem)] overflow-y-auto">{sidebar}</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 overflow-y-auto bg-white" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-14 items-center justify-between border-b px-4 font-bold">
              Admin Portal
              <button onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            </div>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-6 w-6" /></button>
          <span className="text-sm text-slate-500">Signed in as <strong className="text-slate-800">{me?.user.firstName} {me?.user.lastName}</strong> <span className="hidden sm:inline">· {me?.roles.filter((r) => r !== 'CANDIDATE').join(', ')}</span></span>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"><Home className="h-4 w-4" /> <span className="hidden sm:inline">Public site</span></Link>
            <button onClick={async () => { await logout(); nav('/login'); }} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"><LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Log out</span></button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Routes>
            <Route index element={<AdminDashboard />} />
            <Route path="exams" element={P('exam.read', <ExamsPage />)} />
            <Route path="exams/:id" element={P('exam.read', <ExamEditor />)} />
            <Route path="exams/:id/preview" element={P('exam.read', <ExamPreview />)} />
            <Route path="questions" element={P('question.read', <QuestionsPage />)} />
            <Route path="questions/new" element={P('question.create', <QuestionEditor />)} />
            <Route path="questions/:id" element={P('question.read', <QuestionEditor />)} />
            <Route path="imports" element={P('question.import', <ImportsPage />)} />
            <Route path="imports/:id" element={P('question.import', <ImportDetail />)} />
            <Route path="media" element={P('media.upload', <MediaPage />)} />
            <Route path="categories" element={P('category.manage', <CategoriesPage />)} />
            <Route path="subjects" element={P('subject.manage', <SubjectsPage />)} />
            <Route path="attempts" element={P('attempt.read', <AttemptsPage />)} />
            <Route path="attempts/:id" element={P('attempt.read', <AttemptDetail />)} />
            <Route path="certificates" element={P('certificate.read', <CertificatesPage />)} />
            <Route path="certificate-templates" element={P('certificate.read', <TemplatesPage />)} />
            <Route path="reports" element={P('report.read', <ReportsPage />)} />
            <Route path="orders" element={P('order.read', <OrdersPage />)} />
            <Route path="orders/:id" element={P('order.read', <OrderDetail />)} />
            <Route path="payments" element={P('payment.read', <PaymentsPage />)} />
            <Route path="coupons" element={P('coupon.manage', <CouponsPage />)} />
            <Route path="entitlements" element={P('entitlement.manage', <EntitlementsPage />)} />
            <Route path="users" element={P('user.read', <UsersPage />)} />
            <Route path="users/:id" element={P('user.read', <UserDetail />)} />
            <Route path="roles" element={P('role.read', <RolesPage />)} />
            <Route path="notifications" element={P('notification.manage', <NotificationsPage />)} />
            <Route path="audit-logs" element={P('audit.read', <AuditPage />)} />
            <Route path="settings" element={P('settings.manage', <SettingsPage />)} />
            <Route path="contact-messages" element={P('contact.read', <ContactPage />)} />
            <Route path="*" element={<p className="py-10 text-center text-slate-500">Page not found. <Tag className="inline h-4 w-4" /></p>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
