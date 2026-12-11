import { useState } from 'react';
import { api, isConfigured, setToken, setUser, type AccountUser } from '../lib/api';
import { MailIcon, LockIcon, UserIcon, PhoneIcon, CheckIcon, UsersIcon, TruckIcon } from './Icons';
import { BusyButton } from './ui';

interface Props { onAuth: (user: AccountUser) => void }

type Mode = 'login' | 'signup';

/** Email-OTP + 4-digit PIN accounts against the MetrePi Apps Script backend. */
export function AuthCard({ onAuth }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [otp, setOtp] = useState('');
  const [name, setName] = useState('');
  const [intent, setIntent] = useState<'passenger' | 'driver' | 'both'>('passenger');

  const configured = isConfigured();
  const digits = (v: string) => v.replace(/\D/g, '').slice(-10);

  function done(r: { token: string; user: AccountUser }) {
    setToken(r.token);
    setUser(r.user);
    onAuth(r.user);
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something failed'); }
    finally { setBusy(''); }
  }

  const loginPin = () => run('login', async () => {
    const r = await api.loginWithPin(email || phone, pin);
    done(r);
  });
  const sendLoginOtp = () => run('otp', async () => {
    await api.sendOtp(email ? { email, purpose: 'login' } : { phone: digits(phone), purpose: 'login' });
    setOtpSent(true);
  });
  const verifyLoginOtp = () => run('verify', async () => {
    const r = await api.verifyOtp(email ? { email, code: otp } : { phone: digits(phone), code: otp });
    done(r);
  });
  const sendSignupOtp = () => run('otp', async () => {
    if (pin !== pin2) throw new Error('PINs do not match');
    if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
    await api.sendOtp({ email, purpose: 'signup' });
    setOtpSent(true);
  });
  const signup = () => run('signup', async () => {
    if (pin !== pin2) throw new Error('PINs do not match');
    if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
    const r = await api.registerWithOtp({ name, phone: digits(phone), email, pin, pinConfirm: pin2, code: otp, intent });
    done(r);
  });

  if (!configured) {
    return (
      <div className="card auth-card">
        <h2>Account</h2>
        <p className="hint">The backend is not configured in this build. Deploy <code>code.gs</code> and set the backend URL in GitHub Actions, then reload.</p>
      </div>
    );
  }

  return (
    <div className="card auth-card">
      <div className="auth-tabs">
        <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); }}>Login</button>
        <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => { setMode('signup'); setError(''); }}>Sign up</button>
      </div>

      {mode === 'login' ? (
        <>
          <h2>Welcome back</h2>
          <p className="hint">Login with email or phone number.</p>
          <label className="field-label">Email or phone</label>
          <input value={email || phone} onChange={(e) => { const v = e.target.value; if (v.includes('@')) { setEmail(v); setPhone(''); } else { setPhone(v); setEmail(''); } }} placeholder="you@example.com or 10-digit mobile" />
          <label className="field-label">4-digit PIN</label>
          <input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="Enter PIN" />
          <BusyButton className="primary" busy={busy === 'login'} busyLabel="Signing in…" disabled={pin.length !== 4} progress={busy === 'login' ? 60 : undefined} onClick={loginPin}>Login</BusyButton>
          <div className="or-line"><span>or login with OTP</span></div>
          <BusyButton busy={busy === 'otp'} busyLabel="Sending OTP…" progress={busy === 'otp' ? 55 : undefined} onClick={sendLoginOtp}>Send OTP to mail</BusyButton>
          {otpSent && (
            <>
              <label className="field-label">OTP sent to your mail</label>
              <input inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="6-digit OTP" />
              <BusyButton className="primary" busy={busy === 'verify'} busyLabel="Verifying…" disabled={otp.length !== 6} progress={busy === 'verify' ? 65 : undefined} onClick={verifyLoginOtp}>Verify &amp; login</BusyButton>
            </>
          )}
          <p className="hint">New here? <a href="#signup" onClick={(e) => { e.preventDefault(); setMode('signup'); }}>Create an account</a></p>
        </>
      ) : (
        <>
          <h2>Create account</h2>
          <p className="hint">Choose how you will use MetrePi.</p>
          <div className="role-select three">
            <button type="button" className={intent === 'passenger' ? 'on' : ''} onClick={() => setIntent('passenger')}><UserIcon size={16} /> Passenger</button>
            <button type="button" className={intent === 'driver' ? 'on' : ''} onClick={() => setIntent('driver')}><TruckIcon size={16} /> Driver</button>
            <button type="button" className={intent === 'both' ? 'on' : ''} onClick={() => setIntent('both')}><UsersIcon size={16} /> Both</button>
          </div>
          <label className="field-label"><UserIcon size={12} /> Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
          <label className="field-label"><PhoneIcon size={12} /> Phone number</label>
          <input inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" />
          <label className="field-label"><MailIcon size={12} /> Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <div className="field-row">
            <div>
              <label className="field-label"><LockIcon size={12} /> PIN</label>
              <input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4 digits" />
            </div>
            <div>
              <label className="field-label"><LockIcon size={12} /> Confirm</label>
              <input type="password" inputMode="numeric" maxLength={4} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} placeholder="4 digits" />
            </div>
          </div>
          <BusyButton busy={busy === 'otp'} busyLabel="Sending OTP…" progress={busy === 'otp' ? 55 : undefined} onClick={sendSignupOtp}>Send OTP to mail</BusyButton>
          {otpSent && (
            <>
              <label className="field-label">Email verification OTP</label>
              <input inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="6-digit OTP" />
              <BusyButton className="primary" busy={busy === 'signup'} busyLabel="Creating account…" disabled={otp.length !== 6} progress={busy === 'signup' ? 70 : undefined} onClick={signup}>Sign up</BusyButton>
            </>
          )}
          <p className="hint">Already registered? <a href="#login" onClick={(e) => { e.preventDefault(); setMode('login'); }}>Login</a></p>
        </>
      )}

      {error && <p className="hint error" role="alert">{error}</p>}
      {busy && <div className="auth-progress"><i /></div>}
      {mode === 'signup' && intent !== 'passenger' && <p className="hint"><CheckIcon size={12} /> After signup, submit your vehicle, licence and ID on this page for admin approval{intent === 'both' ? ' — you can still book rides as a passenger meanwhile' : ''}.</p>}
    </div>
  );
}
