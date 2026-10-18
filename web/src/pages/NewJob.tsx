import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Camera,
  Car,
  Check,
  CheckCircle2,
  CloudOff,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Send,
  TriangleAlert,
  ArrowRight,
} from '../components/icons';
import CustomerSheet from '../components/CustomerSheet';
import WhatsappBubble from '../components/WhatsappBubble';
import {
  Alert,
  Button,
  CTA,
  Field,
  PageHeader,
  Reveal,
  RowArrow,
  Section,
  Spinner,
  StatusChip,
  ZoneHead,
} from '../components/ui';
import { pressFeedback, successFeedback, warningFeedback } from '../lib/haptics';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api, type CreateJobPayload } from '../lib/api';
import { carPlate, initials, prettyPhone } from '../lib/format';
import { compressImage, dataUrlBytes, formatBytes } from '../lib/photo';
import { queueJob } from '../lib/queue';
import type { CreateJobResult, Customer } from '../lib/types';

const STEPS = ['Car', 'Photo', 'Service'];

/**
 * The worker flow: find the car → take the after-service photo → pick the
 * service → send. One step expands at a time; finished steps fold away to a
 * summary line, so the screen always shows the next thing to do.
 */
export default function NewJob() {
  const { activeServices, setServices, whatsapp } = useApp();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Floor staff live on this one screen; the owner drops in from the dashboard.
  const isWorker = user?.role === 'worker';

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [serviceId, setServiceId] = useState<number | ''>('');
  const [worker, setWorker] = useState(() => localStorage.getItem('dsu.worker') ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreateJobResult | null>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const workerNames = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('dsu.workers') ?? '[]') as string[];
    } catch {
      return [];
    }
  }, []);

  // Pick up service-list changes made in Settings.
  useEffect(() => {
    api
      .services()
      .then((result) => setServices(result.services))
      .catch(() => undefined);
  }, [setServices]);

  // Debounced customer search by name, car number, bay or phone.
  useEffect(() => {
    const term = query.trim();
    if (!term || customer) {
      setResults([]);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const found = await api.customers(term);
        setResults(found.customers);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, customer]);

  const onPickPhoto = async (file: File | undefined | null) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      setPhoto(await compressImage(file));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not read that photo', 'error');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = async () => {
    if (!customer || serviceId === '') return;
    setSubmitting(true);
    const serviceName = activeServices.find((service) => service.id === Number(serviceId))?.name ?? 'Service';
    const payload: CreateJobPayload = {
      customerId: customer.id,
      serviceId: Number(serviceId),
      worker: isWorker ? user?.name : worker.trim() || undefined,
      photo,
    };

    try {
      const response = await api.createJob(payload);
      setResult(response);
      const name = worker.trim();
      if (name) {
        const list = [name, ...workerNames.filter((w) => w !== name)].slice(0, 8);
        localStorage.setItem('dsu.workers', JSON.stringify(list));
        localStorage.setItem('dsu.worker', name);
      }
      toast(response.message ? 'Update sent to the customer.' : 'Job saved.', 'success');
      successFeedback();
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        queueJob({
          customerLabel: customer.name ?? carPlate(customer.carNumber),
          serviceName,
          payload,
        });
        setQueuedOffline(true);
        warningFeedback();
        toast('No connection — saved on this phone, it will send by itself.', 'info');
      } else {
        warningFeedback();
        toast(err instanceof Error ? err.message : 'Could not save this job', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setResult(null);
    setQueuedOffline(false);
    setCustomer(null);
    setPhoto(null);
    setServiceId('');
    setQuery('');
    setResults([]);
  };

  const retrySend = async () => {
    if (!result?.message) return;
    setRetrying(true);
    try {
      const response = await api.retryMessage(result.message.id);
      setResult({ ...result, message: response.message, warning: response.ok ? null : result.warning });
      toast(response.ok ? 'Message sent to the customer.' : `Still not sent: ${response.error}`, response.ok ? 'success' : 'error');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not retry', 'error');
    } finally {
      setRetrying(false);
    }
  };

  // ---------------------------------------------------------------- done views
  if (result) {
    const failed = result.message?.state === 'failed';
    const trouble = failed || result.warning;
    // The band carries the outcome: delivered is closed, a problem needs a person.
    const outcomeHue = failed ? 'rose' : trouble ? 'amber' : 'emerald';
    return (
      <div className="stack" data-testid="update-done">
        <Reveal>
          <section className="zone" data-hue={outcomeHue}>
            <div className="panel px-5 py-8 text-center">
              <div className="flex flex-col items-center gap-2.5">
                <span className="grid h-16 w-16 place-items-center rounded-[1.6rem] bg-[var(--hue)] text-white shadow-[0_20px_38px_-24px_rgba(11,18,32,0.7)]">
                  {trouble ? <TriangleAlert size={28} /> : <CheckCircle2 size={30} />}
                </span>
                <h1
                  className="mt-1.5 text-[27px] font-extrabold tracking-[-0.03em] text-[#0b1220]"
                  data-testid="done-title"
                >
                  {trouble ? 'Job saved' : 'Update sent'}
                </h1>
                <p className="font-mono text-[14px] font-semibold text-[#4a5468]">
                  {carPlate(result.customer.carNumber)} · {result.service.name}
                </p>
                {result.job.worker ? (
                  <p className="text-[12px] text-[#4a5468]">Completed by {result.job.worker}</p>
                ) : null}
              </div>
            </div>
          </section>
        </Reveal>

        {result.warning ? (
          <Alert tone="warning" icon={<TriangleAlert size={20} />} title="No message was sent">
            {result.warning}
          </Alert>
        ) : null}

        {failed && result.message ? (
          <Alert
            tone="error"
            icon={<TriangleAlert size={20} />}
            title="WhatsApp could not deliver this message"
            action={
              <Button size="sm" variant="secondary" onClick={retrySend} loading={retrying}>
                Try again
              </Button>
            }
          >
            {result.message.error ?? 'The WhatsApp API rejected the message.'}
          </Alert>
        ) : null}

        {result.message ? (
          <Section
            hue="teal"
            title={
              whatsapp?.mode === 'live' ? `Sent to ${prettyPhone(result.customer.phone)}` : 'What the customer receives'
            }
          >
            <div className="p-3">
              <WhatsappBubble body={result.message.body} time={result.message.createdAt} state={result.message.state} />
            </div>
          </Section>
        ) : null}

        <Reveal delay={80}>
          <div className={`grid gap-2.5 ${isWorker ? '' : 'grid-cols-2'}`}>
            <CTA
              tone="dark"
              label={isWorker ? 'Next car' : 'New job'}
              island={<Plus size={18} />}
              onClick={reset}
              data-testid="next-car"
            />
            {isWorker ? null : (
              <CTA
                tone="light"
                label="View jobs"
                island={<ArrowRight size={18} />}
                onClick={() => navigate('/jobs')}
              />
            )}
          </div>
        </Reveal>
      </div>
    );
  }

  if (queuedOffline && customer) {
    return (
      <div className="stack">
        <section className="zone" data-hue="amber">
          <div className="panel px-5 py-7 text-center">
            <div className="flex flex-col items-center gap-2">
              <span className="grid h-14 w-14 place-items-center rounded-[1.35rem] bg-[var(--hue)] text-white shadow-[0_18px_32px_-24px_rgba(11,18,32,0.7)]">
                <CloudOff size={26} strokeWidth={1.9} />
              </span>
              <h1 className="mt-1 text-[24px] font-extrabold tracking-[-0.02em] text-[#0b1220]">Saved on this phone</h1>
              <StatusChip state="queued" />
              <p className="max-w-xs text-[14px] text-[#4a5468]">
                There was no connection, so the update for{' '}
                <span className="font-mono font-semibold">{carPlate(customer.carNumber)}</span> is waiting on this
                phone. It will send by itself when the network is back.
              </p>
            </div>
          </div>
        </section>
        <div className={`grid gap-2.5 ${isWorker ? '' : 'grid-cols-2'}`}>
          <CTA
            tone="dark"
            label={isWorker ? 'Next car' : 'New job'}
            island={<Plus size={18} />}
            onClick={reset}
          />
          {isWorker ? null : (
            <CTA tone="light" label="Home" island={<ArrowRight size={18} />} onClick={() => navigate('/')} />
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- form view
  const canSubmit = Boolean(customer && photo && serviceId !== '');
  const stepIndex = !customer ? 0 : !photo ? 1 : 2;

  const submitBlock = (
    <div className="space-y-2.5">
      <CTA
        tone="dark"
        label={isWorker ? 'Mark complete & send' : 'Send update to customer'}
        hint={whatsapp?.mode === 'simulator' ? 'Recorded in the simulator' : 'Goes out on WhatsApp now'}
        island={<Send size={18} />}
        onClick={submit}
        loading={submitting}
        disabled={!canSubmit}
        data-testid="submit-update"
      />
      <p className="px-2 text-center text-[11px] leading-relaxed text-[#4a5468]">
        {whatsapp?.mode === 'simulator'
          ? 'Simulator mode — the message is recorded in this app, nothing reaches the customer yet.'
          : 'The customer gets a WhatsApp message with their car number, bay and this service.'}
      </p>
    </div>
  );

  return (
    <div className="stack">
      {/* opener + progress rail */}
      <div>
        <PageHeader eyebrow={isWorker ? 'Floor' : 'Owner'} title={isWorker ? 'Complete a service' : 'New service update'} />
        <div className="zone mt-4" data-hue="teal">
          <div className="panel px-3.5 py-3">
            <div className="flex items-center gap-2">
              {STEPS.map((label, index) => (
                <div key={label} className="flex-1">
                  <div
                    className={`h-[3px] rounded-full transition-colors duration-300 [transition-timing-function:var(--ease-out)] ${
                      index <= stepIndex ? 'bg-[var(--hue)]' : 'bg-[rgba(11,18,32,0.12)]'
                    }`}
                  />
                  <p
                    aria-current={index === stepIndex ? 'step' : undefined}
                    className={`mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em] ${
                      index === stepIndex ? 'text-[#0b1220]' : index < stepIndex ? 'text-[var(--hue)]' : 'text-[#4a5468]'
                    }`}
                  >
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 1 — the car */}
      <section className="zone" data-hue="blue">
        <ZoneHead title="Which car?" />

        {customer ? (
          <div className="panel" data-testid="selected-customer">
            <div className="flex items-center gap-3 p-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[1rem] bg-[var(--hue)] text-white shadow-[0_14px_26px_-20px_rgba(11,18,32,0.8)]">
                <Car size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[16px] font-extrabold tracking-[0.02em] text-[#0b1220]">
                  {carPlate(customer.carNumber)}
                </p>
                <p className="truncate text-[12px] text-[#4a5468]">
                  {customer.name ? `${customer.name} · ` : ''}
                  {prettyPhone(customer.phone)}
                  {customer.bay ? ` · ${customer.bay}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setCustomer(null)} className="btn btn-hue btn-sm shrink-0">
                Change
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="panel p-2">
              <div className="relative">
                <Search
                  size={17}
                  strokeWidth={2}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
                />
                <input
                  id="customer-search"
                  data-testid="customer-search"
                  className="input pl-10"
                  placeholder="Car number, bay, name or phone"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  autoCapitalize="characters"
                />
                {searching ? (
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2">
                    <Spinner size={16} className="text-[#4a5468]" />
                  </span>
                ) : null}
              </div>
            </div>

            {results.length > 0 ? (
              <div className="panel hairline rows-in mt-2.5">
                {results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid="customer-option"
                    onClick={() => setCustomer(item)}
                    className="group flex w-full items-center gap-3 px-4 py-3 text-left transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.02)] active:bg-[rgba(11,18,32,0.05)]"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.9rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                      <Car size={17} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[15px] font-extrabold tracking-wide text-[#0b1220]">
                        {carPlate(item.carNumber)}
                      </span>
                      <span className="block truncate text-[12px] text-[#4a5468]">
                        {item.name ? `${item.name} · ` : ''}
                        {item.bay ? `${item.bay} · ` : ''}
                        {prettyPhone(item.phone)}
                      </span>
                    </span>
                    <RowArrow />
                  </button>
                ))}
              </div>
            ) : null}

            {query.trim() && !searching && results.length === 0 ? (
              <p className="mt-2.5 px-1 text-[13px] text-[#4a5468]">
                No match for “{query.trim()}”.{' '}
                {isWorker ? 'Ask the owner to add this customer.' : 'Add the customer to continue.'}
              </p>
            ) : null}

            {isWorker ? null : (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="panel group mt-2.5 flex w-full items-center gap-3 px-3 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                  <Plus size={17} />
                </span>
                <span className="flex-1 text-[14px] font-bold text-[#0b1220]">New customer</span>
                <RowArrow />
              </button>
            )}
          </>
        )}
      </section>

      {/* 2 — the photo, only once there is a car */}
      {customer ? (
        <section className="zone" data-hue="amber">
          <ZoneHead title="After-service photo" />

          <input
            ref={fileRef}
            id="photo-input"
            data-testid="photo-input"
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => void onPickPhoto(event.target.files?.[0])}
          />

          {photo ? (
            <div className="panel overflow-hidden">
              <img
                src={photo}
                alt="After service"
                data-testid="photo-preview"
                className="max-h-72 w-full object-cover"
              />
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <span className="font-mono text-[11px] font-semibold text-[#4a5468]">
                  {formatBytes(dataUrlBytes(photo))}
                </span>
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                  <RefreshCw size={13} /> Retake
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              data-testid="photo-picker"
              onClick={() => fileRef.current?.click()}
              disabled={photoBusy}
              className="panel w-full px-4 py-10 transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
            >
              <span className="flex flex-col items-center gap-3">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-[var(--hue)] text-white shadow-[0_18px_30px_-22px_rgba(11,18,32,0.8)]">
                  {photoBusy ? <Spinner size={22} className="text-white" /> : <Camera size={24} />}
                </span>
                <span className="text-[15px] font-extrabold tracking-[-0.01em] text-[#0b1220]">
                  {photoBusy ? 'Processing photo…' : 'Take the photo'}
                </span>
                <span className="text-[12px] text-[#4a5468]">Opens the camera · compressed before upload</span>
              </span>
            </button>
          )}
        </section>
      ) : null}

      {/* 3 — the service, only once there is a photo */}
      {customer && photo ? (
        <section className="zone" data-hue="teal">
          <ZoneHead title="Service done" />

          <div className="grid grid-cols-2 gap-2 pb-1">
            {activeServices.map((service) => {
              const chosen = serviceId === service.id;
              return (
                <button
                  key={service.id}
                  type="button"
                  data-testid="service-option"
                  data-hue={chosen ? 'teal' : undefined}
                  onClick={() => setServiceId(service.id)}
                  onPointerDown={pressFeedback}
                  className={`relative flex min-h-[4.5rem] items-start justify-between gap-2 overflow-hidden rounded-[1rem] px-3.5 py-4 text-left text-[13px] font-bold leading-snug transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.97] ${
                    chosen
                      ? 'bg-[var(--hue-tint)] text-[#0b1220] shadow-[inset_0_0_0_1px_var(--hue)]'
                      : 'bg-white text-[#4a5468] shadow-[0_1px_2px_rgba(11,18,32,0.05),0_14px_28px_-22px_rgba(11,18,32,0.4)]'
                  }`}
                >
                  {chosen ? (
                    <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-[var(--hue)]" />
                  ) : null}
                  <span className="min-w-0">{service.name}</span>
                  {chosen ? (
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--hue)] text-white">
                      <Check size={13} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {activeServices.length === 0 ? (
            <Alert tone="warning" title="No services set up yet">
              {isWorker ? (
                'Ask the owner to add services in Settings before sending an update.'
              ) : (
                <>
                  <Link to="/settings" className="font-semibold underline">
                    Add your services
                  </Link>{' '}
                  before sending an update.
                </>
              )}
            </Alert>
          ) : null}

          {isWorker ? (
            <div className="panel mt-2.5 flex items-center gap-2.5 px-3.5 py-3">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-[#0b1220] text-[11px] font-bold text-white">
                {initials(user?.name ?? '')}
              </span>
              <span className="text-[14px] font-bold text-[#0b1220]">{user?.name}</span>
              <span className="text-[12px] text-[#4a5468]">this update goes out under your name</span>
            </div>
          ) : (
            <Field label="Done by (optional)" className="mt-2.5">
              <input
                className="input"
                placeholder="Worker name"
                list="worker-names"
                value={worker}
                onChange={(event) => setWorker(event.target.value)}
              />
              <datalist id="worker-names">
                {workerNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </Field>
          )}
        </section>
      ) : null}

      {/* the action, pinned to the bottom of the phone for the floor */}
      <div
        className={
          isWorker
            ? 'sticky bottom-0 z-30 -mx-4 mt-2 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl'
            : 'pt-1'
        }
      >
        {isWorker ? (
          <>
            {/* A scroll edge, not a hard divider: content dissolves into the bar. */}
            <span aria-hidden className="glass pointer-events-none absolute inset-0 -z-10" />
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 -top-10 h-10 bg-gradient-to-b from-transparent to-[#edf0f5]"
            />
          </>
        ) : null}
        <div className="relative">{submitBlock}</div>
      </div>

      <CustomerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSaved={(saved) => setCustomer(saved)}
      />
    </div>
  );
}
