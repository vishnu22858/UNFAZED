import { Link } from 'react-router-dom';

export default function AuthFrame({ eyebrow, title, description, children, footer }) {
  return (
    <main className="auth-page min-h-screen">
      <div className="auth-decoration auth-decoration-one" /><div className="auth-decoration auth-decoration-two" />
      <Link className="brand auth-brand" to="/"><span className="brand-mark">u</span> unfazed</Link>
      <section className="auth-card rounded-xl shadow-lg">
        <div className="auth-eyebrow"><span className="eyebrow-dot" />{eyebrow}</div>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
        <div className="auth-footer">{footer}</div>
      </section>
      <p className="auth-bottom-note">A little more ease for the work that matters.</p>
    </main>
  );
}
