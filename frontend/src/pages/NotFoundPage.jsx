import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import Brand from '../components/Brand.jsx';

export default function NotFoundPage() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div style={{ maxWidth: 430, textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 55 }}><Brand /></div>
        <div className="eyebrow">404 · Page not found</div>
        <h1 className="font-display" style={{ fontSize: 42, letterSpacing: '-.06em', margin: '18px 0 10px' }}>We lost that page.</h1>
        <p style={{ color: '#85889a', fontSize: 13, lineHeight: 1.7 }}>The page may have moved, or the address might be incorrect.</p>
        <Link className="button button-primary" style={{ marginTop: 15 }} to="/"><ArrowLeft size={15} /> Return home</Link>
      </div>
    </main>
  );
}

