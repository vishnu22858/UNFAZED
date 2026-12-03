import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import DashboardLayout from './DashboardLayout.jsx';

const splitList = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const publicProfileUrl = user?.slug ? `${window.location.origin}/${user.slug}` : null;
  const [form, setForm] = useState({ name: '', bio: '', specializations: '', languages: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/therapists/me')
      .then(({ data }) => {
        if (!active) return;
        const therapist = data.therapist;
        setUser(therapist);
        setForm({ name: therapist.name || '', bio: therapist.bio || '', specializations: (therapist.specializations || []).join(', '), languages: (therapist.languages || []).join(', ') });
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [setUser]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const { data } = await api.put('/therapists/me', {
        name: form.name,
        bio: form.bio,
        specializations: splitList(form.specializations),
        languages: splitList(form.languages),
      });
      setUser(data.therapist);
      setSuccess('Your profile has been updated.');
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return <DashboardLayout>
    <header className="workspace-header compact-header"><div><span className="page-kicker">YOUR PUBLIC SPACE</span><h1>Profile details</h1><p>A thoughtful introduction helps the right clients find you.</p></div><Link className="quiet-link back-link" to="/dashboard">← Back to dashboard</Link></header>
    <section className="dashboard-card profile-form-card">
      {loading ? <p className="form-status">Loading your profile…</p> : <form className="profile-form" onSubmit={handleSubmit}>
        {error && <div className="form-alert" role="alert">{error}</div>}{success && <div className="form-success" role="status">{success}</div>}
        <label>Full name<input required minLength="2" maxLength="100" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Biography<textarea rows="5" maxLength="2000" value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} placeholder="Share a little about your approach and the people you work with." /><small>{form.bio.length}/2000 characters</small></label>
        <label>Specializations <span className="label-hint">Separate each with a comma</span><input value={form.specializations} onChange={(event) => setForm({ ...form, specializations: event.target.value })} placeholder="Anxiety, relationships, life transitions" /></label>
        <label>Languages <span className="label-hint">Separate each with a comma</span><input value={form.languages} onChange={(event) => setForm({ ...form, languages: event.target.value })} placeholder="English, Hindi" /></label>
        <div className="slug-field"><span className="label-title">Your personalized profile link</span>{publicProfileUrl && <a className="slug-value" href={publicProfileUrl} target="_blank" rel="noreferrer">{publicProfileUrl}</a>}<small>Your link updates when you change your name.</small></div>
        <div className="profile-form-actions"><button className="button button-dark" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'} <span>↗</span></button>{user?.slug && <Link className="quiet-link" to={`/${user.slug}`} target="_blank" rel="noreferrer">Preview profile ↗</Link>}</div>
      </form>}
    </section>
  </DashboardLayout>;
}
