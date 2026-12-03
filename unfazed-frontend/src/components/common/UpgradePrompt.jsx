const featureNames = {
  max_active_clients: 'active client limit',
  shared_notes: 'shared clinical notes',
  detailed_analytics: 'detailed analytics',
  analytics_depth_months: 'longer analytics history',
  analytics_access: 'analytics',
};

export default function UpgradePrompt({ entitlement, open, onClose }) {
  if (!open || !entitlement) return null;
  const feature = featureNames[entitlement.featureKey] || 'this feature';
  return <div className="upgrade-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="upgrade-dialog" role="dialog" aria-modal="true" aria-labelledby="upgrade-title">
      <button type="button" className="upgrade-close" aria-label="Close upgrade prompt" onClick={onClose}>×</button>
      <span className="page-kicker">PLAN LIMIT</span><h2 id="upgrade-title">Upgrade to use {feature}</h2>
      <p>{entitlement.reason === 'active_client_limit_reached' ? `Your current plan is at its ${entitlement.limit}-client limit (${entitlement.current} active).` : entitlement.reason === 'analytics_depth_exceeded' ? `Your plan includes up to ${entitlement.limit} months of analytics.` : `Your current plan does not include ${feature}.`}</p>
      <div className="upgrade-tier-list">{(entitlement.upgradeTiers || []).filter((tier) => tier.displayOrder > (entitlement.currentTier?.displayOrder || 0)).map((tier) => <article key={tier.key}><div><strong>{tier.name}</strong><span>{tier.description}</span></div><small>{tier.maxActiveClients == null ? 'Unlimited active clients' : `Up to ${tier.maxActiveClients} active clients`} · {tier.analyticsDepthMonths} months analytics</small><button type="button" disabled>Upgrade checkout coming soon</button></article>)}</div>
      <p className="upgrade-note">Subscription checkout is not configured yet. Your current plan and data remain unchanged.</p>
    </section>
  </div>;
}
