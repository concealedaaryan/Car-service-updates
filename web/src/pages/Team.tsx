import { useCallback, useEffect, useState } from 'react';
import { Switch } from '@base-ui/react/switch';
import { KeyRound, Plus, ShieldCheck, Wrench } from '../components/icons';
import { Button, Field, Section, Segmented, Sheet, SkeletonRows } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { initials, roleLabel } from '../lib/format';
import type { SessionUser, StudioUser } from '../lib/types';

/**
 * Settings → Team. The owner decides who can sign in on the studio phone:
 * other owners (everything) or floor staff (the update flow, nothing else).
 */
export default function TeamTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState<StudioUser[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [resetFor, setResetFor] = useState<StudioUser | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.users.list();
      setUsers(result.users);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load the team', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleActive = async (person: StudioUser) => {
    setBusyId(person.id);
    try {
      await api.users.update(person.id, { active: !person.active });
      toast(
        person.active
          ? `${person.name} can no longer sign in.`
          : `${person.name} can sign in again.`,
        'success',
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not change the account', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-[1.5rem] px-4 py-3.5 ring-1 ring-[rgba(11,18,32,0.07)]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[0.9rem] bg-[#1d4ed8] text-white">
          <ShieldCheck size={19} strokeWidth={1.8} />
        </span>
        <div className="text-[13px] leading-relaxed text-[#4a5468]">
          <p className="font-bold text-[#0b1220]">Owners see everything.</p>
          <p className="mt-0.5">
            Floor staff get one screen: photograph the finished car, pick the service, mark it complete — that is the
            message the customer receives.
          </p>
        </div>
      </div>

      {users === null ? (
        <Section title="Who can sign in" hue="amber">
          <SkeletonRows count={4} withThumb={false} />
        </Section>
      ) : (
        <Section
          title="Who can sign in"
          hue="amber"
          aside={
            <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)} data-testid="add-account">
              <Plus size={15} /> Add
            </Button>
          }
        >
          {users.map((person) => (
            <div
              key={person.id}
              className={`flex items-center gap-3 px-4 py-3.5 transition-opacity ${person.active ? '' : 'opacity-55'}`}
            >
              <span
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-[1.1rem] text-[13px] font-bold ${
                  person.role === 'admin'
                    ? 'bg-[#1d4ed8] text-white'
                    : 'bg-[rgba(11,18,32,0.05)] text-[#4a5468]'
                }`}
              >
                {initials(person.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold tracking-[-0.01em] text-[#0b1220]">
                  {person.name}
                  {person.id === user?.id ? (
                    <span className="ml-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#4a5468]">
                      you
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#4a5468]">
                  <span
                    className={`chip ${person.role === 'admin' ? 'bg-[#0b1220] text-white' : ''}`}
                    data-hue="teal"
                  >
                    {person.role === 'admin' ? (
                      <ShieldCheck size={13} strokeWidth={2} />
                    ) : (
                      <Wrench size={13} strokeWidth={2} />
                    )}
                    {roleLabel(person.role)}
                  </span>
                  {person.active ? '' : ' · switched off'}
                </p>
                <p
                  className={`mt-1.5 font-mono text-[12px] tracking-[0.02em] ${
                    person.username || person.phone ? 'text-[#4a5468]' : 'font-semibold text-[#b45309]'
                  }`}
                >
                  {person.username
                    ? person.username
                    : person.phone
                      ? `+91 ${person.phone}`
                      : 'No username yet — cannot sign in'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetFor(person)}
                aria-label={`Change the sign-in for ${person.name}`}
                className="hit rounded-full p-2 text-[#4a5468] transition hover:bg-[rgba(11,18,32,0.05)] hover:text-[#0b1220]"
              >
                <KeyRound size={17} strokeWidth={1.9} />
              </button>
              <Switch.Root
                checked={Boolean(person.active)}
                disabled={busyId === person.id}
                onCheckedChange={() => void toggleActive(person)}
                aria-label={person.active ? `Switch off ${person.name}` : `Switch on ${person.name}`}
                className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full bg-[rgba(11,18,32,0.14)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e] data-[checked]:bg-[#0f766e]"
              >
                <Switch.Thumb className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-5" />
              </Switch.Root>
            </div>
          ))}
        </Section>
      )}

      <AddAccountSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={async (name) => {
          setAddOpen(false);
          await load();
          toast(`${name} can now sign in.`, 'success');
        }}
      />

      <PinSheet
        person={resetFor}
        onClose={() => setResetFor(null)}
        onSaved={async (name) => {
          setResetFor(null);
          toast(`${name}'s sign-in was updated — other phones were signed out.`, 'success');
        }}
      />
    </div>
  );
}

/* --------------------------------------------------------------------- sheets */

function AddAccountSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (name: string) => Promise<void> | void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [role, setRole] = useState<SessionUser['role']>('worker');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setRole('worker');
      setUsername('');
      setPhone('');
      setPin('');
    }
  }, [open]);

  const save = async () => {
    const digits = phone.replace(/\D/g, '').slice(-10);
    const handle = username.trim();
    if (!name.trim()) return toast('Give the account a name', 'error');
    if (!handle && digits.length !== 10) return toast('Give a username or a 10-digit phone number', 'error');
    if (!/^\d{4,12}$/.test(pin)) return toast('The password must be 4 to 12 digits', 'error');
    setSaving(true);
    try {
      const result = await api.users.create({
        name: name.trim(),
        role,
        username: handle || undefined,
        phone: !handle && digits.length === 10 ? digits : undefined,
        pin,
      });
      await onSaved(result.user.name);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add the account', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add a sign-in"
      footer={
        <Button size="lg" className="w-full" onClick={() => void save()} loading={saving} data-testid="save-account">
          Add account
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name" htmlFor="account-name">
          <input
            id="account-name"
            className="input"
            placeholder="e.g. Ravi"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoCapitalize="words"
          />
        </Field>

        <Field
          label="Username"
          htmlFor="account-username"
          hint="What they type on the studio phone to sign in — leave empty to use a phone number instead."
        >
          <input
            id="account-username"
            className="input font-mono"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="e.g. crest@photo"
            value={username}
            onChange={(event) => setUsername(event.target.value.replace(/\s/g, '').slice(0, 30))}
          />
        </Field>

        {username.trim() ? null : (
          <Field label="Phone number" htmlFor="account-phone" hint="Only used to sign in — customers never see it.">
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-[14px] font-semibold text-[#4a5468]">
                +91
              </span>
              <input
                id="account-phone"
                className="input pl-14 font-mono"
                inputMode="tel"
                autoComplete="tel"
                placeholder="98765 10004"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/[^\d\s]/g, '').slice(0, 14))}
              />
            </div>
          </Field>
        )}

        <div>
          <span className="label">What can they do?</span>
          <Segmented<SessionUser['role']>
            value={role}
            onChange={setRole}
            options={[
              { value: 'worker', label: 'Floor staff' },
              { value: 'admin', label: 'Owner' },
            ]}
          />
          <p className="mt-1.5 text-xs text-[#4a5468]">
            {role === 'admin'
              ? 'Full access — customers, jobs, messages, settings and team.'
              : 'Send service updates only. No customer list, no messages, no settings.'}
          </p>
        </div>

        <Field label="Password (4–12 digits)" htmlFor="account-pin" hint="They type this on the studio phone to sign in.">
          <input
            id="account-pin"
            className="input tracking-[0.2em]"
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            placeholder="••••"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))}
          />
        </Field>
      </div>
    </Sheet>
  );
}

