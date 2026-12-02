import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { format, addDays } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import api, { getApiError } from '../api/client.js';

const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
function downloadInvoice(blob, filename) { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

export default function PublicTherapistPage() {
  const { slug } = useParams();
  const [therapist, setTherapist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [date, setDate] = useState('');
  const [duration, setDuration] = useState('');
  const [timezone, setTimezone] = useState(browserTimezone);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [payments, setPayments] = useState({ configured: false, sessionPricePaise: 0, packages: [] });
  const [payAdvance, setPayAdvance] = useState(false);
  const [paymentState, setPaymentState] = useState('');
  const [packageBusy, setPackageBusy] = useState(false);
  const [invoiceLink, setInvoiceLink] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    api.get(`/therapists/${encodeURIComponent(slug)}`)
      .then(({ data }) => {
        if (!active) return;
        const profile = data.therapist;
        setTherapist(profile);
        setDuration(profile.bookingDurations?.[0] ? String(profile.bookingDurations[0]) : '');
        setDate(formatInTimeZone(new Date(), profile.bookingTimezone || 'Asia/Kolkata', 'yyyy-MM-dd'));
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    Promise.all([api.get('/payments/config'), api.get(`/payments/public/${encodeURIComponent(slug)}/packages`)]).then(([config, plans]) => setPayments({ ...config.data, ...plans.data })).catch(() => {});
  }, [slug]);

  async function loadCheckout() {
    if (window.Razorpay) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve; script.onerror = reject; document.body.appendChild(script);
    });
  }

  async function checkout(payment, buyerEmail, buyerName, onPaid) {
    await loadCheckout();
    const checkout = new window.Razorpay({ key: payment.keyId, amount: payment.amountPaise, currency: 'INR', name: therapist.name, description: payment.description, order_id: payment.orderId, prefill: { name: buyerName, email: buyerEmail }, theme: { color: '#344b3e' },
      handler: async (result) => { try { const verified = await api.post('/payments/public/verify', result); onPaid(verified.data.payment); } catch (err) { setPaymentState(`Payment verification is pending. Check status shortly. ${getApiError(err)}`); } },
      modal: { ondismiss: async () => { try { const status = await api.get(`/payments/public/status/${encodeURIComponent(payment.orderId)}?email=${encodeURIComponent(buyerEmail)}`); const state = status.data.payment.status; setPaymentState(state === 'captured' ? 'Payment captured.' : state === 'failed' ? 'Payment failed. Your appointment remains booked; contact the therapist to retry.' : 'Payment is pending. Your appointment remains booked while payment is reconciled.'); if (state === 'captured') setInvoiceLink({ orderId: payment.orderId, token: payment.clientInvoiceToken }); } catch { setPaymentState('Checkout closed. Your appointment remains booked; payment status is pending.'); } } },
    }); checkout.open();
  }

  const minDate = useMemo(() => therapist ? formatInTimeZone(new Date(), therapist.bookingTimezone || 'Asia/Kolkata', 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'), [therapist]);
  useEffect(() => {
    if (!therapist || !date || !duration) { setSlots([]); return undefined; }
    let active = true;
    setSlotsLoading(true); setBookingError(''); setSelectedSlot(null);
    const query = new URLSearchParams({ date, duration, timezone });
    api.get(`/scheduling/slots/${encodeURIComponent(slug)}?${query}`)
      .then(({ data }) => { if (active) setSlots(data.slots || []); })
      .catch((requestError) => { if (active) setBookingError(getApiError(requestError)); })
      .finally(() => { if (active) setSlotsLoading(false); });
    return () => { active = false; };
  }, [therapist, slug, date, duration, timezone]);

  async function submitBooking(event) {
    event.preventDefault(); if (!selectedSlot) return;
    setBookingError(''); setBooking(true);
    try {
      const { data } = await api.post('/scheduling/book', { slug, startAtUtc: selectedSlot.startAtUtc, durationMinutes: Number(duration), clientName, clientEmail, timezone });
      setConfirmation(data.appointment); setSlots((current) => current.filter((slot) => slot.startAtUtc !== selectedSlot.startAtUtc)); setSelectedSlot(null);
      if (payAdvance && payments.configured && payments.sessionPricePaise > 0) {
        setPaymentState('Opening secure test checkout…');
        try { const order = await api.post('/payments/public/session-order', { sessionId: data.appointment.id, clientEmail }); await checkout(order.data.payment, clientEmail, clientName, (payment) => { const captured = payment.status === 'captured'; setPaymentState(captured ? 'Payment captured and verified.' : `Payment status: ${payment.status}. Your session remains booked.`); if (captured) setInvoiceLink({ orderId: order.data.payment.orderId, token: order.data.payment.clientInvoiceToken }); }); }
        catch (e) { setPaymentState(`Your session is booked. Payment could not be started: ${getApiError(e)}`); }
      } else setPaymentState('');
    } catch (requestError) { setBookingError(getApiError(requestError)); }
    finally { setBooking(false); }
  }

  async function purchasePackage(plan) {
    if (!clientName.trim() || !clientEmail.trim()) { setBookingError('Enter your name and email in the booking form before purchasing a package.'); return; }
    setPackageBusy(true); setBookingError(''); setPaymentState('');
    try { const order = await api.post('/payments/public/package-order', { packageId: plan.id, clientName, clientEmail }); await checkout(order.data.payment, clientEmail, clientName, (payment) => { const captured = payment.status === 'captured'; setPaymentState(captured ? 'Package payment captured. Your therapist can see your session balance.' : `Payment status: ${payment.status}. Package sessions are credited after capture.`); if (captured) setInvoiceLink({ orderId: order.data.payment.orderId, token: order.data.payment.clientInvoiceToken }); }); }
    catch (e) { setBookingError(getApiError(e)); } finally { setPackageBusy(false); }
  }

  if (loading) return <main className="public-state">Loading this therapist profile…</main>;
  if (error) return <main className="public-state"><Link className="brand" to="/"><span className="brand-mark">u</span> unfazed</Link><div className="public-error"><span className="page-kicker">A QUIETER CORNER OF THE INTERNET</span><h1>We couldn’t open this profile.</h1><p>{error}</p><Link className="button button-dark" to="/">Back to Unfazed</Link></div></main>;

  return <main className="public-profile-page">
    <nav className="public-nav wrap"><Link className="brand" to="/"><span className="brand-mark">u</span> unfazed</Link><Link className="quiet-link" to="/register">For therapists <span>↗</span></Link></nav>
    <section className="public-profile-card">
      <div className="public-avatar">{therapist.profileImage ? <img src={therapist.profileImage} alt="" /> : <span>{therapist.name?.[0]?.toUpperCase()}</span>}</div>
      <span className="page-kicker">THERAPIST PROFILE</span><h1>{therapist.name}</h1><p className="public-tagline">A thoughtful space for your wellbeing.</p>
      {therapist.bio && <div className="public-bio"><h2>About</h2><p>{therapist.bio}</p></div>}
      {therapist.specializations?.length > 0 && <div className="public-bio"><h2>Areas of support</h2><div className="tag-list">{therapist.specializations.map((item) => <span className="profile-tag" key={item}>{item}</span>)}</div></div>}
      {therapist.languages?.length > 0 && <div className="public-bio"><h2>Languages</h2><p>{therapist.languages.join(' · ')}</p></div>}
      <section className="booking-section" aria-labelledby="booking-heading"><div><span className="page-kicker">A FIRST STEP</span><h2 id="booking-heading">Find a time to connect</h2><p>Choose a time that works for you. Times below use your selected timezone.</p></div>
        {confirmation ? <div className="booking-confirmation" role="status"><span className="confirmation-mark">✓</span><div><strong>Your session request is booked</strong><p>{formatInTimeZone(new Date(confirmation.startAtUtc), confirmation.timezone, 'EEEE, MMMM d, yyyy · h:mm a')} ({confirmation.timezone})</p><small>{confirmation.durationMinutes} minute appointment with {therapist.name}</small><p className="booking-intake-next-step"><a className="button button-dark booking-intake-cta" href={confirmation.intakeUrl}>Complete your intake and consent <span aria-hidden="true">↗</span></a></p></div><button type="button" className="quiet-link" onClick={() => setConfirmation(null)}>Book another</button></div> : !therapist.bookingDurations?.length ? <div className="booking-empty">Online appointments are not available yet. Please check back soon.</div> : <>
          <div className="booking-controls"><label>Appointment date<input type="date" min={minDate} value={date} onChange={(event) => setDate(event.target.value)} /></label><label>Session length<select value={duration} onChange={(event) => setDuration(event.target.value)}>{therapist.bookingDurations.map((item) => <option key={item} value={item}>{item} minutes</option>)}</select></label><label>Your timezone<input list="known-timezones" value={timezone} onChange={(event) => setTimezone(event.target.value)} /><datalist id="known-timezones">{[browserTimezone, 'Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Australia/Sydney'].map((zone) => <option value={zone} key={zone} />)}</datalist></label></div>
          <div className="slot-picker"><h3>Available times</h3>{slotsLoading ? <p className="schedule-empty">Finding available times…</p> : bookingError && !slots.length ? <p className="form-alert">{bookingError}</p> : slots.length ? <div className="slot-grid">{slots.map((slot) => <button className={`slot-option${selectedSlot?.startAtUtc === slot.startAtUtc ? ' selected' : ''}`} type="button" key={`${slot.startAtUtc}-${slot.durationMinutes}`} onClick={() => { setBookingError(''); setSelectedSlot(slot); }}>{slot.localDate !== date ? `${slot.localDate} · ` : ''}{slot.localTime}</button>)}</div> : <p className="schedule-empty">No times are available on this date. Try another day.</p>}</div>
          {selectedSlot && <form className="booking-form" onSubmit={submitBooking}><h3>Where should we send your confirmation?</h3><label>Your name<input required minLength="2" maxLength="100" autoComplete="name" value={clientName} onChange={(event) => setClientName(event.target.value)} /></label><label>Email address<input required type="email" maxLength="254" autoComplete="email" value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} /></label>{payments.sessionPricePaise > 0 && <label className="payment-opt-in"><input type="checkbox" checked={payAdvance} onChange={(e) => setPayAdvance(e.target.checked)} /> Pay advance securely · ₹{(payments.sessionPricePaise / 100).toFixed(2)} (Razorpay test mode)</label>}{bookingError && <div className="form-alert" role="alert">{bookingError}</div>}<button className="button button-dark" disabled={booking}>{booking ? 'Confirming…' : 'Confirm appointment'} <span>↗</span></button></form>}
          {paymentState && <div className="payment-state" role="status">{paymentState}{invoiceLink && <button type="button" className="quiet-link" onClick={async () => { try { const response = await api.get(`/payments/public/invoice/${encodeURIComponent(invoiceLink.orderId)}`, { responseType: 'blob', headers: { 'X-Invoice-Access-Token': invoiceLink.token } }); downloadInvoice(response.data, 'unfazed-invoice.pdf'); } catch (e) { setPaymentState(getApiError(e)); } }}>Download invoice PDF ↓</button>}</div>}
          {payments.configured && payments.packages?.length > 0 && <section className="public-packages"><span className="page-kicker">SESSION PACKAGES</span><h3>Support that continues</h3><div className="package-buyer-fields"><label>Your name<input autoComplete="name" value={clientName} onChange={(e) => setClientName(e.target.value)} /></label><label>Email address<input type="email" autoComplete="email" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} /></label></div><div className="public-package-grid">{payments.packages.map((plan) => <article key={plan.id}><strong>{plan.name}</strong><span>{plan.sessionsCount} sessions · valid {plan.validityDays} days</span><b>₹{(plan.totalPricePaise / 100).toFixed(2)}</b><button type="button" className="button button-outline" disabled={packageBusy} onClick={() => purchasePackage(plan)}>Purchase securely</button></article>)}</div></section>}
        </>}
      </section>
    </section>
    <footer className="public-footer">A little more ease, with <Link to="/">unfazed</Link></footer>
  </main>;
}

