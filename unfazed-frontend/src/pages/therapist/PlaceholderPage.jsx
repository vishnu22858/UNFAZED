import { Link, useParams } from 'react-router-dom';
import DashboardLayout from './DashboardLayout.jsx';
import PaymentsPage from './PaymentsPage.jsx';

const sections = {
  clients: ['Clients', 'Your client records will live here.'],
  schedule: ['Schedule', 'Availability and appointment booking will live here.'],
  notes: ['Notes', 'Your private and shared session notes will live here.'],
  payments: ['Payments', 'Packages and invoices will live here.'],
  chat: ['Chat', 'Secure client conversations will live here.'],
  analytics: ['Analytics', 'Practice insights will live here.'],
};

export default function PlaceholderPage() {
  const { section } = useParams();
  if (section === 'payments') return <PaymentsPage />;
  const [title, description] = sections[section] || ['Coming soon', 'This area is being prepared.'];
  return <DashboardLayout><section className="placeholder-wrap"><div className="placeholder-mark">✳</div><span className="page-kicker">YOUR PRACTICE, AT YOUR PACE</span><h1>{title}</h1><p>{description} We’ll build this module with you, one thoughtful step at a time.</p><Link className="button button-dark" to="/dashboard">Back to dashboard <span>↗</span></Link></section></DashboardLayout>;
}
