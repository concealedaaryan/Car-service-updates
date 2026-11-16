import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Switch } from '@base-ui/react/switch';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from '../components/icons';
import {
  Alert,
  Button,
  Card,
  CTA,
  Field,
  PageHeader,
  Reveal,
  RowArrow,
  Section,
  Segmented,
  Sheet,
  SkeletonRows,
  SkeletonSection,
} from '../components/ui';
import { pressFeedback } from '../lib/haptics';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { API_BASE, api } from '../lib/api';
import { cleanPhoneInput } from '../lib/format';
import TeamTab from './Team';
import type { Service, WhatsappPublic } from '../lib/types';

const TEMPLATE_TEXT = `Good Morning,
{{1}} is complete for your car and it is ready for you.
Wishing you a safe drive and a great day ahead.`;

type Tab = 'whatsapp' | 'services' | 'spreadsheet' | 'team' | 'about';

export default function Settings() {
  const [tab, setTab] = useState<Tab>('whatsapp');
  return (
    <div className="space-y-3">
      <PageHeader eyebrow="Studio" title="Settings" />

      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'services', label: 'Services' },
          { value: 'spreadsheet', label: 'Excel' },
          { value: 'team', label: 'Team' },
          { value: 'about', label: 'About' },
        ]}
      />

      <Reveal key={tab} delay={60} className="stack">
        {tab === 'whatsapp' ? <WhatsappTab /> : null}
        {tab === 'services' ? <ServicesTab /> : null}
        {tab === 'spreadsheet' ? <SpreadsheetTab /> : null}
        {tab === 'team' ? <TeamTab /> : null}
        {tab === 'about' ? <AboutTab /> : null}
      </Reveal>
    </div>
  );
}

/* --------------------------------------------------------------- Spreadsheet */

