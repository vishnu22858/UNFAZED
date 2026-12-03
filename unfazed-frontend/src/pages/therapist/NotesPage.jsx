import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import DashboardLayout from './DashboardLayout.jsx';
import api, { getApiError } from '../../api/client.js';
import UpgradePrompt from '../../components/common/UpgradePrompt.jsx';

const emptyForm = { client_id: '', session_id: '', content: '', note_type: 'private' };
const displayDate = (value) => value ? new Date(value).toLocaleString() : 'No appointment';

export default function NotesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState([]); const [sessions, setSessions] = useState([]); const [notes, setNotes] = useState([]);
  const [clientFilter, setClientFilter] = useState(searchParams.get('clientId') || '');
  const [form, setForm] = useState(emptyForm); const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const [upgradeEntitlement, setUpgradeEntitlement] = useState(null);

  async function loadNotes(filter = clientFilter) {
    const { data } = await api.get('/notes', { params: filter ? { clientId: filter } : {} });
    setNotes(data.notes || []);
  }
  useEffect(() => {
    let active = true;
    Promise.all([api.get('/clients'), api.get('/scheduling/sessions'), api.get('/notes', { params: clientFilter ? { clientId: clientFilter } : {} })])
      .then(([clientResult, sessionResult, noteResult]) => { if (!active) return; setClients(clientResult.data.clients || []); setSessions(sessionResult.data.sessions || []); setNotes(noteResult.data.notes || []); })
      .catch((e) => { if (active) setError(getApiError(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setSearchParams(clientFilter ? { clientId: clientFilter } : {}, { replace: true }); loadNotes(clientFilter).catch((e) => setError(getApiError(e))); }, [clientFilter]);

  const clientSessions = useMemo(() => sessions.filter((session) => String(session.client_id?._id || session.client_id) === form.client_id), [sessions, form.client_id]);
  function changeClient(value) { setForm((current) => ({ ...current, client_id: value, session_id: '' })); }
  function startEdit(note) {
    setEditingId(note._id); setForm({ client_id: String(note.client_id?._id || note.client_id), session_id: String(note.session_id?._id || note.session_id || ''), content: note.content, note_type: note.note_type });
    setError(''); setSuccess(''); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function resetForm() { setEditingId(''); setForm(emptyForm); }
  async function save(event) {
    event.preventDefault(); setSaving(true); setError(''); setSuccess('');
    try {
      const payload = { ...form, session_id: form.session_id || null };
      if (editingId) await api.put(`/notes/${encodeURIComponent(editingId)}`, payload); else await api.post('/notes', payload);
      setSuccess(editingId ? 'Note updated.' : 'Note saved.'); resetForm(); await loadNotes();
    } catch (e) { setError(getApiError(e)); if (e.response?.data?.code === 'FEATURE_ENTITLEMENT_REQUIRED') setUpgradeEntitlement(e.response.data.entitlement); }
    finally { setSaving(false); }
  }
  async function deleteNote(note) {
    if (!window.confirm('Delete this clinical note? This cannot be undone.')) return;
    setError(''); setSuccess('');
    try { await api.delete(`/notes/${encodeURIComponent(note._id)}`); if (editingId === note._id) resetForm(); setSuccess('Note deleted.'); await loadNotes(); }
    catch (e) { setError(getApiError(e)); }
  }

  return <DashboardLayout><header className="workspace-header"><div><span className="page-kicker">CARE RECORDS</span><h1>Clinical notes</h1><p>Keep session notes organized and choose what is shared.</p></div></header>
    <section className="dashboard-card notes-form-card"><div className="card-heading"><div><span className="page-kicker">{editingId ? 'EDIT NOTE' : 'NEW NOTE'}</span><h2>{editingId ? 'Update a clinical note' : 'Add a clinical note'}</h2></div><span className="availability-hint">Private by default</span></div>
      {error && <p className="form-alert" role="alert">{error}</p>}{success && <p className="notes-success" role="status">{success}</p>}
      <form className="notes-form" onSubmit={save}>
        <label>Client<select required value={form.client_id} onChange={(e) => changeClient(e.target.value)}><option value="">Choose a client</option>{clients.map((client) => <option key={client._id} value={client._id}>{client.full_name} · {client.email}</option>)}</select></label>
        <label>Appointment (optional)<select value={form.session_id} onChange={(e) => setForm({ ...form, session_id: e.target.value })} disabled={!form.client_id}><option value="">No appointment</option>{clientSessions.map((session) => <option key={session._id} value={session._id}>{displayDate(session.start_at_utc)} · {session.status}</option>)}</select></label>
        <label>Visibility<select value={form.note_type} onChange={(e) => setForm({ ...form, note_type: e.target.value })}><option value="private">Private · therapist only</option><option value="shared">Shared · client visible when client access is available</option></select></label>
        <label className="notes-content-field">Note content<textarea required minLength={1} maxLength={10000} rows={8} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Write your clinical note…" /><small>{form.content.length}/10,000 characters</small></label>
        <div className="notes-actions"><button className="button button-dark" disabled={saving || !clients.length}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save note'} <span>↗</span></button>{editingId && <button type="button" className="notes-cancel" onClick={resetForm}>Cancel edit</button>}</div>
      </form>
    </section>
    <section className="dashboard-card notes-list-card"><div className="card-heading"><div><span className="page-kicker">YOUR RECORDS</span><h2>Saved notes</h2></div><label className="notes-filter">Filter by client<select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}><option value="">All clients</option>{clients.map((client) => <option key={client._id} value={client._id}>{client.full_name}</option>)}</select></label></div>
      {loading ? <p className="schedule-empty">Loading notes…</p> : !notes.length ? <p className="schedule-empty">No clinical notes yet. Create one above.</p> : <div className="notes-list">{notes.map((note) => <article className="note-item" key={note._id}><div className="note-heading"><div><strong>{note.client_id?.full_name || 'Client'}</strong><span>{displayDate(note.session_id?.start_at_utc)} · Updated {displayDate(note.updatedAt)}</span></div><span className={`note-visibility ${note.note_type}`}>{note.note_type === 'private' ? 'Private' : 'Shared'}</span></div><p className="note-content">{note.content}</p><div className="note-actions"><button type="button" onClick={() => startEdit(note)}>Edit</button><button type="button" onClick={() => deleteNote(note)}>Delete</button></div></article>)}</div>}
    </section>
    <UpgradePrompt open={Boolean(upgradeEntitlement)} entitlement={upgradeEntitlement} onClose={() => setUpgradeEntitlement(null)} />
  </DashboardLayout>;
}
