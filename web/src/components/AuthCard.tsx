import { useEffect, useState } from 'react';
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

  const [identifier, setIdentifier] = useState(''); // login: email OR phone, one field
  const [email, setEmail] = useState(''); // signup only
  const [phone, setPhone] = useState(''); // signup only
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [otp, setOtp] = useState('');
  const [otpDeadline, setOtpDeadline] = useState(0);
  const [otpNow, setOtpNow] = useState(Date.now());
  useEffect(() => {
    if (!otpDeadline) return;
    const t = setInterval(() => setOtpNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [otpDeadline]);
  const otpSecsLeft = otpDeadline ? Math.max(0, Math.ceil((otpDeadline - otpNow) / 1000)) : 0;
  const otpExpired = otpDeadline > 0 && otpSecsLeft === 0;
  const otpTimerText = otpDeadline
    ? (otpExpired ? 'OTP expired — tap Resend for a fresh code.' : `Code expires in ${Math.floor(otpSecsLeft / 60)}:${String(otpSecsLeft % 60).padStart(2, '0')}`)
    : '';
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

  // --- login identifier (single field — no split email/phone state bugs) ---
  const idTrim = identifier.trim();
  const idIsEmail = idTrim.includes('@');
  const idValid = idIsEmail ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(idTrim) : digits(idTrim).length === 10;
  function loginIdError(): string | null {
    if (!idTrim) return 'Enter your email or 10-digit phone number to continue.';
    if (idIsEmail && !idValid) return 'That email looks incomplete — check it and try again.';
    if (!idIsEmail && !idValid) return 'Enter a valid 10-digit phone number (or your email).';
    return null;
  }
  function signupError(): string | null {
    if (name.trim().length < 3) return 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email — your OTP is sent there.';
    if (digits(phone).length !== 10) return 'Enter a valid 10-digit phone number.';
    if (!/^\d{4}$/.test(pin)) return 'PIN must be exactly 4 digits.';
    if (pin !== pin2) return 'PINs do not match.';
    return null;
  }
  function switchMode(m: Mode) {
    setMode(m);
    setError('');
    setOtp('');
    setOtpSent(false);
    setOtpDeadline(0);
  }
  function markOtpSent() {
    markOtpSent();
    setOtpDeadline(Date.now() + 5 * 60 * 1000);
    setOtpNow(Date.now());
  }

  const loginPin = () => run('login', async () => {
    const e = loginIdError(); if (e) throw new Error(e);
    if (pin.length !== 4) throw new Error('Enter your 4-digit PIN.');
    const r = await api.loginWithPin(idTrim, pin);
    done(r);
  });
  const sendLoginOtp = () => run('otp', async () => {
    const e = loginIdError(); if (e) throw new Error(e);
    await api.sendOtp(idIsEmail ? { email: idTrim, purpose: 'login' } : { phone: digits(idTrim), purpose: 'login' });
    markOtpSent();
  });
  const verifyLoginOtp = () => run('verify', async () => {
    const e = loginIdError(); if (e) throw new Error(e);
    const r = await api.verifyOtp(idIsEmail ? { email: idTrim, code: otp } : { phone: digits(idTrim), code: otp });
    done(r);
  });
  const sendSignupOtp = () => run('otp', async () => {
    const e = signupError(); if (e) throw new Error(e);
    await api.sendOtp({ email: email.trim(), purpose: 'signup' });
    markOtpSent();
  });
  const signup = () => run('signup', async () => {
    const e = signupError(); if (e) throw new Error(e);
    if (otp.length !== 6) throw new Error('Enter the 6-digit OTP sent to your email.');
    const r = await api.registerWithOtp({ name: name.trim(), phone: digits(phone), email: email.trim(), pin, pinConfirm: pin2, code: otp, intent });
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
        <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>Login</button>
        <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => switchMode('signup')}>Sign up</button>
      </div>

      {mode === 'login' ? (
        <>
          <h2>Welcome back</h2>
          <p className="hint">Login with your registered email or 10-digit phone number.</p>
          <label className="field-label">Email or phone</label>
          <input
            value={identifier}
            onChange={(e) => { setIdentifier(e.target.value); setError(''); }}
            placeholder="you@example.com or 10-digit mobile"
            autoComplete="username"
            inputMode={idIsEmail ? 'email' : 'tel'}
          />
          <label className="field-label">4-digit PIN</label>
          <input type="password" inputMode="numeric" maxLength={4} className="pin-input" value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="• • • •" autoComplete="off" />
          <BusyButton className="primary" busy={busy === 'login'} busyLabel="Signing in…" disabled={!idValid || pin.length !== 4} progress={busy === 'login' ? 60 : undefined} onClick={loginPin}>Login</BusyButton>
          <div className="or-line"><span>or login with OTP</span></div>
          <BusyButton busy={busy === 'otp'} busyLabel="Sending OTP…" disabled={!idValid} progress={busy === 'otp' ? 55 : undefined} onClick={sendLoginOtp}>Send OTP to mail</BusyButton>
          {idTrim && !idIsEmail && <p className="hint">OTP is emailed to the address registered with this number.</p>}
          {otpSent && (
            <>
              <label className="field-label">OTP sent to your mail</label>
              <input inputMode="numeric" maxLength={6} className="pin-input otp-input" value={otp} onChange={(e) => { setOtp(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="6-digit OTP" autoComplete="one-time-code" />
              {otpTimerText && <p className={`hint ${otpExpired ? 'error' : ''}`} role="status">{otpTimerText}</p>}
              <BusyButton className="primary" busy={busy === 'verify'} busyLabel="Verifying…" disabled={otp.length !== 6 || otpExpired} progress={busy === 'verify' ? 65 : undefined} onClick={verifyLoginOtp}>Verify &amp; login</BusyButton>
              <BusyButton className="ghost small" busy={busy === 'otp'} busyLabel="Resending…" progress={busy === 'otp' ? 55 : undefined} onClick={sendLoginOtp}>Resend OTP</BusyButton>
            </>
          )}
          <p className="hint">New here? <a href="#signup" onClick={(e) => { e.preventDefault(); switchMode('signup'); }}>Create an account</a></p>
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
              <input type="password" inputMode="numeric" maxLength={4} className="pin-input" value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="• • • •" autoComplete="new-password" />
            </div>
            <div>
              <label className="field-label"><LockIcon size={12} /> Confirm</label>
              <input type="password" inputMode="numeric" maxLength={4} className="pin-input" value={pin2} onChange={(e) => { setPin2(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="• • • •" autoComplete="new-password" />
            </div>
          </div>
          <BusyButton busy={busy === 'otp'} busyLabel="Sending OTP…" progress={busy === 'otp' ? 55 : undefined} onClick={sendSignupOtp}>Send OTP to mail</BusyButton>
          {otpSent && (
            <>
              <label className="field-label">Email verification OTP</label>
              <input inputMode="numeric" maxLength={6} className="pin-input otp-input" value={otp} onChange={(e) => { setOtp(e.target.value.replace(/\D/g, '')); setError(''); }} placeholder="6-digit OTP" autoComplete="one-time-code" />
              {otpTimerText && <p className={`hint ${otpExpired ? 'error' : ''}`} role="status">{otpTimerText}</p>}
              <BusyButton className="primary" busy={busy === 'signup'} busyLabel="Creating account…" disabled={otp.length !== 6 || otpExpired} progress={busy === 'signup' ? 70 : undefined} onClick={signup}>Sign up</BusyButton>
              <BusyButton className="ghost small" busy={busy === 'otp'} busyLabel="Resending…" progress={busy === 'otp' ? 55 : undefined} onClick={sendSignupOtp}>Resend OTP</BusyButton>
            </>
          )}
          <p className="hint">Already registered? <a href="#login" onClick={(e) => { e.preventDefault(); switchMode('login'); }}>Login</a></p>
        </>
      )}

      {error && <p className="hint error" role="alert">{error}</p>}
      {busy && <div className="auth-progress"><i /></div>}
      {mode === 'signup' && intent !== 'passenger' && <p className="hint"><CheckIcon size={12} /> After signup, submit your vehicle, licence and ID on this page for admin approval{intent === 'both' ? ' — you can still book rides as a passenger meanwhile' : ''}.</p>}
    </div>
  );
}