function SpreadsheetTab() {
  const { toast } = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<'csv' | 'script' | null>(null);

  useEffect(() => {
    api
      .exportToken()
      .then((found) => setToken(found.token))
      .catch(() => undefined);
  }, []);

  const csvUrl = token ? `${API_BASE}/api/export/ledger.csv?token=${token}` : '';
  const csvFormula = token ? `=IMPORTDATA("${csvUrl}")` : '';

  const copy = async (text: string, label: 'csv' | 'script') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      toast(`${label === 'csv' ? 'Sheet link' : 'Sync script'} copied.`, 'success');
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      toast('Copy did not work in this browser — select the text and copy it manually.', 'error');
    }
  };

  const rotate = async () => {
    if (
      !window.confirm(
        'Re-issue the link? The old link stops working — anything pasted into Google Sheets or the PC script must be updated with the new one.',
      )
    )
      return;
    try {
      const next = await api.rotateExportToken();
      setToken(next.token);
      toast('New link issued — update Google Sheets / the PC script with the new one.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not re-issue the link', 'error');
    }
  };

  const downloadWorkbook = async (month: string, filename: string) => {
    try {
      const blob = await api.download(`/api/export/ledger.xlsx?month=${month}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed', 'error');
    }
  };

  const script = `# Saves the wash-count book next to this file, once a minute.
# One-time setup: in PowerShell run  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
# Run with:  powershell -ExecutionPolicy Bypass -File "sync-wash-book.ps1"
$ErrorActionPreference = 'Stop'
$url   = '${csvUrl}'
$stamp = (Get-Date).ToString('yyyy-MM')
While ($true) {
  Try {
    Invoke-WebRequest -Uri $url -OutFile "Wash counts $stamp.csv"
  } Catch { }
  Start-Sleep -Seconds 60
}`;

  return (
    <div className="stack">
      <Alert tone="info" icon={<Info size={20} />} title="The book the studio can still print">
        The Database page shows everything; these two make a mirror outside the app — one on Google, one on your PC.
      </Alert>

      <Section title="Google Sheet that fills itself" hue="teal">
        <div className="space-y-3 p-4">
          <p className="text-[13px] leading-relaxed text-[#4a5468]">
            Open a blank Google Sheet, click the first cell (A1) and paste this formula. Google refetches the counts
            over the next hour and keeps them fresh thereafter. Use the Users column filters as you need.
          </p>
          <pre className="panel-inset overflow-x-auto whitespace-nowrap p-3 font-mono text-[12px] leading-relaxed text-[#0b1220]">
            {csvFormula || 'Loading link…'}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void copy(csvFormula, 'csv')}>
              <Copy size={14} /> {copied === 'csv' ? 'Copied' : 'Copy formula'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void rotate()}>
              <RefreshCw size={14} /> Re-issue link
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Excel on your PC, always fresh" hue="blue">
        <div className="space-y-3 p-4">
          <ol className="list-inside list-decimal space-y-1.5 text-[13px] text-[#4a5468]">
            <li>Paste the one-minute script below into Notepad and save it as sync-wash-book.ps1</li>
            <li>While it runs, it saves the latest book as “Wash counts 2026-11.csv” in its folder</li>
            <li>Open that file in Excel; with Power Query you can keep your formatting on top</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void copy(script, 'script')}>
              <Copy size={14} /> {copied === 'script' ? 'Copied' : 'Copy sync script'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void downloadWorkbook(new Date().toISOString().slice(0, 7), `Wash counts ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}.xlsx`)}>
              <Download size={14} /> Excel workbook now
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void api
                  .download('/api/export/all-counts.xlsx')
                  .then((blob) => {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'All customer counts.xlsx';
                    a.click();
                    URL.revokeObjectURL(url);
                  })
                  .catch(() => toast('Download failed', 'error'))
              }
            >
              <Download size={14} /> All counts (every customer)
            </Button>
          </div>
          <p className="text-[12px] leading-relaxed text-[#4a5468]">
            Excel locks a file while it is open, so the in-app Database page stays the always-live view; the workbook
            above is the snapshot to print or email.
          </p>
        </div>
      </Section>

      <Section title="Black forms" hue="amber">
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void api
                  .download('/api/export/customers-template.xlsx')
                  .then((blob) => {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'Customers (fill this).xlsx';
                    a.click();
                    URL.revokeObjectURL(url);
                  })
                  .catch(() => toast('Download failed', 'error'))
              }
            >
              <Download size={14} /> Customers form
            </Button>
          </div>
          <p className="text-[12px] leading-relaxed text-[#4a5468]">
            Fill the Customers form on your PC and upload it from the Database page — new cars appear in the app at
            once.
          </p>
        </div>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ WhatsApp */

function WhatsappTab() {
  const { toast } = useToast();
  const { whatsapp: bootstrapConfig, refresh } = useApp();
  const [config, setConfig] = useState<WhatsappPublic | null>(bootstrapConfig);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [loading, setLoading] = useState(!bootstrapConfig);

  const [mode, setMode] = useState<'simulator' | 'live'>('simulator');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [templateLang, setTemplateLang] = useState('en');
  const [graphVersion, setGraphVersion] = useState('v21.0');
  const [verifyToken, setVerifyToken] = useState('');
  const [saving, setSaving] = useState(false);

  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);

  const apply = useCallback((next: WhatsappPublic, url?: string) => {
    setConfig(next);
    setMode(next.mode);
    setPhoneNumberId(next.phoneNumberId ?? '');
    setTemplateName(next.templateName ?? '');
    setTemplateLang(next.templateLang ?? 'en');
    setGraphVersion(next.graphVersion ?? 'v21.0');
    setVerifyToken(next.verifyToken ?? '');
    if (url) setWebhookUrl(url);
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await api.whatsappSettings();
      apply(result.whatsapp, result.webhookUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load the WhatsApp settings', 'error');
    } finally {
      setLoading(false);
    }
  }, [apply, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const patch: Record<string, string> = {
        mode,
        phoneNumberId,
        templateName,
        templateLang,
        graphVersion,
        verifyToken,
      };
      if (accessToken.trim()) patch.accessToken = accessToken.trim();
      const result = await api.updateWhatsappSettings(patch);
      apply(result.whatsapp, result.webhookUrl);
      setAccessToken('');
      toast('WhatsApp settings saved.', 'success');
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result = await api.testWhatsapp(testPhone);
      if (result.ok) {
        toast(
          result.mode === 'simulator'
            ? 'Test recorded in the simulator — open Messages to see it.'
            : `Test message sent to ${testPhone}.`,
          'success',
        );
      } else {
        toast(result.error ?? 'The test message failed', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not send the test', 'error');
    } finally {
      setTesting(false);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied.`, 'success');
    } catch {
      toast('Copy did not work in this browser — select the text and copy it manually.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="stack">
        <SkeletonSection title="WhatsApp connection" rows={4} withThumb={false} hue="teal" />
        <SkeletonSection title="Send a test message" rows={2} withThumb={false} hue="blue" />
      </div>
    );
  }

  return (
    <div className="stack">
      {config?.mode === 'simulator' ? (
        <Alert tone="info" icon={<Info size={20} />} title="Simulator mode is on">
          The whole flow works — workers send updates and you see exactly what the customer would get — but nothing
          leaves the app. Switch to Live once your Meta template is approved.
        </Alert>
      ) : config?.configured ? (
        <Alert tone="success" icon={<CheckCircle2 size={20} />} title="Live mode">
          Messages are being sent through the official WhatsApp Cloud API.
        </Alert>
      ) : (
        <Alert tone="warning" icon={<AlertTriangle size={20} />} title="Live mode is on, but the credentials are incomplete">
          Fill in the phone number ID, access token and template name below, otherwise sends will fail.
        </Alert>
      )}

      <Section title="WhatsApp connection" hue="teal">
        <div className="space-y-4 p-4">
        <Field label="Mode">
          <Segmented<'simulator' | 'live'>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'simulator', label: 'Simulator' },
              { value: 'live', label: 'Live' },
            ]}
          />
        </Field>

        <Field label="Phone number ID" hint="WhatsApp → API Setup in the Meta dashboard">
          <input
            className="input font-mono text-sm"
            placeholder="123456789012345"
            value={phoneNumberId}
            onChange={(event) => setPhoneNumberId(event.target.value)}
            inputMode="numeric"
          />
        </Field>

        <Field
          label="Access token"
          hint={config?.tokenSaved ? 'A token is saved. Leave empty to keep it.' : 'Temporary tokens last 24 h — create a system user token for the studio.'}
        >
          <input
            className="input font-mono text-sm"
            placeholder={config?.tokenSaved ? '•••••••••••••• saved' : 'EAAG…'}
            value={accessToken}
            onChange={(event) => setAccessToken(event.target.value)}
            autoComplete="off"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Template name">
            <input
              className="input"
              placeholder="car_service_complete"
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
            />
          </Field>
          <Field label="Language code">
            <input
              className="input"
              placeholder="en"
              value={templateLang}
              onChange={(event) => setTemplateLang(event.target.value)}
            />
          </Field>
        </div>

        <Field label="Graph API version">
          <input
            className="input font-mono text-sm"
            value={graphVersion}
            onChange={(event) => setGraphVersion(event.target.value)}
          />
        </Field>

        <Field label="Webhook verify token" hint="Invent any secret; paste the same value into Meta's webhook screen.">
          <input
            className="input font-mono text-sm"
            placeholder="studio-webhook-secret"
            value={verifyToken}
            onChange={(event) => setVerifyToken(event.target.value)}
          />
        </Field>

        <CTA
          tone="dark"
          label="Save WhatsApp settings"
          island={<Check size={18} />}
          onClick={() => void save()}
          loading={saving}
        />
        </div>
      </Section>

      <Section title="Send a test message" hue="blue">
        <div className="space-y-3 p-4">
          <p className="text-[13px] leading-relaxed text-[#4a5468]">
            Sends the same template with sample values so you can check the connection.
          </p>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="+91 98765 43210"
              value={testPhone}
              onChange={(event) => setTestPhone(cleanPhoneInput(event.target.value))}
              inputMode="tel"
            />
            <Button onClick={sendTest} loading={testing} disabled={testPhone.replace(/\D/g, '').length < 8}>
              <Send size={16} /> Test
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Template to submit to Meta" hue="amber">
        <div className="space-y-3 p-4">
          <p className="text-[13px] leading-relaxed text-[#4a5468]">
            Create this template in WhatsApp Manager (category: Utility). It has one variable,{' '}
            <code className="rounded bg-[rgba(11,18,32,0.06)] px-1">&#123;&#123;1&#125;&#125;</code> — the service
            done on this visit. Sample value:{' '}
            <code className="rounded bg-[rgba(11,18,32,0.06)] px-1">Waterless Wash & Interior</code>. When a
            visit carries two services they are joined with " & ", so one template covers both.
          </p>
          <pre className="panel-inset whitespace-pre-wrap p-3 font-mono text-[13px] leading-relaxed text-[#0b1220]">
{TEMPLATE_TEXT}
          </pre>
          <Button variant="secondary" size="sm" onClick={() => void copy(TEMPLATE_TEXT, 'Template body')}>
            <Copy size={15} /> Copy template body
          </Button>

          <div className="border-t border-[rgba(11,18,32,0.1)] pt-3.5">
            <h3 className="text-[14px] font-bold tracking-[-0.01em] text-[#0b1220]">
              Webhook URL for delivery reports and replies
            </h3>
            <p className="panel-inset mt-2 break-all p-2.5 font-mono text-[11px] text-[#4a5468]">
              {webhookUrl || 'Loading…'}
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => void copy(webhookUrl, 'Webhook URL')}>
                <Copy size={15} /> Copy URL
              </Button>
              <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">
                <Button variant="ghost" size="sm">
                  <ExternalLink size={15} /> Meta dashboard
                </Button>
              </a>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ Services */

