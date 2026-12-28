import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, tokens } from './api';
import type { Clinic, LoginResponse, Patient, User } from './types';

type Session = {
  user: User | null;
  patient: Patient | null;
  clinic: Clinic | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadPatient: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [loading, setLoading] = useState(true);
  /** A sign-in started while the stored session was still loading wins over that load. */
  const signingIn = useRef(false);

  const loadPatient = useCallback(async (role: string | undefined) => {
    if (role !== 'patient') {
      setPatient(null);
      return;
    }
    try {
      setPatient(await api.get<Patient>('/patients/me'));
    } catch {
      setPatient(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setClinic(await api.get<Clinic>('/clinic'));
      } catch {
        setClinic(null);
      }
      if (tokens.access) {
        try {
          const me = await api.get<User>('/users/me');
          if (cancelled) return;
          if (!signingIn.current) {
            setUser(me);
            await loadPatient(me.role);
          }
        } catch {
          tokens.clear();
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadPatient]);

  const login = useCallback(
    async (email: string, password: string) => {
      signingIn.current = true;
      const res = await api.post<LoginResponse>('/auth/login', { email, password });
      tokens.set(res.accessToken, res.refreshToken);
      setUser(res.user);
      await loadPatient(res.user.role);
    },
    [loadPatient],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', { refreshToken: tokens.refresh });
    } catch {
      /* the session may already be gone */
    }
    tokens.clear();
    setUser(null);
    setPatient(null);
  }, []);

  const reloadPatient = useCallback(async () => {
    await loadPatient(user?.role);
  }, [loadPatient, user?.role]);

  const value = useMemo(
    () => ({ user, patient, clinic, loading, login, logout, reloadPatient }),
    [user, patient, clinic, loading, login, logout, reloadPatient],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
