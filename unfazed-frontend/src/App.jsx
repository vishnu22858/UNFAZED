import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import ProtectedRoute from './routes/ProtectedRoute.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LoginPage from './pages/auth/LoginPage.jsx';
import RegisterPage from './pages/auth/RegisterPage.jsx';
import DashboardPage from './pages/therapist/DashboardPage.jsx';
import ProfilePage from './pages/therapist/ProfilePage.jsx';
import PlaceholderPage from './pages/therapist/PlaceholderPage.jsx';
import SchedulingPage from './pages/therapist/SchedulingPage.jsx';
import PublicTherapistPage from './pages/PublicTherapistPage.jsx';
import ClientsPage from './pages/therapist/ClientsPage.jsx';
import ClientDetailPage from './pages/therapist/ClientDetailPage.jsx';
import PublicIntakePage from './pages/PublicIntakePage.jsx';
import PaymentsPage from './pages/therapist/PaymentsPage.jsx';

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="auth-loading">Getting your space ready…</div>;
  return user ? <Navigate to="/dashboard" replace /> : children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/profile" element={<ProfilePage />} />
        <Route path="/dashboard/schedule" element={<SchedulingPage />} />
        <Route path="/dashboard/clients" element={<ClientsPage />} />
        <Route path="/dashboard/clients/:id" element={<ClientDetailPage />} />
        <Route path="/dashboard/payments" element={<PaymentsPage />} />
        <Route path="/dashboard/:section" element={<PlaceholderPage />} />
      </Route>
      <Route path="/:slug" element={<PublicTherapistPage />} />
      <Route path="/intake/:token" element={<PublicIntakePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>;
}