function ServicesTab() {
  const { toast } = useToast();
  const { setServices, refresh } = useApp();
  const [services, setLocalServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.services(true, true);
      setLocalServices(result.services);
      setServices(result.services);
    } catch {
      // ignore — the list stays as-is
    } finally {
      setLoading(false);
    }
  }, [setServices]);

  useEffect(() => {
    void load();
  }, [load]);

  const openSheet = (service: Service | null) => {
    setEditing(service);
    setName(service?.name ?? '');
    setDescription(service?.description ?? '');
    setSheetOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      if (editing) {
        await api.updateService(editing.id, { name, description, active: editing.active });
        toast('Service updated.', 'success');
      } else {
        await api.createService({ name, description, active: 1 });
        toast('Service added.', 'success');
      }
      setSheetOpen(false);
      await load();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save the service', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (service: Service) => {
    try {
      await api.updateService(service.id, {
        name: service.name,
        description: service.description ?? '',
        active: service.active ? 0 : 1,
      });
      await load();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update', 'error');
    }
  };

  const remove = async (service: Service) => {
    if (!window.confirm(`Delete “${service.name}”?`)) return;
    try {
      await api.deleteService(service.id);
      toast('Service deleted.', 'success');
      await load();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete', 'error');
    }
  };

  return (
    <div className="space-y-3">
      <p className="px-1 text-[13px] leading-relaxed text-[#4a5468]">
        These are the tiles the worker picks from — and the service name that goes into the message.
      </p>

      <Link
        to="/customers"
        className="panel group flex items-center gap-3 px-4 py-3.5 transition duration-200 [transition-timing-function:var(--ease-out)] active:scale-[0.99]"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.9rem] bg-[var(--hue-tint)] text-[var(--hue)]">
          <Users size={16} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1 text-[13px] font-semibold text-[#0b1220]">Customers & parking bays</span>
        <RowArrow />
      </Link>

      {loading ? (
        <Section title="Services you offer" hue="teal">
          <SkeletonRows count={4} withThumb={false} />
        </Section>
      ) : (
        <Section
          title="Services you offer"
          hue="teal"
          aside={
            <Button size="sm" variant="secondary" onClick={() => openSheet(null)}>
              <Plus size={15} /> Add
            </Button>
          }
        >
          {services.map((service) => (
            <div key={service.id} className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p
                  className={`text-[14px] font-bold tracking-[-0.01em] ${
                    service.active ? 'text-[#0b1220]' : 'text-[#4a5468] line-through'
                  }`}
                >
                  {service.name}
                </p>
                {service.description ? (
                  <p className="truncate text-[12px] text-[#4a5468]">{service.description}</p>
                ) : null}
                {typeof service.count === 'number' ? (
                  <span className="chip mt-1 w-fit" data-hue="teal">
                    {service.count} done
                  </span>
                ) : null}
              </div>
              <Switch.Root
                checked={Boolean(service.active)}
                onCheckedChange={() => {
                  pressFeedback();
                  void toggle(service);
                }}
                aria-label={service.active ? 'Disable' : 'Enable'}
                className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full bg-[rgba(11,18,32,0.16)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] data-[checked]:bg-[#0f766e]"
              >
                <Switch.Thumb className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-5" />
              </Switch.Root>
              <button
                type="button"
                onClick={() => openSheet(service)}
                className="hit rounded-full p-2 text-[#4a5468] transition hover:bg-[rgba(11,18,32,0.05)] hover:text-[#4a5468]"
                aria-label="Edit"
              >
                <Pencil size={15} strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => void remove(service)}
                className="hit rounded-full p-2 text-[#4a5468] transition hover:bg-[rgba(190,18,60,0.10)] hover:text-rose-600"
                aria-label="Delete"
              >
                <Trash2 size={15} strokeWidth={2} />
              </button>
            </div>
          ))}
        </Section>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing ? 'Edit service' : 'New service'}
        footer={
          <Button className="w-full" size="lg" onClick={save} loading={saving} disabled={!name.trim()}>
            {editing ? 'Save changes' : 'Add service'}
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label="Service name" hint="This exact name appears in the WhatsApp message.">
            <input
              className="input"
              placeholder="Ceramic Coating"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Description (optional)">
            <input
              className="input"
              placeholder="Applied and cured"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

/* --------------------------------------------------------------------- About */

function AboutTab() {
  const { whatsapp } = useApp();
  return (
    <div className="stack">
      <Section title="How it works" hue="teal">
        <div className="space-y-2 p-4">
          <ol className="list-inside list-decimal space-y-1.5 text-sm text-[#4a5468]">
            <li>A car is added to Customers with its number, bay and WhatsApp number.</li>
            <li>The worker picks the flat and the car, ticks every service done in that visit, then photographs the parked car.</li>
            <li>They send — one WhatsApp message listing all the services, with the photo.</li>
            <li>
              The customer gets the message with their car number, bay and services — via the official WhatsApp
              Business (Cloud API) platform.
            </li>
            <li>The day marks in every count sheet fill themselves, on screens and in the Excel book.</li>
          </ol>
        </div>
      </Section>

      <Section title="Data & backups" hue="blue">
        <div className="space-y-2 p-4">
          <p className="text-sm text-[#4a5468]">
            Customer records, job photos and message history live in the server's data folder (SQLite database plus an
            uploads folder). Copy that folder regularly to back the studio up; restoring it brings everything back.
          </p>
        </div>
      </Section>

      <Section title="Current connection" hue={whatsapp?.mode === 'live' ? 'emerald' : 'amber'}>
        <div className="space-y-2 p-4">
          <p className="text-sm text-[#4a5468]">
            Mode: <span className="font-mono font-semibold text-[#0b1220]">{whatsapp?.mode ?? '—'}</span> · Template:{' '}
            <span className="font-mono font-semibold text-[#0b1220]">{whatsapp?.templateName ?? 'not set'}</span>
          </p>
          <p className="text-xs text-[#4a5468]">
            Setup steps are on the WhatsApp tab — including the exact template text to submit to Meta for approval.
          </p>
        </div>
      </Section>
    </div>
  );
}
