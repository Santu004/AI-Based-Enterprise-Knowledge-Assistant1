/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import * as authApi from "../api/auth.api.js";
import {
  configureApiAuth,
  resetAuthInterceptorState,
} from "../api/client.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState(null);

  const roleRef = useRef(null);
  const wasAuthenticatedRef = useRef(false);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const clearAuth = useCallback(() => {
    wasAuthenticatedRef.current = false;
    roleRef.current = null;
    setUser(null);
    setSessionNotice(null);
    resetAuthInterceptorState();
  }, []);

  const refreshUser = useCallback(async () => {
    const profile = await authApi.getMe();
    wasAuthenticatedRef.current = true;
    roleRef.current = profile?.role || null;
    setUser(profile);
    setSessionNotice(null);
    resetAuthInterceptorState();
    return profile;
  }, []);

  useEffect(() => {
    configureApiAuth({
      getRole: () => roleRef.current,
      onAuthFailure: () => {
        const hadSession = wasAuthenticatedRef.current;
        wasAuthenticatedRef.current = false;
        roleRef.current = null;
        setUser(null);
        if (hadSession) {
          setSessionNotice("Your session ended. Please sign in again.");
        }
      },
    });
  }, []);

  useEffect(() => {
    let active = true;

    const hydrate = async () => {
      try {
        const profile = await authApi.getMe();
        if (!active) return;
        wasAuthenticatedRef.current = true;
        roleRef.current = profile?.role || null;
        setUser(profile);
        setSessionNotice(null);
        resetAuthInterceptorState();
      } catch {
        if (!active) return;
        wasAuthenticatedRef.current = false;
        roleRef.current = null;
        setUser(null);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    hydrate();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (role, credentials) => {
      const result = await authApi.login(role, credentials);
      if (result?.requiresPasswordReset) {
        return result;
      }

      roleRef.current = result?.role || role;
      const profile = await refreshUser();
      return { ...result, user: profile };
    },
    [refreshUser]
  );

  const logout = useCallback(async () => {
    const activeRole = roleRef.current || user?.role || "employee";
    try {
      await authApi.logout(activeRole);
    } catch {
      // Backend requires a valid refreshToken cookie before clearing; clear local state regardless
    } finally {
      clearAuth();
      navigate("/login", { replace: true });
    }
  }, [user, clearAuth, navigate]);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      isAdmin: user?.role === "admin",
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshUser,
      clearAuth,
    }),
    [
      user,
      isLoading,
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshUser,
      clearAuth,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
};
