import { Link } from 'react-router-dom';

const Arrow = () => <span aria-hidden="true">↗</span>;

export default function LandingPage() {
  return (
    <main className="page-shell">
      <nav className="nav wrap flex items-center justify-between" aria-label="Main navigation">
        <Link className="brand" to="/" aria-label="Unfazed home"><span className="brand-mark">u</span> unfazed</Link>
        <div className="nav-links">
          <a href="#platform">Platform</a>
          <a href="#practice">For therapists</a>
        </div>
        <div className="nav-actions">
          <Link className="login-link" to="/login">Log in</Link>
          <Link className="button button-dark nav-cta shadow-sm transition hover:shadow-md" to="/register">Get started <Arrow /></Link>
        </div>
      </nav>

      <section className="hero wrap" id="platform">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> MADE FOR THE WORK THAT MATTERS</div>
          <h1>More room for<br />the <em>human</em> part.</h1>
          <p className="hero-text">A calmer way to run your therapy practice. Bring scheduling, client care and the everyday details together in one thoughtful space.</p>
          <div className="hero-actions">
            <Link className="button button-dark" to="/register">Start your practice <Arrow /></Link>
            <a className="text-link" href="#practice">See how it works <span aria-hidden="true">↓</span></a>
          </div>
          <div className="hero-note"><span className="avatar-stack"><i>✳</i><i>○</i><i>✦</i></span><span>Built with care for therapists in India</span></div>
        </div>

        <div className="hero-art" aria-label="Illustration of a calm, plant-filled therapy room">
          <div className="art-sun" />
          <div className="art-window"><div className="window-pane" /><div className="window-plant">♧</div></div>
          <div className="art-plant plant-left"><span>♧</span><i /><b /></div>
          <div className="art-chair"><div className="chair-back" /><div className="chair-seat" /><div className="chair-leg one" /><div className="chair-leg two" /><div className="chair-arm" /></div>
          <div className="art-table"><div className="table-top" /><div className="table-leg" /><div className="table-vase">✿</div></div>
          <div className="art-floor" />
          <div className="floating-card"><span className="card-icon">✦</span><div><b>A little more ease</b><small>Your practice, in balance</small></div><span className="card-check">✓</span></div>
          <div className="art-caption">A practice that feels like yours <span>✳</span></div>
        </div>
      </section>

      <section className="trust wrap" id="practice">
        <div className="trust-label">THE DETAILS, HELD WITH CARE</div>
        <div className="trust-items"><span><i>◷</i> Your time, protected</span><span><i>♡</i> Your clients, cared for</span><span><i>⌘</i> Your practice, together</span></div>
      </section>

      <section className="below-fold wrap">
        <p>Good care starts with space to breathe.</p>
        <span>Unfazed brings the practice side of your work into focus, so you can keep yours on people.</span>
      </section>
      <footer className="footer wrap"><Link className="brand" to="/"><span className="brand-mark">u</span> unfazed</Link><span>Thoughtfully made for the people who care.</span><span>© 2026 Unfazed</span></footer>
    </main>
  );
}
