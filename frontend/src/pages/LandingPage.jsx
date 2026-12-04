import { ArrowRight, ArrowUpRight, Cloud, FileText, Laptop, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import Brand from '../components/Brand.jsx';

const features = [
  { icon: <RefreshCw size={19} />, title: 'Pick up where you left off', text: 'Restore your last saved section, document, notes, tasks, and editor context after a refresh or interruption.' },
  { icon: <Cloud size={19} />, title: 'Work across devices', text: 'Revisioned updates and authenticated live notifications keep authorized workspace sessions in sync.' },
  { icon: <ShieldCheck size={19} />, title: 'Keep working offline', text: 'Cached workspaces save locally and queue changes until the server confirms synchronization.' },
];

export default function LandingPage() {
  return (
    <>
      <header className="app-navbar">
        <Brand />
        <nav className="navbar-links" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <Link to="/dashboard">Workspace</Link>
        </nav>
        <div className="navbar-actions">
          <Link className="button button-quiet" to="/login">Log in</Link>
          <Link className="button button-primary" to="/register">Get started <ArrowUpRight size={15} /></Link>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> A calmer way to get back to work</div>
            <h1 className="font-display">Your work,<br /><span>right where</span><br />you left it.</h1>
            <p className="hero-description">
              Keep your working context saved locally and sync changes when connectivity returns, so you can continue on cached workspaces while offline.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" to="/dashboard">Explore the workspace <ArrowRight size={16} /></Link>
              <a className="button button-outline" href="#how-it-works">See how it works</a>
            </div>
            <div className="hero-footnote">Offline editing is available for cached workspaces · Changes sync when you are back online</div>
          </div>
          <div className="hero-art" aria-label="Illustration of a workspace concept">
            <div className="orbit" />
            <div className="floating-chip top"><span className="chip-icon"><Cloud size={15} /></span>Workspace concept</div>
            <div className="workspace-card">
              <div className="card-heading">
                <div>                <div className="card-title">Your workspace</div><div className="card-subtitle">Recovery at a glance</div></div>
                <span className="status-pill"><span className="eyebrow-dot" style={{ width: 5, height: 5, background: '#41a778' }} /> Preview</span>
              </div>
              <div style={{ marginTop: 19 }}>
                <div className="file-row">
                  <span className="file-icon"><FileText size={16} /></span>
                  <div><div className="file-name">Working context</div><div className="file-meta">Your place to pick things back up</div></div>
                </div>
                <div className="file-row">
                  <span className="file-icon" style={{ color: '#42a779', background: '#edf8f2' }}><Laptop size={16} /></span>
                  <div><div className="file-name">Connected devices</div><div className="file-meta">Continuity across your screens</div></div>
                </div>
              </div>
              <div className="device-row">
                <div><div className="device-label">Made for your devices</div><div className="device-list"><Laptop size={14} /> Desktop <span style={{ color: '#c4c3ce' }}>·</span><Smartphone size={13} /> Mobile</div></div>
                <span className="sync-indicator"><RefreshCw size={15} /></span>
              </div>
            </div>
            <div className="floating-chip bottom"><span className="chip-icon" style={{ color: '#40a579', background: '#eef9f3' }}><ShieldCheck size={15} /></span>Recovery-minded by design</div>
          </div>
        </section>

        <section className="section" id="how-it-works">
          <div className="section-inner">
            <div className="section-heading">
              <span className="eyebrow"><span className="eyebrow-dot" /> Built for the way work happens</span>
              <h2 className="font-display">The thread that keeps work together.</h2>
              <p>SyncSpace combines local recovery, ordered offline synchronization, and revision history to keep interrupted work recoverable.</p>
            </div>
            <div className="feature-grid">
              {features.map((feature) => (
                <article className="feature-card" key={feature.title}>
                  <span className="feature-icon">{feature.icon}</span>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className="footer"><Brand /><span>© {new Date().getFullYear()} SyncSpace · Keep your work in reach</span></footer>
    </>
  );
}

