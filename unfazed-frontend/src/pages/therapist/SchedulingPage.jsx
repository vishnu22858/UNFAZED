import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, dateFnsLocalizer } from 'react-big-calendar';
import { format, getDay, parse, startOfWeek } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { enUS } from 'date-fns/locale';
import api, { getApiError } from '../../api/client.js';
import DashboardLayout from './DashboardLayout.jsx';
import 'react-big-calendar/lib/css/react-big-calendar.css';

const localizer = dateFnsLocalizer({ format, parse, startOfWeek, getDay, locales: { 'en-US': enUS } });
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const emptyWeekly = days.map((_, dayOfWeek) => ({ dayOfWeek, windows: [] }));
const timezones = ['Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Australia/Sydney'];

export default function SchedulingPage() {
  const [availability, setAvailability] = useState({ timezone: 'Asia/Kolkata', weekly: emptyWeekly, session_durations: [30], buffer_minutes: 0, overrides: [] });
  const [sessions, setSessions] = useState([]);
  const [packageBalances, setPackageBalances] = useState([]);
  const [overrideForm, setOverrideForm] = useState({ date: '', type: 'blocked', allDay: true, startTime: '09:00', endTime: '17:00', note: '' });
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false);
  const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [availabilityResponse, sessionsResponse, balancesResponse] = await Promise.all([api.get('/scheduling/availability'), api.get('/scheduling/sessions'), api.get('/payments/balances')]);
      if (availabilityResponse.data.availability) setAvailability(availabilityResponse.data.availability);
      setSessions(sessionsResponse.data.sessions || []);
      setPackageBalances(balancesResponse.data.packages || []);
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const events = useMemo(() => sessions.filter((item) => item.status === 'booked').map((item) => ({
    id: item._id, title: `${item.client_name} · ${item.duration_minutes} min`, start: toZonedTime(new Date(item.start_at_utc), availability.timezone), end: toZonedTime(new Date(item.end_at_utc), availability.timezone), resource: item,
  })), [sessions, availability.timezone]);

  function updateWindow(dayIndex, key, value) {
    setAvailability((current) => ({ ...current, weekly: current.weekly.map((day, i) => i === dayIndex ? { ...day, windows: [{ startTime: '09:00', endTime: '17:00', ...day.windows[0], [key]: value }] } : day) }));
  }
  function toggleDay(dayIndex, enabled) {
    setAvailability((current) => ({ ...current, weekly: current.weekly.map((day, i) => i === dayIndex ? { ...day, windows: enabled ? [day.windows[0] || { startTime: '09:00', endTime: '17:00' }] : [] } : day) }));
  }
  function toggleDuration(value) {
    setAvailability((current) => {
      const selected = current.session_durations || [];
      const next = selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
      return { ...current, session_durations: next };
    });
  }
  async function save(event) {
    event.preventDefault(); setError(''); setSuccess(''); setSaving(true);
    try { const { data } = await api.put('/scheduling/availability', { timezone: availability.timezone, weekly: availability.weekly, session_durations: availability.session_durations, buffer_minutes: Number(availability.buffer_minutes) }); setAvailability(data.availability); setSuccess('Your weekly availability has been saved.'); }
    catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }
  async function addOverride(event) {
    event.preventDefault(); setError(''); setSuccess('');
    try {
      const payload = { date: overrideForm.date, type: overrideForm.type, allDay: overrideForm.allDay, windows: overrideForm.allDay ? [] : [{ startTime: overrideForm.startTime, endTime: overrideForm.endTime }], note: overrideForm.note };
      await api.post('/scheduling/availability/overrides', payload); setOverrideForm((current) => ({ ...current, date: '', note: '' })); setSuccess('Your date override has been added.'); await load();
    } catch (requestError) { setError(getApiError(requestError)); }
  }
  async function removeOverride(id) {
    try { await api.delete(`/scheduling/availability/overrides/${id}`); setAvailability((current) => ({ ...current, overrides: current.overrides.filter((item) => item._id !== id) })); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  async function cancelSession(id) {
    try { await api.patch(`/scheduling/sessions/${id}/cancel`); setSuccess('The session has been cancelled.'); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  async function assignPackage(sessionId, clientPackageId) {
    try { await api.patch(`/payments/sessions/${sessionId}/package`, { clientPackageId }); setSuccess('Session package assigned. It will be used when you mark the session complete.'); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  async function completeSession(id) {
    try { await api.patch(`/payments/sessions/${id}/complete`); setSuccess('Session marked complete. Any assigned package balance was safely updated.'); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  async function markNoShow(id) {
    try { await api.patch(`/scheduling/sessions/${id}/no-show`); setSuccess('Appointment marked as a no-show.'); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }

  return <DashboardLayout>
    <header className="workspace-header compact-header"><div><span className="page-kicker">MAKE ROOM FOR CARE</span><h1>Your schedule</h1><p>Set your usual hours and make space for one-off changes.</p></div></header>
    {error && <div className="form-alert" role="alert">{error}</div>}{success && <div className="form-success" role="status">{success}</div>}
    <form className="dashboard-card scheduling-card" onSubmit={save}>
      <div className="card-heading"><div><span className="page-kicker">WEEKLY AVAILABILITY</span><h2>When are you available?</h2></div><span className="availability-hint">Times are shown in your selected timezone</span></div>
      {loading ? <p className="form-status">Loading your schedule…</p> : <>
        <label className="schedule-timezone">Practice timezone<select value={availability.timezone} onChange={(event) => setAvailability({ ...availability, timezone: event.target.value })}>{timezones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}{!timezones.includes(availability.timezone) && <option value={availability.timezone}>{availability.timezone}</option>}</select></label>
        <div className="weekly-grid">{days.map((day, index) => { const enabled = availability.weekly?.find((item) => item.dayOfWeek === index)?.windows?.length > 0; const window = availability.weekly?.find((item) => item.dayOfWeek === index)?.windows?.[0] || { startTime: '09:00', endTime: '17:00' }; return <div className={`weekday-row${enabled ? ' enabled' : ''}`} key={day}>
          <label className="day-enable"><input type="checkbox" checked={enabled} onChange={(event) => toggleDay(index, event.target.checked)} /><span>{day}</span></label>
          {enabled ? <div className="time-range"><input aria-label={`${day} start time`} type="time" value={window.startTime} onChange={(event) => updateWindow(index, 'startTime', event.target.value)} /><span>to</span><input aria-label={`${day} end time`} type="time" value={window.endTime} onChange={(event) => updateWindow(index, 'endTime', event.target.value)} /></div> : <span className="day-off">Unavailable</span>}
        </div>; })}</div>
        <div className="schedule-options"><div><span className="label-title">Session lengths</span><div className="duration-options">{[30, 45, 60, 90].map((duration) => <label key={duration}><input type="checkbox" checked={availability.session_durations?.includes(duration) || false} onChange={() => toggleDuration(duration)} />{duration} min</label>)}</div></div><label className="buffer-control">Buffer between sessions<select value={availability.buffer_minutes} onChange={(event) => setAvailability({ ...availability, buffer_minutes: Number(event.target.value) })}>{[0, 5, 10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label></div>
        <div className="profile-form-actions"><button className="button button-dark" disabled={saving || !availability.session_durations?.length}>{saving ? 'Saving…' : 'Save availability'} <span>↗</span></button></div>
      </>}
    </form>
    <section className="dashboard-card scheduling-card override-card"><div className="card-heading"><div><span className="page-kicker">ONE-TIME CHANGES</span><h2>Overrides & blocked time</h2></div></div>
      <form className="override-form" onSubmit={addOverride}><label>Date<input type="date" required value={overrideForm.date} onChange={(event) => setOverrideForm({ ...overrideForm, date: event.target.value })} /></label><label>Change<select value={overrideForm.type} onChange={(event) => setOverrideForm({ ...overrideForm, type: event.target.value })}><option value="blocked">Block time</option><option value="available">Open extra time</option></select></label><label className="override-all-day"><input type="checkbox" checked={overrideForm.allDay} onChange={(event) => setOverrideForm({ ...overrideForm, allDay: event.target.checked })} /> All day</label>{!overrideForm.allDay && <><label>From<input type="time" required value={overrideForm.startTime} onChange={(event) => setOverrideForm({ ...overrideForm, startTime: event.target.value })} /></label><label>Until<input type="time" required value={overrideForm.endTime} onChange={(event) => setOverrideForm({ ...overrideForm, endTime: event.target.value })} /></label></>}<label className="override-note">Note (optional)<input maxLength="200" value={overrideForm.note} onChange={(event) => setOverrideForm({ ...overrideForm, note: event.target.value })} placeholder="e.g. Holiday" /></label><button className="button button-outline" type="submit">Add override +</button></form>
      {availability.overrides?.length > 0 ? <div className="override-list">{availability.overrides.map((override) => <article key={override._id}><div><strong>{override.date}</strong><span>{override.type === 'blocked' ? 'Blocked' : 'Extra availability'}{override.allDay ? ' · all day' : ` · ${override.windows.map((w) => `${w.startTime}–${w.endTime}`).join(', ')}`}{override.note ? ` · ${override.note}` : ''}</span></div><button type="button" aria-label={`Remove override for ${override.date}`} onClick={() => removeOverride(override._id)}>Remove</button></article>)}</div> : <p className="schedule-empty">No one-time changes yet.</p>}
    </section>
    <section className="dashboard-card scheduling-card calendar-card"><div className="card-heading"><div><span className="page-kicker">APPOINTMENTS</span><h2>Your calendar</h2></div></div>{loading ? <p className="form-status">Loading appointments…</p> : sessions.length ? <><Calendar localizer={localizer} events={events} startAccessor="start" endAccessor="end" style={{ height: 540 }} views={['month', 'week', 'day', 'agenda']} defaultView="week" /> <div className="session-list">{sessions.filter((item) => ['booked', 'completed', 'no_show'].includes(item.status)).map((item) => { const clientId = String(item.client_id || ''); const options = packageBalances.filter((balance) => String(balance.client_id?._id) === clientId && balance.status === 'active' && balance.remaining_sessions > 0 && new Date(balance.expires_at) > new Date()); return <article key={item._id}><div><strong>{item.client_name}</strong><span>{new Date(item.start_at_utc).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: item.therapist_timezone })} · {item.duration_minutes} min · {item.therapist_timezone}{item.package_id ? ' · package assigned' : ''} · {item.status.replace('_', ' ')}</span>{item.status === 'booked' && options.length > 0 && <select className="session-package-select" aria-label={`Package for ${item.client_name}`} value={item.package_id || ''} onChange={(e) => e.target.value && assignPackage(item._id, e.target.value)}><option value="">Assign package balance…</option>{options.map((balance) => <option key={balance._id} value={balance._id}>{balance.package_id?.name} · {balance.remaining_sessions} left</option>)}</select>}</div><div className="session-actions">{item.status === 'booked' && new Date(item.start_at_utc) > new Date() && <button type="button" onClick={() => cancelSession(item._id)}>Cancel</button>}{item.status === 'booked' && new Date(item.end_at_utc) <= new Date() && <><button type="button" onClick={() => completeSession(item._id)}>Mark completed</button><button type="button" onClick={() => markNoShow(item._id)}>Mark no-show</button></>}</div></article>; })}</div></> : <p className="schedule-empty">Your booked appointments will appear here.</p>}</section>
  </DashboardLayout>;
}
