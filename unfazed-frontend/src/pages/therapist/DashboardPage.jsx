import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import DashboardLayout from './DashboardLayout.jsx';

const stats = [
  { label: 'Upcoming sessions', value: '—', note: 'Sample data appears when scheduling is set up', icon: '◷' },
  { label: 'Active clients', value: '—', note: 'Manage client records in Clients', icon: '♡' },
  { label: 'Profile visits', value: '—', note: 'Analytics will appear here', icon: '↗' },
];

export default function DashboardPage() {
  const { user } = useAuth();
  const publicProfileUrl = user?.slug ? `${window.location.origin}/${user.slug}` : null;
  return (
    <DashboardLayout>
      <header className="workspace-header"><div><span className="page-kicker">YOUR PRACTICE, IN ONE PLACE</span><h1>Good day, {user?.name?.split(' ')[0] || 'there'}.</h1><p>Take a breath. Here’s a little overview of your space.</p></div><Link className="button button-dark" to="/dashboard/profile">Edit your profile <span aria-hidden="true">↗</span></Link></header>
      <section className="stat-grid grid gap-4" aria-label="Practice overview">
        {stats.map((stat) => <article className="stat-card" key={stat.label}><div className="stat-top"><span>{stat.label}</span><span className="stat-icon">{stat.icon}</span></div><strong>{stat.value}</strong><small>{stat.note}</small></article>)}
      </section>
      <div className="dashboard-grid">
        <section className="dashboard-card profile-summary-card"><div className="card-heading"><div><span className="page-kicker">YOUR PUBLIC SPACE</span><h2>Therapist profile</h2></div><Link to="/dashboard/profile" className="quiet-link">Edit profile ↗</Link></div>
          <div className="profile-summary"><div className="profile-avatar">{user?.name?.[0]?.toUpperCase() || 'T'}</div><div><h3>{user?.name}</h3><p>{user?.bio || 'Add a short introduction to help clients get to know you.'}</p>{publicProfileUrl && <a className="profile-link-label" href={publicProfileUrl} target="_blank" rel="noreferrer">{publicProfileUrl}</a>}</div></div>
          {user?.slug && <Link className="public-link" to={`/${user.slug}`} target="_blank" rel="noreferrer">View your public profile <span>↗</span></Link>}
        </section>
        <section className="dashboard-card next-card"><span className="card-sparkle">✳</span><span className="page-kicker">A GOOD PLACE TO BEGIN</span><h2>Make this space yours.</h2><p>Add your approach, specialties and languages so people can find the right care for them.</p><Link className="button button-outline" to="/dashboard/profile">Complete your profile <span>↗</span></Link></section>
      </div>
      <p className="sample-note">Your practice statistics will populate as you add clients and schedule sessions. This dashboard currently uses placeholders.</p>
    </DashboardLayout>
  );
}
