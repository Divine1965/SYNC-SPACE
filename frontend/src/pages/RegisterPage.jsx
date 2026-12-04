import { useState } from 'react';
import { ArrowLeft, UserRoundPlus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import Brand from '../components/Brand.jsx';
import ErrorMessage from '../components/ErrorMessage.jsx';
import { register } from '../services/authService.js';
import getApiErrorMessage from '../utils/getApiErrorMessage.js';
import useAppStore from '../store/useAppStore.js';

export default function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useAppStore((state) => state.setSession);
  const setNotification = useAppStore((state) => state.setNotification);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const session = await register({ name, email, password });
      setSession(session.user, session.token);
      setNotification({ type: 'success', message: 'Account created successfully.' });
      navigate('/dashboard', { replace: true });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Unable to create your account. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-aside">
        <Brand />
        <div className="auth-aside-copy">
          <h1 className="font-display">Make room for work in flow.</h1>
          <p>We’re building a workspace that helps your work feel at home on every device.</p>
        </div>
        <div className="auth-aside-foot">Your next session starts here.</div>
      </section>
      <section className="auth-main">
        <div className="auth-form-wrap">
          <h2 className="font-display">Create your account</h2>
          <p>Create an account to start organizing your work.</p>
          {error && <ErrorMessage title="Registration failed" message={error} />}
          <form onSubmit={handleSubmit}>
            <label className="form-label" htmlFor="name">Name</label>
            <input
              className="form-input"
              id="name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
            />
            <label className="form-label" htmlFor="register-email">Email address</label>
            <input
              className="form-input"
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              required
            />
            <label className="form-label" htmlFor="register-password">Password</label>
            <input
              className="form-input"
              id="register-password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              maxLength={72}
              required
            />
            <button className="button button-primary" type="submit" disabled={isSubmitting}>
              <UserRoundPlus size={15} /> {isSubmitting ? 'Creating account…' : 'Create account'}
            </button>
          </form>
          <Link className="back-link" to="/"><ArrowLeft size={14} /> Back to home</Link>
        </div>
      </section>
    </main>
  );
}

