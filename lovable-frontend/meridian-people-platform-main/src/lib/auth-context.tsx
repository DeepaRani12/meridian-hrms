import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authApi, clearStoredToken, getStoredToken, profileApi, storeToken, UNAUTHORIZED_EVENT, type ApiUser } from "@/lib/api";

type AuthContextValue = {
  user: ApiUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<ApiUser>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<ApiUser>;
  updateProfile: (input: { name?: string; phone?: string }) => Promise<ApiUser>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const restoreSession = () => {
      if (!getStoredToken()) {
        if (active) { setUser(null); setLoading(false); }
        return;
      }
      if (active) setLoading(true);
      authApi.me()
        .then(({ user: currentUser }) => { if (active) setUser(currentUser); })
        .catch(() => { if (active) setUser(null); })
        .finally(() => { if (active) setLoading(false); });
    };
    const onUnauthorized = () => {
      if (active) setUser(null);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'hrms-token' || event.key === null) restoreSession();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    window.addEventListener('storage', onStorage);
    restoreSession();

    return () => {
      active = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    async login(email, password) {
      const result = await authApi.login(email, password);
      storeToken(result.token);
      setUser(result.user);
      return result.user;
    },
    async changePassword(currentPassword, newPassword) {
      const result = await authApi.changePassword(currentPassword, newPassword);
      setUser(result.user);
      return result.user;
    },
    async updateProfile(input) {
      const result = await profileApi.update(input);
      setUser(result.user);
      return result.user;
    },
    logout() {
      clearStoredToken();
      setUser(null);
    },
  }), [loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
