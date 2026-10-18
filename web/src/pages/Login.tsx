import { useState, type FormEvent } from 'react';
import { ArrowRight } from '../components/icons';
import { Alert, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { pressFeedback, successFeedback, warningFeedback } from '../lib/haptics';

/**
 * The lock screen. One phone sits on the studio counter, so signing in is the
 * studio's own version of a standard sign-in: the number decides whose account
 * it is, the PIN decides what opens. The server holds both — nothing about who
 * works here is visible until the number and PIN match.
 */
export default function Login() {
  const { signIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const digits = phone.replace(/\D/g, '').slice(-10);

  const refuse = (message: string, tone: 'error' | 'warning' = 'error') => {
    warningFeedback();
    setLocked(tone === 'warning');
    setError(message);
    setShake(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    if (digits.length < 10) {
      return refuse('Type the 10-digit phone number this account signs in with.');
    }
    if (pin.length < 4) {
      return refuse('The PIN is 4 to 8 digits — the number the owner gave you.');
    }

    setBusy(true);
    setError(null);
    try {
      await signIn(digits, pin);
      successFeedback();
    } catch (err) {
      // A wrong PIN is cleared so the next try starts from the digits; the
      // number stays, because that part was almost certainly right.
      setPin('');
      refuse(
        err instanceof Error ? err.message : 'Could not sign in. Try again.',
        err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className="glass mx-auto flex w-full max-w-md items-center gap-2.5 rounded-full p-1.5 pl-2 shadow-[0_1px_2px_rgba(11,18,32,0.05),0_22px_44px_-26px_rgba(11,18,32,0.4)] ring-1 ring-[rgba(11,18,32,0.06)]">
          <img
            src="/favicon.svg"
            alt=""
            className="h-8 w-8 rounded-[0.7rem] ring-1 ring-[rgba(11,18,32,0.06)]"
          />
          <div className="leading-tight">
            <p className="text-[14px] font-extrabold tracking-[-0.01em] text-[#0b1220]">Detailing Studio</p>
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[#4a5468]">
              Service updates
            </p>
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col justify-center px-5 py-8">
        <div className="mx-auto w-full max-w-md">
          <span className="eyebrow" data-hue="teal">
            Studio sign-in
          </span>
          <h1 className="mt-3 text-[34px] font-extrabold leading-[1.02] tracking-[-0.03em] text-[#0b1220]">
            Sign in
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-[#4a5468]">
            Use the phone number the studio has on file. The PIN decides what opens — the floor screens, or everything.
          </p>

          <form className="mt-6" onSubmit={submit} noValidate>
            <div
              className={`panel ${shake ? 'animate-shake' : ''}`}
              onAnimationEnd={() => setShake(false)}
            >
              <div className="space-y-4 p-4">
                <Field label="Phone number" htmlFor="signin-phone">
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-[14px] font-semibold text-[#4a5468]">
                      +91
                    </span>
                    <input
                      id="signin-phone"
                      className="input pl-14 font-mono text-[16px] tracking-[0.02em]"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="98765 10001"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value.replace(/[^\d\s+()-]/g, '').slice(0, 16))}
                      disabled={busy}
                    />
                  </div>
                </Field>

                <Field label="PIN" htmlFor="signin-pin">
                  <div className="relative">
                    <input
                      id="signin-pin"
                      className="input pr-20 font-mono text-[16px] tracking-[0.35em]"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="current-password"
                      maxLength={8}
                      placeholder="••••"
                      value={pin}
                      onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                      disabled={busy}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((value) => !value)}
                      aria-pressed={showPin}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a5468] transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.05)] hover:text-[#0b1220]"
                    >
                      {showPin ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </Field>
              </div>
            </div>

            {error ? (
              <div className="mt-4">
                <Alert tone={locked ? 'warning' : 'error'} title={error} />
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              onPointerDown={pressFeedback}
              className="cta mt-4 w-full justify-center bg-[#0b1220] text-white shadow-[0_18px_34px_-20px_rgba(11,18,32,0.85)] transition duration-300 [transition-timing-function:var(--ease-spring)] hover:bg-[#1b2437] active:scale-[0.98] disabled:bg-[rgba(11,18,32,0.55)]"
            >
              {busy ? 'Signing in…' : 'Sign in'}
              <ArrowRight size={17} strokeWidth={2.4} />
            </button>
          </form>

          <p className="mt-4 text-center text-[12px] leading-relaxed text-[#4a5468]">
            Forgotten your PIN? The owner sets a new one in Settings → Team.
          </p>
        </div>
      </main>

      <footer className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center font-mono text-[11px] tracking-[0.04em] text-[#4a5468]">
        One phone on the counter · signs out when the shift ends
      </footer>
    </div>
  );
}
