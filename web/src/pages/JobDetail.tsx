import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Car, ChevronLeft, MessageCircle, Pencil, Plus, RefreshCw, Trash2, TriangleAlert } from '../components/icons';
import CustomerSheet from '../components/CustomerSheet';
import WhatsappBubble from '../components/WhatsappBubble';
import { MessageStateChip } from '../components/JobCard';
import { Alert, Button, Reveal, Row, Section, SkeletonSection, ZoneHead } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { api, mediaUrl } from '../lib/api';
import { carPlate, formatDateTime, prettyPhone } from '../lib/format';
import type { CountsSheet, Customer, Job, Message, Service } from '../lib/types';

/** YYYY-MM on the studio clock — the month the counters read. */
function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export default function JobDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [job, setJob] = useState<Job | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addPlateOpen, setAddPlateOpen] = useState(false);

  // The car's own month counters, and the sibling cars sharing its flat.
  const [month] = useState(() => currentMonth());
  const [sheet, setSheet] = useState<CountsSheet | null>(null);
  const [siblings, setSiblings] = useState<Customer[]>([]);
  const [sibCounts, setSibCounts] = useState<Record<number, Record<string, number>>>({});
  const [countsLoading, setCountsLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.job(Number(id));
      setJob(result.job);
      setCustomer(result.customer);
      setService(result.service);
      setMessages(result.messages);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load this job', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Flat first, car under it: once the customer is known, pull this car's
  // month counters and every sibling car parked in the same flat, each with
  // its own counters. Counts never block the page — a failure hides the zone.
  const loadSiblings = useCallback(
    async (bayValue: string, excludeId: number, signal: { cancelled: boolean }) => {
      try {
        if (!bayValue) {
          if (!signal.cancelled) setSiblings([]);
          return;
        }
        const found = await api.customersByBay(bayValue);
        const others = found.customers.filter((c) => c.id !== excludeId);
        if (!signal.cancelled) setSiblings(others);
        const entries = await Promise.all(
          others.map(async (sib) => {
            try {
              const s = await api.counts(sib.id, month);
              return [sib.id, s.totals] as const;
            } catch {
              return null;
            }
          }),
        );
        if (signal.cancelled) return;
        const map: Record<number, Record<string, number>> = {};
        for (const entry of entries) {
          if (entry) map[entry[0]] = entry[1];
        }
        setSibCounts(map);
      } catch {
        if (!signal.cancelled) setSiblings([]);
      } finally {
        if (!signal.cancelled) setCountsLoading(false);
      }
    },
    [month],
  );

  useEffect(() => {
    if (!customer || customer.id <= 0) {
      setSheet(null);
      setSiblings([]);
      setSibCounts({});
      return;
    }
    const signal = { cancelled: false };
    setCountsLoading(true);
    const customerId = customer.id;
    const bay = customer.bay?.trim() ?? '';
    api
      .counts(customerId, month)
      .then((found) => {
        if (!signal.cancelled) setSheet(found);
      })
      .catch(() => {
        if (!signal.cancelled) setSheet(null);
      });
    void loadSiblings(bay, customerId, signal);
    return () => {
      signal.cancelled = true;
    };
  }, [customer?.id, customer?.bay, month, loadSiblings]);

  const latest = messages.find((message) => message.direction === 'out') ?? null;
  const failed = latest?.state === 'failed';

  const retry = async () => {
    if (!latest) return;
    setRetrying(true);
    try {
      const result = await api.retryMessage(latest.id);
      toast(result.ok ? 'Message sent.' : `Still not sent: ${result.error}`, result.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not retry', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const remove = async () => {
    if (!job) return;
    if (!window.confirm(`Delete the job for ${carPlate(job.carNumber)}? The photo and message history go with it.`)) {
      return;
    }
    setDeleting(true);
    try {
      await api.deleteJob(job.id);
      toast('Job deleted.', 'success');
      navigate('/jobs');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete', 'error');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="stack">
        <div className="skeleton h-44 w-full rounded-[2rem]" />
        <div className="space-y-3 px-1">
          <span className="skeleton block h-5 w-32 rounded-full" />
          <span className="skeleton block h-8 w-52" />
          <span className="skeleton block h-4 w-36" />
        </div>
        <SkeletonSection title="Job details" rows={4} withThumb={false} hue="blue" />
      </div>
    );
  }

  if (!job || !customer) {
    return <Alert tone="error" title="Job not found">It may have been deleted.</Alert>;
  }

  const flat = customer.bay?.trim() || '';
  const totals = sheet?.totals ?? { waterless: 0, foam: 0, interior: 0 };
  const flatTotal = totals.waterless + totals.foam + totals.interior;

  return (
    <div className="stack">
      <div className="flex items-center justify-between">
        <Link to="/jobs" className="btn btn-secondary btn-sm">
          <ChevronLeft size={16} /> Jobs
        </Link>
        <MessageStateChip state={job.messageState} />
      </div>

      {/* the flat first — it is the primary key of this page */}
      <Reveal>
        <section className="zone" data-hue="blue">
          <div className="zone-head">
            <div className="flex min-w-0 items-center gap-2">
              <span className="zone-swatch" aria-hidden />
              <span className="zone-index" aria-hidden />
              <h2 className="zone-title truncate">Flat {flat || '—'}</h2>
            </div>
            <span className="zone-meta">{formatDateTime(job.createdAt)}</span>
          </div>

          <div className="panel px-4 py-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="eyebrow" data-hue="blue">
                  Flat number
                </p>
                <h1 className="mt-1 font-mono text-[28px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#0b1220]">
                  {flat || 'No flat yet'}
                </h1>
              </div>
              {flat ? (
                <button type="button" onClick={() => setAddOpen(true)} className="btn btn-hue btn-sm shrink-0">
                  <Plus size={14} /> Add car
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-[13px] text-[#4a5468]">
              {siblings.length + 1} car{siblings.length === 0 ? '' : 's'} on file
              {customer.name ? ` · ${customer.name}` : ''}
            </p>
          </div>
        </section>
      </Reveal>

      {/* the car under it — plate, model, photo, message, edit */}
      <Reveal delay={60}>
        <section className="zone" data-hue="teal">
          <div className="zone-head">
            <div className="flex min-w-0 items-center gap-2">
              <span className="zone-swatch" aria-hidden />
              <span className="zone-index" aria-hidden />
              <h2 className="zone-title truncate">{carPlate(job.carNumber)}</h2>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => setSheetOpen(true)} className="btn btn-hue btn-sm">
                <Pencil size={14} /> Edit car
              </button>
              {flat ? (
                <button
                  type="button"
                  onClick={() => setAddPlateOpen(true)}
                  className="btn btn-secondary btn-sm"
                  data-testid="add-car-number-plate"
                >
                  <Plus size={14} /> Add car number plate
                </button>
              ) : null}
            </div>
          </div>

          <div className="panel hairline">
            {job.photoPath ? (
              <img
                src={mediaUrl(job.photoPath)}
                alt={`${carPlate(job.carNumber)} after service`}
                className="max-h-96 w-full object-cover"
              />
            ) : (
              <div className="grid h-32 place-items-center text-[13px] text-[#4a5468]">No photo for this job</div>
            )}

            <div className="px-4 py-4">
              <h3 className="font-mono text-[22px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#0b1220]">
                {carPlate(job.carNumber)}
              </h3>
              <p className="mt-0.5 text-[13px] font-semibold text-[#4a5468]">
                {customer.carModel || 'Model not added yet'}
                {' · '}
                {service?.name ?? job.serviceName}
              </p>
              {job.worker ? (
                <p className="mt-0.5 text-[12px] text-[#4a5468]">Done by {job.worker}</p>
              ) : null}

              {latest ? (
                <div className="mt-3.5">
                  <p className="eyebrow" data-hue="teal">
                    Message to the customer
                  </p>
                  <div className="mt-2">
                    <WhatsappBubble body={latest.body} time={latest.createdAt} state={latest.state} />
                  </div>
                  {messages.length > 1 ? (
                    <p className="mt-2 text-[11px] text-[#4a5468]">
                      {messages.length} message records on this job — open Messages for the full trail.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </Reveal>

      {failed && latest ? (
        <Alert
          tone="error"
          icon={<TriangleAlert size={20} />}
          title="The customer never got this message"
          action={
            <Button size="sm" variant="secondary" onClick={retry} loading={retrying}>
              <RefreshCw size={15} /> Send again
            </Button>
          }
        >
          {latest.error ?? 'The WhatsApp API rejected this message.'}
        </Alert>
      ) : null}

      {latest ? null : (
        <Alert tone="warning" title="No message on this job">
          No WhatsApp message was sent for this car.
        </Alert>
      )}

      {/* this car's counters for the month — waterless, foam, interior */}
      <Reveal delay={80}>
        <section className="zone" data-hue="emerald">
          <ZoneHead title={`Washed in ${monthLabel(month)}`} meta="per car number" />
          <div className="panel px-4 py-3.5">
            {countsLoading && !sheet ? (
              <p className="text-[13px] text-[#4a5468]">Loading this car's counts…</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'waterless', label: 'Waterless' },
                      { key: 'foam', label: 'Foam wash' },
                      { key: 'interior', label: 'Interior' },
                    ] as const
                  ).map((tile) => (
                    <div
                      key={tile.key}
                      className="rounded-[1rem] bg-[rgba(11,18,32,0.04)] px-3 py-2.5 text-center"
                      data-testid={`counts-tile-${tile.key}`}
                    >
                      <p className="font-mono text-[22px] font-extrabold leading-none text-[#0b1220]">
                        {totals[tile.key] ?? 0}
                      </p>
                      <p className="mt-1 text-[11px] font-bold text-[#4a5468]">{tile.label}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[12px] font-semibold text-[#4a5468]">
                  {flatTotal} wash{flatTotal === 1 ? '' : 'es'} for this car in {monthLabel(month)}
                </p>
              </>
            )}
          </div>
        </section>
      </Reveal>

      {/* the flat's other cars — each with its own counters */}
      {flat ? (
        <Reveal delay={90}>
          <Section
            title={`Other cars in Flat ${flat}`}
            hue="blue"
            aside={<span className="chip">{siblings.length}</span>}
          >
            {siblings.length === 0 ? (
              <p className="px-4 py-3.5 text-[13px] text-[#4a5468]">
                {countsLoading ? 'Loading the flat…' : 'Only this car is on file in this flat.'}
              </p>
            ) : (
              siblings.map((sib) => {
                const sibTotals = sibCounts[sib.id];
                return (
                  <div key={sib.id} className="flex items-center gap-3 px-4 py-3.5">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[1.1rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                      <Car size={19} strokeWidth={1.8} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[15px] font-extrabold tracking-wide text-[#0b1220]">
                        {carPlate(sib.carNumber || '—')}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-[#4a5468]">
                        {sib.carModel || 'Model not added yet'}
                      </p>
                      <p className="mt-1 font-mono text-[11px] font-bold text-[#4a5468]">
                        {sibTotals
                          ? `W ${sibTotals.waterless ?? 0} · F ${sibTotals.foam ?? 0} · I ${sibTotals.interior ?? 0}`
                          : 'counts…'}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </Section>
        </Reveal>
      ) : null}

      <Reveal delay={100}>
        <Section title="Job details" hue="blue">
          <Row label="Customer" value={customer.name ?? 'Not named'} />
          <Row
            label="Phone"
            value={
              customer.phone ? (
                <span className="flex items-center justify-end gap-3">
                  <a href={`tel:${customer.phone}`} className="font-semibold text-[#0b1220]">
                    {prettyPhone(customer.phone)}
                  </a>
                  <a
                    href={`https://wa.me/${customer.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="chip chip-solid hit"
                    data-hue="teal"
                  >
                    <MessageCircle size={12} strokeWidth={2.4} /> Chat
                  </a>
                </span>
              ) : '—'
            }
          />
          <Row label="Parking flat" value={customer.bay ?? '—'} />
          <Row label="Car model" value={customer.carModel ?? '—'} />
          <Row label="Service" value={service?.name ?? job.serviceName} />
          {job.worker ? <Row label="Done by" value={job.worker} /> : null}
        </Section>
      </Reveal>

      <CustomerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        customer={customer}
        onSaved={(saved) => {
          setCustomer(saved);
          setSheetOpen(false);
        }}
      />

      {/* A new car for this same flat — the job stays on its own car. */}
      <CustomerSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        presetBay={flat || null}
        onSaved={() => {
          setAddOpen(false);
          if (customer.id > 0 && flat) {
            setCountsLoading(true);
            void loadSiblings(flat, customer.id, { cancelled: false });
          }
        }}
      />

      {/* Another number plate in the same flat — the phone comes with it. */}
      <CustomerSheet
        open={addPlateOpen}
        onClose={() => setAddPlateOpen(false)}
        presetBay={flat || null}
        presetPhone={customer.phone || null}
        onSaved={() => {
          setAddPlateOpen(false);
          if (customer.id > 0 && flat) {
            setCountsLoading(true);
            void loadSiblings(flat, customer.id, { cancelled: false });
          }
        }}
      />

      <Button variant="secondary" size="md" className="w-full text-[#be123c]" onClick={remove} loading={deleting}>
        <Trash2 size={16} strokeWidth={2} /> Delete this job
      </Button>
    </div>
  );
}
