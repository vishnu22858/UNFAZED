import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import DashboardLayout from './DashboardLayout.jsx';
import api, { getApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function ChatPage() {
  const { token, user } = useAuth();
  const [clients, setClients] = useState([]); const [clientId, setClientId] = useState('');
  const [messages, setMessages] = useState([]); const [notifications, setNotifications] = useState([]);
  const [content, setContent] = useState(''); const [error, setError] = useState('');
  const [renewalCredential, setRenewalCredential] = useState(''); const [renewalExpiresAt, setRenewalExpiresAt] = useState('');
  const socketUrl = useMemo(() => (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, ''), []);
  useEffect(() => { api.get('/clients').then(({ data }) => { setClients(data.clients); if (data.clients[0]) setClientId(String(data.clients[0]._id)); }).catch((e) => setError(getApiError(e))); api.get('/chat/therapist/notifications').then(({ data }) => setNotifications(data.notifications)); }, []);
  useEffect(() => {
    if (!clientId) return undefined;
    let active = true;
    api.get(`/chat/therapist/conversations/${encodeURIComponent(user.id)}/${encodeURIComponent(clientId)}`).then(({ data }) => { if (active) setMessages(data.messages); }).catch((e) => setError(getApiError(e)));
    const therapistId = user.id;
    const socket = io(socketUrl, { auth: { token } });
    socket.on('connect', () => socket.emit('conversation:join', { therapistId, clientId }, (result) => { if (!result.success) setError(result.message); }));
    socket.on('chat:message', (message) => { if (active) setMessages((old) => old.some((item) => item._id === message._id) ? old : [...old, message]); });
    socket.on('connect_error', (e) => setError(e.message));
    return () => { active = false; socket.disconnect(); };
  }, [clientId, socketUrl, token, user.id]);
  async function send(event) {
    event.preventDefault(); if (!content.trim() || !clientId) return;
    const therapistId = user.id;
    setError('');
    try { const { data } = await api.post(`/chat/therapist/conversations/${therapistId}/${clientId}/messages`, { content }); setMessages((old) => old.some((item) => item._id === data.message._id) ? old : [...old, data.message]); setContent(''); }
    catch (e) { setError(getApiError(e)); }
  }
  async function read(item) { await api.patch(`/chat/therapist/notifications/${item._id}/read`); setNotifications((rows) => rows.map((row) => row._id === item._id ? { ...row, isRead: true } : row)); }
  async function createRenewalCredential() {
    setError(''); setRenewalCredential(''); setRenewalExpiresAt('');
    try { const { data } = await api.post(`/chat/therapist/conversations/${encodeURIComponent(user.id)}/${encodeURIComponent(clientId)}/renewal-token`); setRenewalCredential(data.renewalToken); setRenewalExpiresAt(data.expiresAt); }
    catch (e) { setError(getApiError(e)); }
  }
  const current = clients.find((item) => String(item._id) === clientId);
  return <DashboardLayout><header className="workspace-header"><div><span className="page-kicker">YOUR PRACTICE</span><h1>Chat & notifications</h1><p>Secure messages and appointment updates for your clients.</p></div></header>
    {error && <p className="form-alert" role="alert">{error}</p>}
    <div className="communication-grid"><section className="dashboard-card chat-card"><div className="card-heading"><div><span className="page-kicker">CONVERSATIONS</span><h2>{current?.full_name || 'Select a client'}</h2></div><select aria-label="Choose client" value={clientId} onChange={(e) => setClientId(e.target.value)}><option value="">Choose client</option>{clients.map((item) => <option key={item._id} value={item._id}>{item.full_name}</option>)}</select></div>
      <div className="chat-messages" aria-live="polite">{messages.map((message) => <article className={`chat-message ${message.sender_role}`} key={message._id}><p>{message.content}</p><small>{new Date(message.createdAt).toLocaleString()}</small></article>)}{!messages.length && <p className="schedule-empty">No messages yet. Start the conversation.</p>}</div>
      {clientId && <div className="chat-renewal-issue"><button type="button" className="button button-light" onClick={createRenewalCredential}>Create one-time client access code</button>{renewalCredential && <p>Share this code with {current?.full_name} through a verified private channel. It expires at {new Date(renewalExpiresAt).toLocaleTimeString()} and can be used once.<br/><code>{renewalCredential}</code></p>}</div>}
      <form className="chat-compose" onSubmit={send}><textarea aria-label="Message" maxLength={2000} rows={2} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write a message…" disabled={!clientId}/><button className="button button-dark" disabled={!clientId || !content.trim()}>Send</button></form>
    </section><aside className="dashboard-card notification-card"><span className="page-kicker">INBOX</span><h2>Notifications</h2>{notifications.length ? notifications.map((item) => <article className={`notification-item${item.isRead ? '' : ' unread'}`} key={item._id}><button type="button" onClick={() => !item.isRead && read(item)}><strong>{item.title}</strong><span>{item.message}</span><small>{new Date(item.createdAt).toLocaleString()}</small></button></article>) : <p className="schedule-empty">No notifications yet.</p>}</aside></div>
  </DashboardLayout>;
}
