import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { describeError } from '../api/vaultis';
import { useAuth } from '../auth';
import { Header } from '../components/Logo';
import { ErrorNote } from '../components/ui';

export default function Signup() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Create account · Vaultis';
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signUp(email.trim(), password, displayName.trim());
      navigate('/', { replace: true });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <Header title="VAULTIS" subtitle="Private by design" />
      <form onSubmit={submit}>
        <div className="h3">Create your account</div>
        <div className="fld">
          <label htmlFor="name">Name</label>
          <input
            id="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={60}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </div>
        <div className="fld">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="fld">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <div className="sub">At least 10 characters. Your password is stored only as a scrypt hash.</div>
        {error && <ErrorNote message={error} />}
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Start 3-day trial'}
        </button>
        <div className="sub" style={{ textAlign: 'center' }}>
          Already have an account? <Link className="linkbtn" to="/login">Sign in</Link>
        </div>
      </form>
    </div>
  );
}