function PinSheet({
  person,
  onClose,
  onSaved,
}: {
  person: StudioUser | null;
  onClose: () => void;
  onSaved: (name: string) => Promise<void> | void;
}) {
  const { toast } = useToast();
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (person) {
      setPin('');
      setUsername(person.username ?? '');
      setPhone(person.username ? '' : (person.phone ?? ''));
      setSaving(false);
    }
  }, [person]);

  const save = async () => {
    if (!person) return;
    const handle = username.trim();
    const digits = phone.replace(/\D/g, '').slice(-10);
    const usernameChanged = handle !== (person.username ?? '');
    const phoneChanged = !handle && digits !== (person.phone ?? '');
    if (!handle && digits.length !== 10) return toast('Give a username or a 10-digit phone number', 'error');
    if (pin && !/^\d{4,12}$/.test(pin)) return toast('The password must be 4 to 12 digits', 'error');
    if (!pin && !usernameChanged && !phoneChanged) return onClose();
    setSaving(true);
    try {
      const patch: { username?: string; phone?: string; pin?: string } = {};
      if (usernameChanged) {
        patch.username = handle;
        patch.phone = '';
      }
      if (phoneChanged) patch.phone = digits;
      if (pin) patch.pin = pin;
      await api.users.update(person.id, patch);
      await onSaved(person.name);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not change the sign-in', 'error');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!person) return;
    if (!window.confirm(`Remove ${person.name}'s sign-in? They will be signed out everywhere.`)) return;
    setSaving(true);
    try {
      await api.users.remove(person.id);
      await onSaved(person.name);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove the account', 'error');
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={person !== null}
      onClose={onClose}
      title={person ? `Sign-in for ${person.name}` : 'Sign-in'}
      footer={
        <div className="flex flex-col gap-2">
          <Button size="lg" className="w-full" onClick={() => void save()} loading={saving}>
            Save sign-in
          </Button>
          <Button
            size="lg"
            variant="secondary"
            className="w-full text-[#b91c1c]"
            onClick={() => void remove()}
            disabled={saving}
          >
            Remove account
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field
          label="Username"
          htmlFor="reset-username"
          hint="What they type to sign in — leave empty to use a phone number instead."
        >
          <input
            id="reset-username"
            className="input font-mono"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="e.g. crest@photo"
            value={username}
            onChange={(event) => setUsername(event.target.value.replace(/\s/g, '').slice(0, 30))}
          />
        </Field>

        {username.trim() ? null : (
          <Field label="Phone number" htmlFor="reset-phone" hint="Only used to sign in — customers never see it.">
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-[14px] font-semibold text-[#4a5468]">
                +91
              </span>
              <input
                id="reset-phone"
                className="input pl-14 font-mono"
                inputMode="tel"
                autoComplete="tel"
                placeholder="98765 10005"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/[^\d\s]/g, '').slice(0, 14))}
              />
            </div>
          </Field>
        )}

        <Field
          label="New password (4–12 digits)"
          htmlFor="reset-pin"
          hint="A new password or username signs this person out everywhere else."
        >
          <input
            id="reset-pin"
            className="input tracking-[0.2em]"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={12}
            placeholder="••••"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))}
          />
        </Field>
      </div>
    </Sheet>
  );
}
