import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from '../../components/common/AuthFrame.jsx';
import { getApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await login(form);
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthFrame eyebrow="WELCOME BACK" title="Good to have you back." description="Sign in to pick up where your practice left off." footer={<>New to Unfazed? <Link to="/register">Create your account</Link></>}>
      <form className="auth-form space-y-4" onSubmit={handleSubmit}>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Your password" /></label>
        <button className="button button-dark auth-submit shadow-sm transition hover:shadow-md" type="submit" disabled={saving}>{saving ? 'Signing in…' : 'Log in'} <span aria-hidden="true">↗</span></button>
      </form>
    </AuthFrame>
  );
}
