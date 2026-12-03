import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { API_BASE_URL } from '@/lib/apiUrl';
import { Profile, UserRole } from '@/lib/types';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string, role: UserRole) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (userId: string) => {
    const token = localStorage.getItem('scrap_jwt_token');
    if (!token) {
      setProfile(null);
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const json = await res.json().catch(() => null);

      if (!res.ok) {
        console.error('Error fetching profile:', json?.error || res.statusText);
        if (res.status === 401) {
          await supabase.auth.signOut();
        }
        setProfile(null);
        return;
      }

      const profileData = json?.user;
      if (!profileData) {
        setProfile(null);
        return;
      }

      setProfile({
        id: profileData.id,
        email: profileData.email,
        full_name: profileData.full_name,
        role: profileData.role,
        permissions: Array.isArray(profileData.permissions) ? profileData.permissions : [],
        created_at: profileData.created_at || new Date().toISOString(),
      });
    } catch (error) {
      console.error('Failed to load profile:', error);
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const safeSession = (session as Session | null) ?? null;
      setSession(safeSession);
      setUser((safeSession?.user as User | null) ?? null);
      if (safeSession?.user) {
        fetchProfile(safeSession.user.id).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      (async () => {
        const safeSession = (session as Session | null) ?? null;
        setSession(safeSession);
        setUser((safeSession?.user as User | null) ?? null);
        if (safeSession?.user) {
          await fetchProfile(safeSession.user.id);
        } else {
          setProfile(null);
        }
        setLoading(false);
      })();
    });

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) await fetchProfile(user.id);
  }, [user, fetchProfile]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };

      try {
        const userId = data?.user?.id || JSON.parse(localStorage.getItem('scrap_mongo_auth_user') || '{}')?.id;
        if (userId) {
          await fetchProfile(userId);
        }
      } catch {
        // ignore stale storage parsing issues
      }

      return { error: null };
    },
    [fetchProfile]
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string, role: UserRole) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, role } },
      });
      if (error) return { error: error.message };
      if (data.user) {
        await fetchProfile(data.user.id);
      }
      return { error: null };
    },
    [fetchProfile]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setUser(null);
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, profile, session, loading, signIn, signUp, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
