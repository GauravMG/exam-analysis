import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface Me {
  user: { id: string; firstName: string; lastName: string | null; email: string; mobile: string; createdAt: string };
  roles: string[];
  permissions: string[];
  isStaff: boolean;
}

interface AuthCtx {
  me: Me | null;
  loading: boolean;
  can: (perm: string) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  setMe: (me: Me | null) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: async () => (await api.get<Me | null>('/auth/me')).data, staleTime: 60_000 });
  const me = q.data ?? null;
  const value: AuthCtx = {
    me,
    loading: q.isLoading,
    can: (perm) => !!me?.permissions.includes(perm),
    refresh: async () => {
      await qc.invalidateQueries({ queryKey: ['me'] });
    },
    logout: async () => {
      await api.post('/auth/logout').catch(() => undefined);
      qc.clear();
      qc.setQueryData(['me'], null);
    },
    setMe: (m) => qc.setQueryData(['me'], m),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside provider');
  return c;
}

export interface PublicSettings {
  'site.name': string;
  'site.tagline': string;
  'site.supportEmail': string;
  'site.banner': string;
  'legal.terms': string;
  'legal.privacy': string;
  'auth.registrationOpen': boolean;
  'commerce.enabled': boolean;
  'commerce.currency': string;
}

export function useSiteSettings() {
  return useQuery({ queryKey: ['public-settings'], queryFn: async () => (await api.get<PublicSettings>('/public/settings')).data, staleTime: 5 * 60_000 });
}
