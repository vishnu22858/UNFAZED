import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthFrame from '../../components/common/AuthFrame.jsx';
import { getApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (form.password !== form.confirmPassword) {
      setError('Your passwords do not match.');
      return;
    }
    if (form.password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }

    setSaving(true);
    try {
      const { confirmPassword, ...credentials } = form;
      await register(credentials);
      navigate('/dashboard', { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthFrame eyebrow="A SPACE FOR YOUR PRACTICE" title="Start with a little more ease." description="Create your therapist account. Your practice profile is yours to shape." footer={<>Already have an account? <Link to="/login">Log in</Link></>}>
      <form className="auth-form space-y-4" onSubmit={handleSubmit}>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <label>Full name<input type="text" autoComplete="name" required minLength="2" maxLength="100" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Your name" /></label>
        <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="you@example.com" /></label>
        <label>Password<input type="password" autoComplete="new-password" required minLength="8" maxLength="128" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="At least 8 characters" /></label>
        <label>Confirm password<input type="password" autoComplete="new-password" required value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} placeholder="Enter your password again" /></label>
        <button className="button button-dark auth-submit shadow-sm transition hover:shadow-md" type="submit" disabled={saving}>{saving ? 'Creating your account…' : 'Create account'} <span aria-hidden="true">↗</span></button>
        <p className="auth-terms">By continuing, you agree to use Unfazed responsibly and keep client information private.</p>
      </form>
    </AuthFrame>
  );
}
