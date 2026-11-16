import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChartBar, ClipboardList, Home, LogOut, MessageCircle, PlusCircle, Settings } from './icons';
import { CTA, Sheet } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { initials, roleLabel } from '../lib/format';
import { pendingJobs, flushPendingJobs } from '../lib/queue';
import { pressFeedback } from '../lib/haptics';

const TABS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/jobs', label: 'Jobs', icon: ClipboardList, end: false },
  { to: '/new', label: 'New', icon: PlusCircle, end: false },
  { to: '/counts', label: 'Counts', icon: ChartBar, end: false },
  { to: '/messages', label: 'Messages', icon: MessageCircle, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
];

export default function Layout() {
  const { studioName, whatsapp } = useApp();
  const { user, signOut } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [accountOpen, setAccountOpen] = useState(false);

  const isWorker = user?.role === 'worker';

  // Push anything the workers queued while offline, whenever the app opens or
  // a pending job exists and the connection returns.
  useEffect(() => {
    const run = async () => {
      if (pendingJobs().length === 0) return;
      const result = await flushPendingJobs((entry) => {
        if (entry.ok) {
          toast(`Queued update for ${entry.job.customerLabel} sent.`, 'success');
        } else {
          toast(`Could not send the queued update for ${entry.job.customerLabel}: ${entry.error}`, 'error');
        }
      });
      if (result.sent > 0) navigate(isWorker ? '/' : '/jobs');
    };

    void run();
    const onOnline = () => void run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isWorker, navigate, toast]);

  const mode = whatsapp?.mode ?? 'simulator';

  return (
    <div className="min-h-[100dvh]">
      {/* The chrome floats: a glass island detached from the top edge. */}
      <header className="sticky top-0 z-40 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-full bg-gradient-to-b from-[#edf0f5] via-[#edf0f5]/80 to-transparent" />
        <div className="relative mx-auto w-full max-w-lg px-4 pb-1">
          <div className="glass flex items-center justify-between gap-2 rounded-full p-1.5 pl-2 shadow-[0_1px_2px_rgba(11,18,32,0.05),0_22px_44px_-26px_rgba(11,18,32,0.4)] ring-1 ring-[rgba(11,18,32,0.06)]">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/favicon.svg"
                alt=""
                className="h-8 w-8 shrink-0 rounded-[0.7rem] ring-1 ring-[rgba(11,18,32,0.06)]"
              />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[14px] font-extrabold tracking-[-0.01em] text-[#0b1220]">{studioName}</p>
                <p className="truncate font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[#4a5468]">
                  {isWorker ? user?.name : 'Service updates'}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {isWorker ? null : (
                <NavLink
                  to="/settings"
                  className="chip"
                  data-hue={mode === 'live' ? 'emerald' : 'amber'}
                  title={mode === 'live' ? 'Sending real WhatsApp messages' : 'Simulator — nothing is sent yet'}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--hue)]" />
                  {mode === 'live' ? 'Live' : 'Simulator'}
                </NavLink>
              )}
              {/* The floor gets one extra screen: the package count sheet. */}
              {isWorker ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      pressFeedback();
                      // Back to the landing screen — and if a half-started
                      // update is sitting there, clear it on arrival.
                      navigate('/');
                      window.dispatchEvent(new Event('dsu:home'));
                    }}
                    className="chip"
                    data-hue="blue"
                    data-testid="worker-home-link"
                  >
                    <Home size={13} />
                    Home
                  </button>
                  <NavLink
                    to="/counts"
                    className={({ isActive }) =>
                      `chip${isActive ? ' bg-[var(--hue-tint)] text-[var(--hue)] font-bold' : ''}`
                    }
                    data-hue="teal"
                    data-testid="worker-counts-link"
                  >
                    <ChartBar size={13} />
                    Counts
                  </NavLink>
                  <NavLink
                    to="/messages"
                    className={({ isActive }) =>
                      `chip${isActive ? ' bg-[var(--hue-tint)] text-[var(--hue)] font-bold' : ''}`
                    }
                    data-hue="blue"
                    data-testid="worker-messages-link"
                  >
                    <MessageCircle size={13} />
                    Messages
                  </NavLink>
                </>
              ) : null}
              <button
                type="button"
                onClick={() => setAccountOpen(true)}
                aria-label={`Account — ${user?.name ?? ''}`}
                className="hit grid h-9 w-9 place-items-center rounded-full bg-[#0b1220] text-[11px] font-bold tracking-wide text-white shadow-[0_10px_22px_-12px_rgba(11,18,32,0.8)] transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-90"
                data-testid="account-button"
              >
                {initials(user?.name ?? '')}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-lg px-4 pt-3 ${
          isWorker ? 'pb-[max(2rem,env(safe-area-inset-bottom))]' : 'pb-36'
        }`}
      >
        <div key={location.pathname} className="animate-page-in">
          <Outlet />
        </div>
      </main>

      {isWorker ? null : (
        <nav className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(env(safe-area-inset-bottom)+0.6rem)]">
          <div className="glass mx-auto flex w-full max-w-md items-center justify-between gap-1 rounded-full p-1.5 shadow-[0_1px_2px_rgba(11,18,32,0.05),0_26px_50px_-28px_rgba(11,18,32,0.5)] ring-1 ring-[rgba(11,18,32,0.06)]">
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                onClick={pressFeedback}
                className={({ isActive }) =>
                  `flex flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-bold transition duration-300 [transition-timing-function:var(--ease-spring)] ${
                    isActive
                      ? 'bg-[#0b1220] text-white shadow-[0_12px_24px_-14px_rgba(11,18,32,0.9)]'
                      : 'text-[#4a5468]'
                  }`
                }
              >
                <span className="grid h-7 w-9 place-items-center">
                  <tab.icon size={18} />
                </span>
                {tab.label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}

      <Sheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Signed in"
        footer={
          <CTA
            tone="dark"
            label="Sign out"
            island={<LogOut size={18} />}
            onClick={() => void signOut()}
            data-testid="sign-out"
          />
        }
      >
        <div className="flex items-center gap-3.5">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#0b1220] text-[15px] font-bold text-white">
            {initials(user?.name ?? '')}
          </span>
          <div className="leading-tight">
            <p className="text-[16px] font-bold tracking-[-0.01em] text-[#0b1220]">{user?.name}</p>
            <p className="font-mono text-[12px] font-medium text-[#4a5468]">{user ? roleLabel(user.role) : ''}</p>
          </div>
        </div>
        <p className="mt-4 text-[13px] leading-relaxed text-[#4a5468]">
          {isWorker
            ? 'Sign out at the end of your shift so the next person signs in with their own PIN.'
            : 'This phone stays signed in between visits. Sign out if someone else takes it over.'}
        </p>
      </Sheet>
    </div>
  );
}
