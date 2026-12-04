import { useState } from 'react';
import { ArrowLeft, LockKeyhole } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import Brand from '../components/Brand.jsx';
import ErrorMessage from '../components/ErrorMessage.jsx';
import { login } from '../services/authService.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';
import useAppStore from '../store/useAppStore.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAppStore((state) => state.setSession);
  const setNotification = useAppStore((state) => state.setNotification);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const session = await login({ email, password });
      setSession(session.user, session.token);
      setNotification({ type: 'success', message: 'Signed in successfully.' });
      navigate('/dashboard', { replace: true });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Unable to sign in. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-aside">
        <Brand />
        <div className="auth-aside-copy">
          <h1 className="font-display">Good to have you back.</h1>
          <p>Sign in securely to continue with the workspaces saved to your account.</p>
        </div>
        <div className="auth-aside-foot">A calmer way to pick up where you left off.</div>
      </section>
      <section className="auth-main">
        <div className="auth-form-wrap">
          <h2 className="font-display">Welcome back</h2>
          <p>Sign in to pick up your workspace where you left off.</p>
          {error && <ErrorMessage title="Sign in failed" message={error} />}
          <form onSubmit={handleSubmit}>
            <label className="form-label" htmlFor="email">Email address</label>
            <input
              className="form-input"
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <label className="form-label" htmlFor="password">Password</label>
            <input
              className="form-input"
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button className="button button-primary" type="submit" disabled={isSubmitting}>
              <LockKeyhole size={15} /> {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <Link className="back-link" to="/"><ArrowLeft size={14} /> Back to home</Link>
        </div>
      </section>
    </main>
  );
}

