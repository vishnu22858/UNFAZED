import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import api, { getApiError } from '../api/client.js';

export default function ClientChatPage() {
  const token = window.sessionStorage.getItem('unfazed_client_chat');
  const therapistId = window.sessionStorage.getItem('unfazed_chat_therapist');
  const clientId = window.sessionStorage.getItem('unfazed_chat_client');
  const [messages, setMessages] = useState([]); const [notifications, setNotifications] = useState([]); const [sharedNotes, setSharedNotes] = useState([]); const [content, setContent] = useState(''); const [error, setError] = useState(''); const [renewalToken, setRenewalToken] = useState(''); const [renewalError, setRenewalError] = useState('');
  const socketUrl = useMemo(() => (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, ''), []);
  useEffect(() => { if (!token || !therapistId || !clientId) return undefined;
    api.get(`/chat/conversations/${therapistId}/${clientId}`, { headers: { Authorization: `Bearer ${token}` } }).then(({ data }) => setMessages(data.messages)).catch((e) => setError(getApiError(e)));
    api.get('/chat/notifications', { headers: { Authorization: `Bearer ${token}` } }).then(({ data }) => setNotifications(data.notifications));
    api.get('/chat/shared-notes', { headers: { Authorization: `Bearer ${token}` } }).then(({ data }) => setSharedNotes(data.notes)).catch((e) => setError(getApiError(e)));
    const socket = io(socketUrl, { auth: { token } });
    socket.on('connect', () => socket.emit('conversation:join', { therapistId, clientId }, (result) => { if (!result.success) setError(result.message); }));
    socket.on('chat:message', (message) => setMessages((old) => old.some((item) => item._id === message._id) ? old : [...old, message]));
    socket.on('connect_error', (e) => setError(e.message)); return () => socket.disconnect();
  }, [token, therapistId, clientId, socketUrl]);
  async function send(event) { event.preventDefault(); if (!content.trim() || !therapistId || !clientId || !token) return; try { const { data } = await api.post(`/chat/conversations/${therapistId}/${clientId}/messages`, { content }, { headers: { Authorization: `Bearer ${token}` } }); setMessages((old) => old.some((item) => item._id === data.message._id) ? old : [...old, data.message]); setContent(''); } catch (e) { setError(getApiError(e)); } }
  async function read(item) { await api.patch(`/chat/notifications/${item._id}/read`, {}, { headers: { Authorization: `Bearer ${token}` } }); setNotifications((rows) => rows.map((row) => row._id === item._id ? { ...row, isRead: true } : row)); }
  async function renew(event) {
    event.preventDefault(); setRenewalError('');
    try { const { data } = await api.post('/chat/renew', { renewalToken: renewalToken.trim() }); window.sessionStorage.setItem('unfazed_client_chat', data.chatAccessToken); window.sessionStorage.setItem('unfazed_chat_therapist', data.therapistId); window.sessionStorage.setItem('unfazed_chat_client', data.clientId); window.location.reload(); }
    catch (e) { setRenewalError(getApiError(e)); }
  }
  return <main className="public-intake-page"><section className="dashboard-card client-chat-page"><Link className="brand" to="/"><span className="brand-mark">u</span> unfazed</Link><span className="page-kicker">YOUR CARE</span><h1>Messages with your therapist</h1>{error && <p className="form-alert">{error}</p>}<div className="chat-messages">{messages.map((item) => <article className={`chat-message ${item.sender_role}`} key={item._id}><p>{item.content}</p><small>{new Date(item.createdAt).toLocaleString()}</small></article>)}{!messages.length && <p className="schedule-empty">No messages yet.</p>}</div><form className="chat-compose" onSubmit={send}><textarea aria-label="Message" maxLength={2000} rows={2} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write a message…" disabled={!token || !therapistId || !clientId}/><button className="button button-dark" disabled={!token || !therapistId || !clientId || !content.trim()}>Send</button></form><section className="client-shared-notes"><span className="page-kicker">FROM YOUR THERAPIST</span><h2>Shared notes</h2>{sharedNotes.length ? sharedNotes.map((note) => <article className="shared-note" key={note.id}><p>{note.content}</p><small>Updated {new Date(note.updatedAt || note.createdAt).toLocaleString()}</small></article>) : <p className="schedule-empty">Your therapist has not shared any notes yet.</p>}</section><details className="chat-renewal" open={!token || !therapistId || !clientId}><summary>Renew secure chat access</summary><p>Ask your therapist for a short-lived, one-time renewal code.</p><form onSubmit={renew}><label>One-time code<input autoComplete="one-time-code" value={renewalToken} onChange={(e) => setRenewalToken(e.target.value)} required maxLength={100}/></label><button className="button button-dark" disabled={!renewalToken.trim()}>Renew access</button></form>{renewalError && <p className="form-alert" role="alert">{renewalError}</p>}</details><section className="client-notification-list"><h2>Appointment updates</h2>{notifications.map((item) => <article className={`notification-item${item.isRead ? '' : ' unread'}`} key={item._id}><button type="button" onClick={() => !item.isRead && read(item)}><strong>{item.title}</strong><span>{item.message}</span><small>{new Date(item.createdAt).toLocaleString()}</small></button></article>)}</section></section></main>;
}
