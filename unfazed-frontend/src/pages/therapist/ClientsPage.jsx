import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardLayout from './DashboardLayout.jsx';
import api, { getApiError } from '../../api/client.js';

export default function ClientsPage() {
  const [clients, setClients] = useState([]); const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [sort, setSort] = useState('name');
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  useEffect(() => { let active = true; setLoading(true); setError('');
    api.get('/clients', { params: { search, status, sort: sort === 'name' ? 'name' : 'lastSession' } }).then(({ data }) => { if (active) setClients(data.clients); }).catch((e) => { if (active) setError(getApiError(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, status, sort]);
  return <DashboardLayout><header className="workspace-header"><div><span className="page-kicker">YOUR PRACTICE</span><h1>Clients</h1><p>Your client records and intake information.</p></div></header>
    <section className="dashboard-card crm-card"><div className="crm-filters"><label>Search clients<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" /></label><label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All clients</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label><label>Sort by<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Name</option><option value="lastSession">Last session</option></select></label></div>
      {loading ? <p className="schedule-empty">Loading clients…</p> : error ? <p className="form-alert">{error}</p> : !clients.length ? <div className="crm-empty"><span className="placeholder-mark">♡</span><h2>No clients found</h2><p>Clients appear here after they book an appointment.</p></div> : <div className="crm-table-wrap"><table className="crm-table"><thead><tr><th>Client</th><th>Contact</th><th>Last session</th><th>Status</th><th>Tags</th></tr></thead><tbody>{clients.map((client) => <tr key={client._id}><td><Link to={`/dashboard/clients/${client._id}`}>{client.full_name}</Link></td><td>{client.email}{client.phone && <small>{client.phone}</small>}</td><td>{client.last_session ? new Date(client.last_session).toLocaleDateString() : '—'}</td><td><span className={`status-pill ${client.status}`}>{client.status}</span></td><td>{client.tags?.length ? client.tags.join(', ') : '—'}</td></tr>)}</tbody></table></div>}
    </section></DashboardLayout>;
}
