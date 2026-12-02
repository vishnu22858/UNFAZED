import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

const navigation = [
  { label: 'Dashboard', path: '/dashboard', icon: '⌂', end: true },
  { label: 'Profile', path: '/dashboard/profile', icon: '◉' },
  { label: 'Clients', path: '/dashboard/clients', icon: '♡' },
  { label: 'Schedule', path: '/dashboard/schedule', icon: '◷' },
  { label: 'Notes', path: '/dashboard/notes', icon: '▤' },
  { label: 'Payments', path: '/dashboard/payments', icon: '₹' },
  { label: 'Chat', path: '/dashboard/chat', icon: '☏' },
  { label: 'Analytics', path: '/dashboard/analytics', icon: '↗' },
];

export default function DashboardLayout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const initials = user?.name?.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'TH';

  function handleLogout() {
    logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <NavLink className="brand sidebar-brand" to="/"><span className="brand-mark">u</span> unfazed</NavLink>
        <div className="sidebar-label">YOUR PRACTICE</div>
        <nav className="sidebar-nav" aria-label="Practice navigation">
          {navigation.map((item) => <NavLink key={item.path} to={item.path} end={item.end} aria-label={item.label} title={item.label} className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}><span className="sidebar-icon">{item.icon}</span>{item.label}</NavLink>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user"><div className="user-avatar">{initials}</div><div className="sidebar-user-copy"><strong>{user?.name}</strong><span>Therapist account</span></div></div>
          <button className="logout-button" onClick={handleLogout}>↪ <span>Log out</span></button>
        </div>
      </aside>
      <main className="workspace-main">{children}</main>
    </div>
  );
}
