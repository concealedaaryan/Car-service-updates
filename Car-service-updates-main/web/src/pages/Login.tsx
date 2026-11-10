import { useState, type FormEvent } from 'react';
import { ArrowRight } from '../components/icons';
import { Alert, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { pressFeedback, successFeedback, warningFeedback } from '../lib/haptics';

/**
 * The lock screen. One phone sits on the studio counter, so signing in is the
 * studio's own version of a standard sign-in: the username decides whose
 * account it is, the password decides what opens. The server holds both —
 * nothing about who works here is visible until the sign-in matches.
 */
export default function Login() {
  const { signIn } = useAuth();
  const [handle, setHandle] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const identifier = handle.trim();
  const allDigits = /^\d+$/;

  const refuse = (message: string, tone: 'error' | 'warning' = 'error') => {
    warningFeedback();
    setLocked(tone === 'warning');
    setError(message);
    setShake(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    if (!identifier || (allDigits.test(identifier) && identifier.replace(/\D/g, '').length < 10)) {
      return refuse('Type the username (or 10-digit phone number) this account signs in with.');
    }
    if (pin.length < 4) {
      return refuse('The password is 4 to 12 digits — the one the owner gave you.');
    }

    setBusy(true);
    setError(null);
    try {
      // Digits mean a phone sign-in; anything else is a username.
      await signIn(allDigits.test(identifier) ? identifier.replace(/\D/g, '').slice(-10) : identifier, pin);
      successFeedback();
    } catch (err) {
      // A wrong password is cleared so the next try starts from the digits; the
      // username stays, because that part was almost certainly right.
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
            Use the username the studio gave you. The password decides what opens — the floor screens, or everything.
          </p>

          <form className="mt-6" onSubmit={submit} noValidate>
            <div
              className={`panel ${shake ? 'animate-shake' : ''}`}
              onAnimationEnd={() => setShake(false)}
            >
              <div className="space-y-4 p-4">
                <Field label="Username" htmlFor="signin-username">
                  <div className="relative">
                    <input
                      id="signin-username"
                      className="input font-mono text-[16px] tracking-[0.02em]"
                      inputMode="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="crest@photo"
                      value={handle}
                      onChange={(event) => setHandle(event.target.value.slice(0, 40))}
                      disabled={busy}
                    />
                  </div>
                </Field>

                <Field label="Password" htmlFor="signin-pin">
                  <div className="relative">
                    <input
                      id="signin-pin"
                      className="input pr-20 font-mono text-[16px] tracking-[0.2em]"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="current-password"
                      maxLength={12}
                      placeholder="••••"
                      value={pin}
                      onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))}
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
            Forgotten your password? The owner sets a new one in Settings → Team.
          </p>
        </div>
      </main>

      <footer className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center font-mono text-[11px] tracking-[0.04em] text-[#4a5468]">
        One phone on the counter · signs out when the shift ends
      </footer>
    </div>
  );
}
