import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import DashboardLayout from './DashboardLayout.jsx';
import UpgradePrompt from '../../components/common/UpgradePrompt.jsx';
import api, { getApiError } from '../../api/client.js';
import { analyticsRequest, initialAnalyticsRange } from '../../utils/analytics.js';

const inr = (paise) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format((paise || 0) / 100);
const labelMonth = (month) => new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState(null); const [months, setMonths] = useState(6); const [maxMonths, setMaxMonths] = useState(6); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [upgradeEntitlement, setUpgradeEntitlement] = useState(null);
  async function load(range = months) {
    setLoading(true); setError('');
    try { const { data } = await analyticsRequest(api, range); setAnalytics(data.analytics); setMonths(range); }
    catch (e) { setError(getApiError(e)); if (e.response?.data?.code === 'FEATURE_ENTITLEMENT_REQUIRED') setUpgradeEntitlement(e.response.data.entitlement); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    api.get('/subscription/entitlements').then(({ data }) => {
      const depth = data.entitlements?.find((item) => item.featureKey === 'analytics_depth_months');
      const allowedMonths = Number.isInteger(depth?.limit) && depth.limit > 0 ? Math.min(36, depth.limit) : 6;
      const initialRange = initialAnalyticsRange(allowedMonths);
      if (active) { setMaxMonths(allowedMonths); setMonths(initialRange); load(initialRange); }
    }).catch((e) => {
      if (!active) return;
      if (e.response?.data?.code === 'FEATURE_ENTITLEMENT_REQUIRED') setUpgradeEntitlement(e.response.data.entitlement);
      setError(getApiError(e)); setLoading(false);
    });
    return () => { active = false; };
  }, []);
  return <DashboardLayout><header className="workspace-header"><div><span className="page-kicker">YOUR PRACTICE</span><h1>Analytics</h1><p>Revenue, active clients, and appointment attendance.</p></div><label className="analytics-range">Revenue history<select value={months} onChange={(e) => load(Number(e.target.value))}>{Array.from({ length: maxMonths }, (_, index) => index + 1).map((value) => <option value={value} key={value}>Last {value} {value === 1 ? 'month' : 'months'}</option>)}</select></label></header>
    {error && <p className="form-alert" role="alert">{error}</p>}
    {loading ? <p className="schedule-empty">Loading practice analytics…</p> : analytics && <>
      <section className="analytics-summary" aria-label="Practice summary"><article className="dashboard-card"><span className="page-kicker">ACTIVE CLIENTS</span><strong>{analytics.activeClients}</strong><small>Client records with active status</small></article><article className="dashboard-card"><span className="page-kicker">NO-SHOW RATE</span><strong>{(analytics.noShowRate * 100).toFixed(1)}%</strong><small>{analytics.noShowCount} no-shows across {analytics.eligibleSessionCount} completed or no-show appointments</small></article><article className="dashboard-card"><span className="page-kicker">CAPTURED REVENUE</span><strong>{inr(analytics.revenueTrend.reduce((total, row) => total + row.revenuePaise, 0))}</strong><small>Gross captured payments in this period</small></article></section>
      <section className="dashboard-card analytics-chart-card"><div className="card-heading"><div><span className="page-kicker">REVENUE TREND</span><h2>Captured revenue by month</h2></div></div>{analytics.revenueTrend.length ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={analytics.revenueTrend} margin={{ top: 12, right: 18, left: 8, bottom: 8 }}><CartesianGrid stroke="#edf0e9" vertical={false}/><XAxis dataKey="month" tickFormatter={labelMonth}/><YAxis tickFormatter={(value) => inr(value)}/><Tooltip labelFormatter={labelMonth} formatter={(value) => [inr(value), 'Revenue']}/><Line type="monotone" dataKey="revenuePaise" name="Revenue" stroke="#526c55" strokeWidth={3} dot={{ r: 3 }}/></LineChart></ResponsiveContainer></div> : <p className="schedule-empty">No revenue data for this period.</p>}</section>
    </>}
    <UpgradePrompt open={Boolean(upgradeEntitlement)} entitlement={upgradeEntitlement} onClose={() => setUpgradeEntitlement(null)} />
  </DashboardLayout>;
}
