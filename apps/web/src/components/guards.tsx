import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Spinner } from './ui';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to={`/login?returnUrl=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

export function RequireGuest({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (me) {
    const ret = new URLSearchParams(loc.search).get('returnUrl');
    const safe = ret && ret.startsWith('/') && !ret.startsWith('//') ? ret : null;
    return <Navigate to={safe ?? (me.isStaff ? '/admin' : '/dashboard')} replace />;
  }
  return <>{children}</>;
}

export function RequirePermission({ perm, children }: { perm: string | string[]; children: ReactNode }) {
  const { me, loading, can } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to={`/login?returnUrl=${encodeURIComponent(loc.pathname)}`} replace />;
  const perms = Array.isArray(perm) ? perm : [perm];
  if (!perms.some(can)) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="mt-2 text-sm text-slate-500">You don&apos;t have permission to view this page.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function Can({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(perm) ? <>{children}</> : null;
}
