import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import NumberFlow from '@number-flow/react';
import { ArrowRight, ArrowUpRight, BellRing, Camera, CloudOff, ExternalLink, Send, Trash2 } from '../components/icons';
import JobCard from '../components/JobCard';
import { Alert, Button, EmptyState, Reveal, Section, SkeletonSection, StatTile, ZoneHead } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, mediaUrl } from '../lib/api';
import { compressScreenshot } from '../lib/photo';
import { successFeedback } from '../lib/haptics';
import { flushPendingJobs, pendingJobs, type QueuedJob } from '../lib/queue';
import type { Job, SheetRow, Stats } from '../lib/types';

const SHEETS: { type: string; label: string; hue: string }[] = [
  { type: 'waterless', label: 'Waterless', hue: 'blue' },
  { type: 'interior', label: 'Interior', hue: 'amber' },
  { type: 'foam', label: 'Foam', hue: 'teal' },
];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

export default function Home() {
  const { whatsapp } = useApp();
  const { user } = useAuth();
  const { toast } = useToast();
  const isOwner = user?.role === 'admin';
  const [stats, setStats] = useState<Stats | null>(null);
  const [recent, setRecent] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<QueuedJob[]>(() => pendingJobs());
  const [flushing, setFlushing] = useState(false);
  const [sheets, setSheets] = useState<SheetRow[]>([]);
  const [uploadType, setUploadType] = useState<string | null>(null);
  const [history, setHistory] = useState<SheetRow[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [downloadingBook, setDownloadingBook] = useState(false);
  const sheetFileRef = useRef<HTMLInputElement>(null);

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

  const loadSheets = useCallback(async () => {
    try {
      setSheets((await api.sheets()).sheets);
      setHistory((await api.sheetsHistory({ limit: 30 })).sheets);
    } catch {
      setSheets([]);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadSheets();
    const onPending = () => setQueue(pendingJobs());
    window.addEventListener('dsu:pending', onPending);
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      window.removeEventListener('dsu:pending', onPending);
      window.clearInterval(timer);
    };
  }, [load, loadSheets]);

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

  const onPickSheet = async (file: File | null) => {
    const type = uploadType;
    setUploadType(null);
    if (!file || !type) return;
    try {
      const image = await compressScreenshot(file);
      await api.uploadSheet(type, image);
      toast('List uploaded — the floor sees it next time they open the app.', 'success');
      successFeedback();
      void loadSheets();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not upload that screenshot', 'error');
    } finally {
      if (sheetFileRef.current) sheetFileRef.current.value = '';
    }
  };

  const removeSheet = async (id: number) => {
    try {
      await api.deleteSheet(id);
      toast('Removed from the history.', 'info');
      void loadSheets();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove', 'error');
    }
  };

  const bookMonth = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const downloadBook = async () => {
    setDownloadingBook(true);
    try {
      const month = new Date().toISOString().slice(0, 7);
      const blob = await api.download(`/api/export/ledger.xlsx?month=${month}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Studio book (${monthLabel(month)}).xlsx`;
      link.click();
      URL.revokeObjectURL(url);
      toast('The studio book is downloading.', 'success');
      successFeedback();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not download the book', 'error');
    } finally {
      setDownloadingBook(false);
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
                  <span>Flat &amp; car</span>
                  <ArrowRight size={12} className="shrink-0 opacity-70" />
                  <span>service</span>
                  <ArrowRight size={12} className="shrink-0 opacity-70" />
                  <span>photo</span>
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

      {/* the owner's daily lists: upload a screenshot per kind of service */}
      {isOwner ? (
        <Reveal delay={130}>
          <section className="zone" data-hue="blue">
            <ZoneHead title="Studio lists" meta="what the floor reads each morning" />
            <input
              ref={sheetFileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => void onPickSheet(event.target.files?.[0] ?? null)}
            />
            <div className="grid grid-cols-3 gap-2">
              {SHEETS.map((sheet) => {
                const latest = sheets.find((row) => row.serviceType === sheet.type);
                return (
                  <div key={sheet.type} className="panel overflow-hidden">
                    {latest ? (
                      <a href={mediaUrl(latest.path)} target="_blank" rel="noreferrer">
                        <img
                          src={mediaUrl(latest.path)}
                          alt={`${sheet.label} list`}
                          className="h-28 w-full object-cover object-top"
                          loading="lazy"
                        />
                      </a>
                    ) : (
                      <div className="grid h-28 w-full place-items-center bg-[var(--hue-tint)] text-[var(--hue)]">
                        <Camera size={22} />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-1 px-1.5 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setUploadType(sheet.type);
                          sheetFileRef.current?.click();
                        }}
                        className="truncate text-[11px] font-bold text-[#0b1220] hover:underline"
                        data-testid={`upload-sheet-${sheet.type}`}
                      >
                        {sheet.label} +
                      </button>
                      {latest ? (
                        <button
                          type="button"
                          aria-label={`Open the latest ${sheet.label} list`}
                          onClick={() => {
                            setHistoryOpen(true);
                          }}
                          className="shrink-0 text-[var(--hue)]"
                        >
                          <ExternalLink size={13} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="px-1 pt-2 text-[11px] leading-relaxed text-[#4a5468]">
              New ones replace the old on the worker screens; every upload keeps its date in the history.
            </p>
          </section>
        </Reveal>
      ) : null}

      {isOwner && sheets.length > 0 ? (
        <Reveal delay={140}>
          {historyOpen ? (
            <Section
              title="Recently uploaded lists"
              hue="blue"
              aside={
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="zone-meta font-semibold underline"
                >
                  Hide
                </button>
              }
            >
              {history.map((sheet) => (
                <a
                  key={sheet.id}
                  href={mediaUrl(sheet.path)}
                  target="_blank"
                  rel="noreferrer"
                  className="panel hairline group row flex items-center gap-3 px-4 py-2.5"
                >
                  <img
                    src={mediaUrl(sheet.path)}
                    alt=""
                    className="h-9 w-14 shrink-0 rounded-[0.55rem] object-cover object-top"
                    loading="lazy"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold text-[#0b1220]">
                      {SHEETS.find((s) => s.type === sheet.serviceType)?.label ?? sheet.serviceType} list
                    </span>
                    <span className="block text-[11px] text-[#4a5468]">
                      {new Date(sheet.createdAt.replace(' ', 'T')).toLocaleString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {sheet.uploadedBy ? ` · by ${sheet.uploadedBy}` : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label="Delete this upload"
                    onClick={(event) => {
                      event.preventDefault();
                      void removeSheet(sheet.id);
                    }}
                    className="shrink-0 p-1.5 text-[#4a5468] hover:text-[var(--hue)]"
                  >
                    <Trash2 size={15} />
                  </button>
                </a>
              ))}
            </Section>
          ) : null}
        </Reveal>
      ) : null}

      {/* the month's print, styled and filled like the studio's green book */}
      {isOwner ? (
        <Reveal delay={150}>
          <section className="zone" data-hue="amber">
            <ZoneHead title="The book" meta={bookMonth} />
            <div className="panel px-4 py-4">
              <p className="text-[13px] leading-relaxed text-[#4a5468]">
                The whole month printed like the green studio book — client tiles, split registration numbers,
                day marks — filled straight from the database, so nobody writes it by hand again.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button
                  data-testid="download-book"
                  onClick={() => void downloadBook()}
                  loading={downloadingBook}
                >
                  Download the book (Excel)
                </Button>
                <Link to="/counts" className="text-[13px] font-bold text-[#0b1220] hover:underline">
                  Open the counts ledger
                </Link>
              </div>
            </div>
          </section>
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
