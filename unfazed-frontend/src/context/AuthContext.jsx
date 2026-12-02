import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';

const AuthContext = createContext(null);
const TOKEN_KEY = 'unfazed_token';

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => window.localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!token) {
      setLoading(false);
      return () => { active = false; };
    }

    api.get('/auth/me')
      .then(({ data }) => { if (active) setUser(data.therapist); })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) {
          window.localStorage.removeItem(TOKEN_KEY);
          setToken(null);
        }
        setUser(null);
      })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [token]);

  const acceptSession = useCallback((data) => {
    window.localStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.therapist);
    return data.therapist;
  }, []);

  const register = useCallback(async (values) => {
    const { data } = await api.post('/auth/register', values);
    return acceptSession(data);
  }, [acceptSession]);

  const login = useCallback(async (values) => {
    const { data } = await api.post('/auth/login', values);
    return acceptSession(data);
  }, [acceptSession]);

  const logout = useCallback(() => {
    window.localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, token, loading, login, register, logout, setUser }), [user, token, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider.');
  return context;
}
