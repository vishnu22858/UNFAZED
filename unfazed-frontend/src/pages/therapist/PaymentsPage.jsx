import { useEffect, useState } from 'react';
import DashboardLayout from './DashboardLayout.jsx';
import api, { getApiError } from '../../api/client.js';
import { formatPaiseForInput, parseInrInputToPaise } from '../../utils/money.js';
import { buildPackagePayload, packagePriceInputFromPaise } from '../../utils/packagePricing.js';

const money = (paise = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
function downloadInvoice(blob, filename) { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
const sizes = [3, 6, 12];
function initialPackages() { return sizes.map((count) => ({ sessionsCount: count, name: `${count} session package`, totalPriceInr: '', validityDays: 365, active: false })); }
export default function PaymentsPage() {
  const [pricing, setPricing] = useState({ platformFeeBps: 0, practiceName: '', practiceAddress: '', gstin: '', gstRateBps: '' });
  const [sessionPriceInput, setSessionPriceInput] = useState('0');
  const [packages, setPackages] = useState(initialPackages()); const [payments, setPayments] = useState([]); const [balances, setBalances] = useState([]);
  const [configured, setConfigured] = useState(false); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [config, price, plans, history, entitlement] = await Promise.all([api.get('/payments/config'), api.get('/payments/pricing'), api.get('/payments/packages'), api.get('/payments'), api.get('/payments/balances')]);
      setConfigured(config.data.configured);
      const { sessionPricePaise, ...pricingSettings } = price.data.pricing;
      setSessionPriceInput(formatPaiseForInput(sessionPricePaise));
      setPricing({ ...pricingSettings, gstRateBps: pricingSettings.gstRateBps == null ? '' : pricingSettings.gstRateBps / 100 });
      setPackages(initialPackages().map((row) => { const saved = plans.data.packages.find((item) => item.sessions_count === row.sessionsCount); return saved ? { sessionsCount: saved.sessions_count, name: saved.name, totalPriceInr: packagePriceInputFromPaise(saved.total_price_paise), validityDays: saved.validity_days, active: saved.active } : row; }));
      setPayments(history.data.payments); setBalances(entitlement.data.packages);
    } catch (e) { setError(getApiError(e)); }
  }
  useEffect(() => { load(); }, []);
  function editPrice(key, value) { setPricing((current) => ({ ...current, [key]: value })); }
  function editPackage(index, key, value) { setPackages((current) => current.map((item, i) => i === index ? { ...item, [key]: value } : item)); }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const sessionPricePaise = parseInrInputToPaise(sessionPriceInput);
      if (sessionPricePaise == null || sessionPricePaise > 100000000) throw new Error('Enter a valid INR session price with up to two decimal places.');
      const packagePayload = buildPackagePayload(packages);
      await api.put('/payments/pricing', { ...pricing, sessionPricePaise, platformFeeBps: Math.round(Number(pricing.platformFeeBps) * 100), gstRateBps: pricing.gstRateBps === '' ? null : Math.round(Number(pricing.gstRateBps) * 100) });
      await api.put('/payments/packages', { packages: packagePayload });
      setMessage('Payment settings saved.'); await load();
    } catch (e) { setError(e.response ? getApiError(e) : (e.message || getApiError(e))); } finally { setBusy(false); }
  }
  return <DashboardLayout><header className="workspace-header"><div><span className="page-kicker">PAYMENTS & PACKAGES</span><h1>Money, made a little clearer.</h1><p>Set your session price, manage packages and view captured payments.</p></div></header>
    {!configured && <div className="form-alert" role="status">Razorpay is unavailable. Add test credentials and a webhook secret to the backend environment to accept online payments.</div>}
    {message && <div className="success-banner" role="status">{message}</div>}{error && <div className="form-alert" role="alert">{error}</div>}
    <form className="dashboard-card payment-settings" onSubmit={save}><div className="card-heading"><div><span className="page-kicker">YOUR PRICING</span><h2>Single sessions and packages</h2></div><span className="availability-hint">Prices are entered in INR</span></div>
      <div className="payment-price-row"><label>Single session price<input type="text" inputMode="decimal" autoComplete="off" value={sessionPriceInput} onChange={(e) => setSessionPriceInput(e.target.value)} /></label><label>Platform fee (%)<input type="number" min="0" max="30" step="0.01" value={Number(pricing.platformFeeBps || 0) / 100} onChange={(e) => editPrice('platformFeeBps', e.target.value)} /></label></div>
      <h3 className="payment-subhead">Session packages</h3><div className="package-config-grid">{packages.map((p, index) => <article className="package-config" key={p.sessionsCount}><label className="package-enable"><input type="checkbox" checked={p.active} onChange={(e) => editPackage(index, 'active', e.target.checked)} /> Offer {p.sessionsCount} sessions</label><label>Package name<input value={p.name} onChange={(e) => editPackage(index, 'name', e.target.value)} /></label><label>Total price (INR)<input type="number" min="1" step="0.01" value={p.totalPriceInr} onChange={(e) => editPackage(index, 'totalPriceInr', e.target.value)} /></label><label>Validity (days)<input type="number" min="1" max="3650" value={p.validityDays} onChange={(e) => editPackage(index, 'validityDays', e.target.value)} /></label></article>)}</div>
      <h3 className="payment-subhead">Invoice details</h3><div className="payment-price-row"><label>Practice name<input value={pricing.practiceName || ''} onChange={(e) => editPrice('practiceName', e.target.value)} /></label><label>GSTIN (optional)<input maxLength="15" value={pricing.gstin || ''} onChange={(e) => editPrice('gstin', e.target.value)} /></label></div><div className="payment-price-row"><label>GST rate (%) (optional)<input type="number" min="0" max="28" step="0.01" value={pricing.gstRateBps ?? ''} onChange={(e) => editPrice('gstRateBps', e.target.value)} /></label></div><label className="payment-wide-field">Practice address<input value={pricing.practiceAddress || ''} onChange={(e) => editPrice('practiceAddress', e.target.value)} /></label><p className="availability-hint">GST fields appear as “Not supplied” until you provide details. No GST is calculated automatically.</p><button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : 'Save payment settings'}</button>
    </form>
    <section className="dashboard-card payment-history"><div className="card-heading"><div><span className="page-kicker">PAYMENT HISTORY</span><h2>Recent payments</h2></div></div>{!payments.length ? <p className="schedule-empty">Captured payments will appear here.</p> : <div className="crm-table-wrap"><table className="crm-table"><thead><tr><th>Client</th><th>Description</th><th>Amount</th><th>Status</th><th>Invoice</th></tr></thead><tbody>{payments.map((p) => <tr key={p.id}><td>{p.client?.full_name || 'Client'}<small>{p.client?.email}</small></td><td>{p.description}</td><td>{money(p.amountPaise)}</td><td><span className={`status-pill ${p.status === 'captured' ? '' : 'inactive'}`}>{p.status}</span></td><td>{p.status === 'captured' && <button type="button" className="quiet-link" onClick={async () => { try { const result = await api.get(`/payments/${p.id}/invoice`, { responseType: 'blob' }); downloadInvoice(result.data, `${p.invoiceReference || 'invoice'}.pdf`); } catch (err) { setError(getApiError(err)); } }}>Download PDF ↓</button>}</td></tr>)}</tbody></table></div>}</section>
    <section className="dashboard-card payment-history"><div className="card-heading"><div><span className="page-kicker">PACKAGE BALANCES</span><h2>Active and past packages</h2></div></div>{!balances.length ? <p className="schedule-empty">Purchased package balances will appear here. Sessions are deducted when marked completed.</p> : <div className="crm-table-wrap"><table className="crm-table"><thead><tr><th>Client</th><th>Package</th><th>Remaining</th><th>Expires</th><th>Status</th></tr></thead><tbody>{balances.map((b) => <tr key={b._id}><td>{b.client_id?.full_name}</td><td>{b.package_id?.name}</td><td>{b.remaining_sessions} / {b.total_sessions}</td><td>{new Date(b.expires_at).toLocaleDateString()}</td><td>{b.status}</td></tr>)}</tbody></table></div>}</section>
  </DashboardLayout>;
}
