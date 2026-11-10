import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import NumberFlow from '@number-flow/react';
import { ArrowRight, ArrowUpRight, BellRing, CloudOff, Send } from '../components/icons';
import JobCard from '../components/JobCard';
import { Alert, Button, EmptyState, Reveal, Section, SkeletonSection, StatTile } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { flushPendingJobs, pendingJobs, type QueuedJob } from '../lib/queue';
import type { Job, Stats } from '../lib/types';

export default function Home() {
  const { whatsapp } = useApp();
  const { user } = useAuth();
  const { toast } = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [recent, setRecent] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<QueuedJob[]>(() => pendingJobs());
  const [flushing, setFlushing] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.stats();
      setStats(result.stats);
      setRecent(result.recentJobs);
    } catch {
      // the dashboard is best-effort — the rest of the app still works
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onPending = () => setQueue(pendingJobs());
    window.addEventListener('dsu:pending', onPending);
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      window.removeEventListener('dsu:pending', onPending);
      window.clearInterval(timer);
    };
  }, [load]);

  const sendQueued = async () => {
    setFlushing(true);
    const result = await flushPendingJobs((entry) => {
      if (entry.ok) toast(`Queued update for ${entry.job.customerLabel} sent.`, 'success');
      else toast(`Still could not send for ${entry.job.customerLabel}: ${entry.error}`, 'error');
    });
    setFlushing(false);
    if (result.sent > 0) {
      toast(`${result.sent} queued update${result.sent > 1 ? 's' : ''} sent.`, 'success');
      void load();
    }
  };

  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="stack">
      {/* opener */}
      <Reveal>
        <section className="pt-2">
          <span className="eyebrow mb-3" data-hue="teal">
            {today}
          </span>
          <h1 className="text-[34px] font-extrabold leading-[1.02] tracking-[-0.04em] text-[#0b1220]">
            {greeting}
            {user ? `, ${user.name}` : ''}.
          </h1>
        </section>
      </Reveal>

      {/* the day, and the one thing the studio does — the loudest object on the page */}
      <Reveal delay={70}>
        <section className="zone" data-hue="teal">
          <div className="zone-head">
            <div className="flex min-w-0 items-center gap-2">
              <span className="zone-swatch" aria-hidden />
              <span className="zone-index" aria-hidden />
              <h2 className="zone-title truncate">Today at the studio</h2>
            </div>
            {stats ? <span className="zone-meta">Live</span> : null}
          </div>

          <div className="panel px-4 py-5">
            <div className="flex items-end gap-3">
              <span className="text-[64px] font-extrabold leading-[0.8] tracking-[-0.05em] text-[#0b1220] tabular-nums">
                {loading && !stats ? (
                  <span className="skeleton block h-12 w-24 rounded-[0.9rem]" />
                ) : stats ? (
                  <NumberFlow value={stats.jobsToday} />
                ) : (
                  '—'
                )}
              </span>
              <span className="pb-1.5 text-[13px] font-semibold text-[#4a5468]">updates sent today</span>
            </div>

            {/* the day's state, in the deck's colours */}
            <div className="mt-4 flex flex-wrap gap-1.5">
              <span className="chip chip-solid" data-hue="teal">
                {stats ? stats.jobsToday : '—'} sent
              </span>
              <span className="chip chip-solid" data-hue="blue">
                {stats ? stats.customers : '—'} on the books
              </span>
              <span className="chip chip-solid" data-hue="amber">
                {stats ? stats.unsentJobs : '—'} waiting
              </span>
              <span className="chip chip-solid" data-hue="rose">
                {stats ? stats.failedMessages : '—'} not delivered
              </span>
            </div>

            <Link
              to="/new"
              data-testid="new-job-link"
              className="cta mt-5 bg-[#0b1220] text-white shadow-[0_16px_30px_-18px_rgba(11,18,32,0.75)]"
            >
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate">New service update</span>
                {/* The flow is drawn, not typed: three steps joined by real arrows. */}
                <span className="mt-0.5 flex items-center gap-1.5 text-[12px] font-semibold text-white/70">
                  <span>Photo</span>
                  <ArrowRight size={12} className="shrink-0 opacity-70" />
                  <span>service</span>
                  <ArrowRight size={12} className="shrink-0 opacity-70" />
                  <span>WhatsApp</span>
                </span>
              </span>
              <span className="cta-island bg-white text-[#0b1220]">
                <ArrowRight size={19} />
              </span>
            </Link>
          </div>
        </section>
      </Reveal>

      {queue.length > 0 ? (
        <Reveal delay={120}>
          <Alert
            tone="warning"
            icon={<CloudOff size={20} />}
            title={`${queue.length} update${queue.length > 1 ? 's' : ''} waiting on this phone`}
            action={
              <Button size="sm" variant="secondary" onClick={sendQueued} loading={flushing}>
                Send now
              </Button>
            }
          >
            Saved while there was no connection. They go out automatically once the phone is back online.
          </Alert>
        </Reveal>
      ) : null}

      {stats && stats.unsentJobs > 0 ? (
        <Reveal delay={140}>
          <Alert
            tone="error"
            icon={<BellRing size={20} />}
            title={`${stats.unsentJobs} job${stats.unsentJobs > 1 ? 's' : ''} without a WhatsApp message`}
            action={
              <Link to="/jobs?unsent=1">
                <Button size="sm" variant="secondary">
                  Review
                </Button>
              </Link>
            }
          >
            Open them and send again — the customers never got their update.
          </Alert>
        </Reveal>
      ) : null}

      {whatsapp && whatsapp.mode === 'simulator' ? (
        <Reveal delay={160}>
          <Alert tone="info" icon={<Send size={20} />} title="Simulator mode">
            Messages are recorded in this app but not sent to customers yet.{' '}
            <Link to="/settings" className="font-semibold underline">
              Connect WhatsApp
            </Link>{' '}
            when your number and template are approved.
          </Alert>
        </Reveal>
      ) : null}

      {/* two half tiles, each in its own hue: what is waiting, and what is in */}
      <Reveal delay={200}>
        <div className="grid grid-cols-2 gap-3">
          <StatTile
            hue="amber"
            title="Waiting on you"
            value={
              stats ? (
                stats.unsentJobs
              ) : (
                <span className="skeleton block h-8 w-10 rounded-[0.6rem]" />
              )
            }
            note="needs an update"
            to="/jobs?unsent=1"
          />
          <StatTile
            hue="blue"
            title="In the bay"
            value={
              stats ? (
                stats.customers
              ) : (
                <span className="skeleton block h-8 w-10 rounded-[0.6rem]" />
              )
            }
            note="cars on the books"
            to="/customers"
          />
        </div>
      </Reveal>

      <Reveal delay={240}>
        {loading && recent.length === 0 ? (
          <SkeletonSection title="Recent jobs" rows={3} hue="teal" meta="Loading" />
        ) : recent.length === 0 ? (
          <EmptyState
            title="No jobs yet"
            body="Finish your first car and the update you send will appear here."
          />
        ) : (
          <Section
            title="Recent jobs"
            hue="teal"
            aside={
              <Link to="/jobs" className="zone-meta inline-flex items-center gap-1 hover:underline">
                See all
                <ArrowUpRight size={12} />
              </Link>
            }
          >
            {recent.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </Section>
        )}
      </Reveal>
    </div>
  );
}
