import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Camera,
  Car,
  Check,
  CheckCircle2,
  CloudOff,
  Images,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Send,
  TriangleAlert,
  ArrowRight,
  X,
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
  Sheet,
  Spinner,
  StatusChip,
  ZoneHead,
} from '../components/ui';
import { pressFeedback, successFeedback, warningFeedback } from '../lib/haptics';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api, mediaUrl, type CreateJobPayload } from '../lib/api';
import { carPlate, initials, prettyPhone } from '../lib/format';
import { compressImage, dataUrlBytes, formatBytes } from '../lib/photo';
import { queueJob } from '../lib/queue';
import type { Bay, CreateJobResult, Customer, SheetRow } from '../lib/types';

const STEPS = ['Flat', 'Service', 'Photo'];

/** A picked service: the tile id, and (for Custom) what it was typed as. */
interface ServicePick {
  serviceId: number;
  /** Only for the Custom tile — the name it becomes in the message. */
  label?: string;
}

const SHEET_TITLES: Record<string, string> = {
  waterless: 'Waterless list',
  interior: 'Interior list',
  foam: 'Foam list',
};

/** What the floor reads for a car: its plate once the owner adds one, the flat until then. */
const plateOrFlat = (c: Customer | null, bay: string | null): string => {
  if (c?.carNumber?.trim()) return carPlate(c.carNumber);
  const flat = bay ?? c?.bay ?? '';
  return flat ? `Flat ${flat}` : 'Update saved';
};

/**
 * The worker flow: type the flat → the phone saved with that flat is picked
 * automatically → tick every service done (several at once is normal) → take
 * the photo → send. One step expands at a time; finished steps fold to a
 * summary line. Only when TWO people share one flat (two phones, different
 * cars) does a popup ask WHO — by name, and nowhere else. The bay pick keeps
 * the customer book current, and phone numbers never reach the floor.
 */
export default function NewJob() {
  const { activeServices, setServices, whatsapp } = useApp();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Floor staff live on this one screen; the owner drops in from the dashboard.
  const isWorker = user?.role === 'worker';

  const [pickMode, setPickMode] = useState<'bays' | 'search'>('bays');

  const [bays, setBays] = useState<Bay[]>([]);
  const [baysLoading, setBaysLoading] = useState(false);
  const [bayQuery, setBayQuery] = useState('');
  const [selectedBay, setSelectedBay] = useState<string | null>(null);
  const [bayCars, setBayCars] = useState<Customer[]>([]);
  const [bayPeople, setBayPeople] = useState<Customer[]>([]);
  const [bayCarsLoading, setBayCarsLoading] = useState(false);
  const [carPickOpen, setCarPickOpen] = useState(false);
  const [carPickError, setCarPickError] = useState<string | null>(null);
  const [manualPlate, setManualPlate] = useState('');

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);

  // Multi-service picks: one visit often carries two or three services at once.
  const [picks, setPicks] = useState<ServicePick[]>([]);
  const [worker, setWorker] = useState(() => localStorage.getItem('dsu.worker') ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [sheets, setSheets] = useState<SheetRow[]>([]);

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
      .then((found) => setServices(found.services))
      .catch(() => undefined);
  }, [setServices]);

  // The day's screenshot lists — the floor reads these as the monthly plan.
  useEffect(() => {
    api
      .sheets()
      .then((found) => setSheets(found.sheets))
      .catch(() =>undefined);
  }, []);

  // The bay list for the picker — small, so load it once.
  useEffect(() => {
    setBaysLoading(true);
    api
      .bays()
      .then((found) => setBays(found.bays))
      .catch(() => setBays([]))
      .finally(() => setBaysLoading(false));
  }, []);

  // The header's Home button: a straight redirect back to this screen, with
  // whatever half-started update was sitting here cleared away.
  useEffect(() => {
    const goHome = () => reset();
    window.addEventListener('dsu:home', goHome);
    return () => window.removeEventListener('dsu:home', goHome);
  });

  // Debounced search fallback by name, car number, bay or phone.
  useEffect(() => {
    const term = query.trim();
    if (pickMode !== 'search' || !term || customer) {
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
  }, [query, customer, pickMode]);

  // The bays that match what the floor typed — "3" finds "Bay 3".
  const bayMatches = useMemo(() => {
    const term = bayQuery.trim().toLowerCase().replace(/\s+/g, '');
    if (!term) return bays;
    return bays.filter((bay) => bay.bay.toLowerCase().replace(/\s+/g, '').includes(term));
  }, [bays, bayQuery]);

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
      if (galleryRef.current) galleryRef.current.value = '';
    }
  };

  /** Group the flat's rows by person — the same owner name is the same person. */
  const peopleOf = (rows: Customer[]): Customer[] => {
    const groups = new Map<string, Customer[]>();
    for (const row of rows) {
      const key = row.name?.trim().toLowerCase() || `row-${row.id}`;
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    // One row per person: prefer the one carrying a plate once the owner
    // starts filling plates in — the message then shows it.
    return [...groups.values()].map((group) => group.find((c) => c.carNumber.trim()) ?? group[0]);
  };

  /**
   * Flat first, phone picked for you. One person on the flat — no popup at
   * all, the flow moves straight to the service. Two people sharing a flat —
   * the popup asks WHO, by name, and only then. Nobody on file — the popup
   * offers the hand-typed plate.
   */
  const pickBay = async (bay: string) => {
    setSelectedBay(bay);
    setBayCarsLoading(true);
    setCarPickError(null);
    setManualPlate('');
    try {
      const found = await api.customersByBay(bay);
      setBayCars(found.customers);
      const people = peopleOf(found.customers);
      setBayPeople(people);
      if (people.length === 1) {
        setCustomer(people[0]);
        pressFeedback();
        setCarPickOpen(false);
        return;
      }
      setCarPickOpen(true);
    } catch {
      setBayCars([]);
      setBayPeople([]);
      setCarPickError('Could not load this flat — check the connection and try again.');
      setCarPickOpen(true);
    } finally {
      setBayCarsLoading(false);
    }
  };

  /** Back to the flat list — how a wrong flat gets undone. */
  const deselectFlat = () => {
    setCustomer(null);
    setSelectedBay(null);
    setBayCars([]);
    setBayPeople([]);
    setBayQuery('');
  };

  /** Change / no-pick: the popup reopens for the same flat. */
  const reopenCarPick = () => {
    if (!selectedBay) return;
    void pickBay(selectedBay);
  };

  /** A plate typed by hand: a temp plate, or the customer's other car. */
  const plateOk = manualPlate.trim().length >= 3;
  const addManualCar = () => {
    const plate = manualPlate.trim().replace(/\s+/g, ' ');
    if (!plateOk || !plate) return;
    setCustomer({
      id: 0,
      name: null,
      carNumber: plate.toUpperCase(),
      carModel: null,
      bay: selectedBay,
      whatsappOptIn: 1,
      notes: null,
      packageName: null,
      packageCleans: null,
      createdAt: '',
      updatedAt: '',
    });
    pressFeedback();
    setCarPickOpen(false);
    setManualPlate('');
  };

  const customService = activeServices.find((service) => service.code === null);

  // ------------------------------------------------------------------ picks
  const togglePick = (serviceId: number) => {
    setPicks((current) =>
      current.some((pick) => pick.serviceId === serviceId)
        ? current.filter((pick) => pick.serviceId !== serviceId)
        : [...current, { serviceId }],
    );
  };

  /** Custom toggles on even before its name is typed — that is what asks for it. */
  const toggleCustom = () => {
    if (!customService) return;
    setPicks((current) =>
      current.some((pick) => pick.serviceId === customService.id)
        ? current.filter((pick) => pick.serviceId !== customService.id)
        : [...current, { serviceId: customService.id, label: '' }],
    );
  };

  const setCustomLabelFor = (serviceId: number, label: string) => {
    setPicks((current) => {
      const rest = current.filter((pick) => pick.serviceId !== serviceId);
      return label.trim() ? [...rest, { serviceId, label: label.trim() }] : rest;
    });
  };

  const customPicked = customService ? picks.some((pick) => pick.serviceId === customService.id) : false;
  const customLabelDraft = customPicked ? (picks.find((pick) => pick.serviceId === customService?.id)?.label ?? '') : '';

  const pickNames = picks
    .map((pick) => {
      const service = activeServices.find((s) => s.id === pick.serviceId);
      return service ? (pick.label ?? service.name) : '';
    })
    .filter(Boolean);

  const needsCustomLabel = Boolean(customPicked && !customLabelDraft.trim());
  const canSubmit = Boolean(customer && photo && picks.length > 0 && !needsCustomLabel);
  const stepIndex = !customer ? 0 : picks.length === 0 || needsCustomLabel ? 1 : 2;

  const submit = async () => {
    if (!customer || picks.length === 0) return;
    setSubmitting(true);
    const payload: CreateJobPayload = {
      customerId: customer.id > 0 ? customer.id : undefined,
      manualCar: customer.id === 0 ? { carNumber: customer.carNumber, bay: selectedBay ?? customer.bay } : undefined,
      services: picks.map((pick) => ({ serviceId: pick.serviceId, customLabel: pick.label ?? null })),
      worker: isWorker ? user?.name : worker.trim() || undefined,
      photo,
      bay: selectedBay ?? customer.bay,
    };
    const serviceName = pickNames.join(' & ');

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
          customerLabel: customer.name?.trim() || plateOrFlat(customer, selectedBay),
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
    setPickMode('bays');
    setBays([]);
    setBayQuery('');
    setSelectedBay(null);
    setBayCars([]);
    setBayPeople([]);
    setCarPickOpen(false);
    setCarPickError(null);
    setManualPlate('');
    setQuery('');
    setResults([]);
    setCustomer(null);
    setPicks([]);
    setPhoto(null);
    api
      .bays()
      .then((found) => setBays(found.bays))
      .catch(() => undefined);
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
    const doneNames = result.services.join(' + ') || result.jobs[0]?.serviceName || result.job.customLabel || result.service.name;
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
                  {plateOrFlat(result.customer, selectedBay)} · {doneNames}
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
              whatsapp?.mode === 'live' && result.customer.phone && !isWorker
                ? `Sent to ${prettyPhone(result.customer.phone)}`
                : 'What the customer receives'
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
                <span className="font-mono font-semibold">{plateOrFlat(customer, selectedBay)}</span> is waiting on this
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
  const submitBlock = (
    <div className="space-y-2.5">
      <CTA
        tone="dark"
        label={isWorker ? 'Mark complete & send' : 'Send update to customer'}
        hint={
          picks.length > 0
            ? whatsapp?.mode === 'simulator'
              ? 'Recorded in the simulator'
              : 'One message, all services listed'
            : undefined
        }
        island={<Send size={18} />}
        onClick={submit}
        loading={submitting}
        disabled={!canSubmit}
        data-testid="submit-update"
      />
      <p className="px-2 text-center text-[11px] leading-relaxed text-[#4a5468]">
        {whatsapp?.mode === 'simulator'
          ? 'Simulator mode — the message is recorded in this app, nothing reaches the customer yet.'
          : 'The customer gets ONE WhatsApp message listing every service, with the photo attached.'}
      </p>
    </div>
  );

  return (
    <div className="stack">
      {/* opener + progress rail */}
      <div>
        <PageHeader
          eyebrow={isWorker ? 'Floor' : 'Owner'}
          title={isWorker ? 'Complete a service' : 'New service update'}
        />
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

      {/* the day's lists: read before working — the owner uploads these */}
      {sheets.length > 0 ? (
        <section className="zone" data-hue="blue">
          <ZoneHead title="This month's lists" meta="tap to read" />
          <div className="grid grid-cols-3 gap-2">
            {sheets.map((sheet) => (
              <a
                key={sheet.id}
                href={mediaUrl(sheet.path)}
                target="_blank"
                rel="noreferrer"
                className="panel overflow-hidden"
                data-testid={`sheet-tile-${sheet.serviceType}`}
              >
                <img
                  src={mediaUrl(sheet.path)}
                  alt={SHEET_TITLES[sheet.serviceType] ?? sheet.serviceType}
                  className="h-28 w-full object-cover object-top"
                  loading="lazy"
                />
                <p className="truncate px-2 py-1.5 text-[11px] font-bold text-[#0b1220]">
                  {SHEET_TITLES[sheet.serviceType] ?? sheet.serviceType}
                </p>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {/* 1 — the flat first; the phone on file is picked with it */}
      <section className="zone" data-hue="blue">
        <ZoneHead title="Which flat?" meta="the phone on file gets the update" />

        {customer ? (
          <div className="panel" data-testid="selected-customer">
            <div className="flex items-center gap-3 p-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[1rem] bg-[var(--hue)] text-white shadow-[0_14px_26px_-20px_rgba(11,18,32,0.8)]">
                <Car size={20} />
              </span>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[16px] font-extrabold tracking-[0.02em] text-[#0b1220]">
                    {plateOrFlat(customer, selectedBay)}
                  </p>
                  <p className="truncate text-[12px] text-[#4a5468]">
                    {customer.carNumber.trim() ? (selectedBay ?? customer.bay ?? 'Bay not set') : 'plate not added yet'}
                    {!isWorker && customer.name ? ` · ${customer.name}` : ''}
                  </p>
                </div>
                <button type="button" onClick={deselectFlat} className="btn btn-hue btn-sm shrink-0">
                  Change
                </button>
            </div>
          </div>
        ) : pickMode === 'search' ? (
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
                  placeholder={isWorker ? 'Car number or flat' : 'Car number, bay, name or phone'}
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
                    onClick={() => {
                      setCustomer(item);
                      setSelectedBay(item.bay);
                    }}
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
                        {item.bay ?? 'Bay not set'}
                        {!isWorker && item.name ? ` · ${item.name}` : ''}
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

            <button
              type="button"
              onClick={() => setPickMode('bays')}
              className="panel group mt-2.5 flex w-full items-center gap-3 px-3 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                <MapPin size={17} />
              </span>
              <span className="flex-1 text-[14px] font-bold text-[#0b1220]">Find the car by bay number instead</span>
              <RowArrow />
            </button>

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
        ) : selectedBay !== null ? (
          <>
            <button
              type="button"
              onClick={reopenCarPick}
              data-testid="reopen-car-pick"
              className="panel group flex w-full items-center gap-3 px-4 py-4 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] hover:bg-[rgba(11,18,32,0.02)] active:scale-[0.985]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.9rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                <Car size={17} strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-extrabold text-[#0b1220]">Reopen flat {selectedBay}</span>
                <span className="block text-[12px] text-[#4a5468]">
                  {bayCarsLoading ? 'Loading…' : `${bayPeople.length} ${bayPeople.length === 1 ? 'person' : 'people'} on file — tap to choose`}
                </span>
              </span>
              <RowArrow />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedBay(null);
                setBayCars([]);
                setBayQuery('');
              }}
              className="panel group mt-2.5 flex w-full items-center gap-3 px-3 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                <MapPin size={17} />
              </span>
              <span className="flex-1 text-[14px] font-bold text-[#0b1220]">Different flat</span>
              <RowArrow />
            </button>

            <button
              type="button"
              onClick={() => setPickMode('search')}
              className="panel group mt-2.5 flex w-full items-center gap-3 px-3 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                <Search size={17} />
              </span>
              <span className="flex-1 text-[14px] font-bold text-[#0b1220]">Not here? Search all cars instead</span>
              <RowArrow />
            </button>
          </>
        ) : (
          <>
            <div className="panel p-2">
              <div className="relative">
                <MapPin
                  size={17}
                  strokeWidth={2}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
                />
                <input
                  id="bay-input"
                  data-testid="bay-input"
                  className="input pl-10"
                  placeholder="Type the flat/bay, e.g. B1-C204 or Bay 3"
                  value={bayQuery}
                  onChange={(event) => setBayQuery(event.target.value)}
                  autoCapitalize="characters"
                />
                {baysLoading ? (
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2">
                    <Spinner size={16} className="text-[#4a5468]" />
                  </span>
                ) : null}
              </div>
            </div>

            {bayMatches.length > 0 ? (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {bayMatches.map((bay) => (
                  <button
                    key={bay.bay}
                    type="button"
                    data-testid="bay-option"
                    onClick={() => void pickBay(bay.bay)}
                    onPointerDown={pressFeedback}
                    className="flex min-h-[3.75rem] items-center justify-between gap-2 rounded-[1rem] bg-white px-3.5 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.97] shadow-[0_1px_2px_rgba(11,18,32,0.05),0_14px_28px_-22px_rgba(11,18,32,0.4)]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-extrabold text-[#0b1220]">{bay.bay}</span>
                      <span className="block text-[11px] text-[#4a5468]">
                        {bay.cars} {bay.cars === 1 ? 'car' : 'cars'}
                      </span>
                    </span>
                    <RowArrow />
                  </button>
                ))}
              </div>
            ) : null}

            {bayQuery.trim() && !baysLoading && bayMatches.length === 0 ? (
              <p className="mt-2.5 px-1 text-[13px] text-[#4a5468]">
                No flat/bay matches “{bayQuery.trim()}”.{' '}
                {isWorker
                  ? 'Check the number on the floor, or search the car by its number.'
                  : 'Add the bay on the customer first, or search by car number.'}{' '}
                <button type="button" className="font-semibold underline" onClick={() => setPickMode('search')}>
                  Search instead
                </button>
              </p>
            ) : null}

            {!baysLoading && bays.length === 0 && bayMatches.length === 0 ? (
              <Alert tone="warning" title="No bays recorded yet">
                {isWorker ? (
                  <>
                    The owner adds each car with its bay in the app.{' '}
                    <button type="button" className="font-semibold underline" onClick={() => setPickMode('search')}>
                      Search by car number instead
                    </button>
                  </>
                ) : (
                  <>
                    Add a bay to a customer in{' '}
                    <Link to="/customers" className="font-semibold underline">
                      Customers
                    </Link>{' '}
                    — then it shows up here.
                  </>
                )}
              </Alert>
            ) : null}

            {isWorker ? null : (
              <button
                type="button"
                onClick={() => setPickMode('search')}
                className="panel group mt-2.5 flex w-full items-center gap-3 px-3 py-3 text-left transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.985]"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                  <Search size={17} />
                </span>
                <span className="flex-1 text-[14px] font-bold text-[#0b1220]">Search instead</span>
                <RowArrow />
              </button>
            )}
          </>
        )}
      </section>

      {/* 2 — every service done in this visit; several can be ticked */}
      {customer ? (
        <section className="zone" data-hue="teal">
          <ZoneHead title="Service done" meta="tick everything done this visit" />

          <div className="grid grid-cols-2 gap-2 pb-1">
            {activeServices.map((service) => {
              const chosen = picks.some((pick) => pick.serviceId === service.id);
              return (
                <button
                  key={service.id}
                  type="button"
                  data-testid="service-option"
                  data-hue={chosen ? 'teal' : undefined}
                  onClick={() => {
                    if (service.code === null) toggleCustom();
                    else togglePick(service.id);
                  }}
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

          {customService && customPicked ? (
            <Field label="What was the custom service?" className="mt-1">
              <div className="relative">
                <input
                  data-testid="custom-service-input"
                  className="input pr-9"
                  placeholder="Type the service, e.g. Polish + wax"
                  value={customLabelDraft}
                  onChange={(event) => setCustomLabelFor(customService.id, event.target.value)}
                  maxLength={80}
                />
                {customLabelDraft ? (
                  <button
                    type="button"
                    aria-label="Clear custom service"
                    onClick={() => setCustomLabelFor(customService.id, '')}
                    className="hit absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[#4a5468] hover:bg-[rgba(11,18,32,0.05)]"
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </Field>
          ) : null}

          {pickNames.length > 0 ? (
            <div className="panel mt-2.5 px-3.5 py-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--hue)]">One message with</p>
              <ul className="mt-1.5 space-y-1">
                {pickNames.map((name, i) => (
                  <li key={`${name}-${i}`} className="flex items-center gap-2 text-[13px] font-semibold text-[#0b1220]">
                    <Check size={13} className="shrink-0 text-[var(--hue)]" />
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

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

      {/* 3 — the photo comes last, before send */}
      {customer && picks.length > 0 ? (
        <section className="zone" data-hue="amber">
          <ZoneHead title="After-service photo" meta="this photo goes to the customer" />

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
          {/* No capture attribute: this one opens the gallery instead of the camera. */}
          <input
            ref={galleryRef}
            id="photo-gallery-input"
            data-testid="photo-gallery-input"
            type="file"
            accept="image/*"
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
                <span className="flex shrink-0 gap-2">
                  <Button size="sm" variant="secondary" onClick={() => galleryRef.current?.click()}>
                    <Images size={13} /> Gallery
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                    <RefreshCw size={13} /> Retake
                  </Button>
                </span>
              </div>
            </div>
          ) : (
            <div className="panel px-4 py-8">
              <span className="flex flex-col items-center gap-3">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-[var(--hue)] text-white shadow-[0_18px_30px_-22px_rgba(11,18,32,0.8)]">
                  {photoBusy ? <Spinner size={22} className="text-white" /> : <Camera size={24} />}
                </span>
                <span className="text-[15px] font-extrabold tracking-[-0.01em] text-[#0b1220]">
                  {photoBusy ? 'Processing photo…' : 'Add the photo'}
                </span>
                <span className="text-[12px] text-[#4a5468]">This photo goes to the customer on WhatsApp</span>
                <span className="mt-1 grid w-full grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="photo-picker"
                    onClick={() => fileRef.current?.click()}
                    disabled={photoBusy}
                    className="hit flex items-center justify-center gap-2 rounded-[0.9rem] bg-[#0b1220] px-3 py-2.5 text-[14px] font-bold text-white transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.97] disabled:opacity-40"
                  >
                    <Camera size={17} /> Take photo
                  </button>
                  <button
                    type="button"
                    data-testid="photo-gallery-picker"
                    onClick={() => galleryRef.current?.click()}
                    disabled={photoBusy}
                    className="hit flex items-center justify-center gap-2 rounded-[0.9rem] bg-white px-3 py-2.5 text-[14px] font-bold text-[#0b1220] shadow-[0_1px_2px_rgba(11,18,32,0.05),0_14px_28px_-22px_rgba(11,18,32,0.4)] transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-[0.97] disabled:opacity-40"
                  >
                    <Images size={17} /> Gallery
                  </button>
                </span>
              </span>
            </div>
          )}
        </section>
      ) : customer && photo === null ? (
        <div className="panel px-4 py-6 text-center">
          <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#4a5468]">
            <Camera size={16} /> Photo step opens once a service is ticked
          </span>
        </div>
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

      {/* two people share this flat (or nobody is on file): pick WHO, by name */}
      <Sheet
        open={carPickOpen && selectedBay !== null}
        onClose={() => setCarPickOpen(false)}
        title={selectedBay ?? ''}
      >
        <div className="space-y-2.5" data-testid="car-pick-sheet">
          <p className="px-1 text-[12px] font-semibold text-[#4a5468]">
            {bayCarsLoading
              ? 'Loading…'
              : carPickError
                ? carPickError
                : bayPeople.length > 1
                  ? `Two or more people use flat ${selectedBay} — pick who the update is for.`
                  : 'No one is on file in this flat yet.'}
          </p>

          {bayCarsLoading ? (
            <div className="panel p-6 text-center">
              <Spinner className="text-[#4a5468]" />
            </div>
          ) : bayPeople.length > 0 ? (
            <div className="panel hairline rows-in">
              {bayPeople.map((item) => {
                const hasPlate = Boolean(item.carNumber.trim());
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid="customer-option"
                    onClick={() => {
                      setCustomer(item);
                      pressFeedback();
                      setCarPickOpen(false);
                    }}
                    className="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.02)] active:bg-[rgba(11,18,32,0.05)]"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[0.95rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                      <Car size={18} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-extrabold text-[#0b1220]">
                        {item.name?.trim() || 'Car on file'}
                      </span>
                      <span className="block truncate text-[12px] text-[#4a5468]">
                        {hasPlate ? carPlate(item.carNumber) : 'Plate not added yet'}
                      </span>
                    </span>
                    <RowArrow />
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-1 text-[13px] text-[#4a5468]">
              The owner adds flats and phones in Customers. Type the plate below to record this visit anyway.
            </p>
          )}

          {!bayCarsLoading ? (
            <div className="panel px-3.5 py-3.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--hue)]">Car not here?</p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#4a5468]">
                For a temp plate, or the customer's other car that is not on the list.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  data-testid="manual-plate-input"
                  className="input font-mono uppercase"
                  placeholder="Type the plate, e.g. TN09TQ 1234"
                  value={manualPlate}
                  onChange={(event) => setManualPlate(event.target.value.toUpperCase())}
                  autoCapitalize="characters"
                  inputMode="text"
                />
                <Button size="sm" variant="secondary" onClick={addManualCar} disabled={!plateOk} data-testid="manual-plate-add">
                  Use this car
                </Button>
              </div>
              {plateOk ? (
                <p className="mt-1.5 text-[11px] text-[#4a5468]">
                  Saves without a WhatsApp message until the owner adds that car's number.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </Sheet>

      <CustomerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSaved={(saved) => {
          setCustomer(saved);
          setSelectedBay(saved.bay);
        }}
      />
    </div>
  );
}
