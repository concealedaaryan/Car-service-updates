import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { cleanPhoneInput } from '../lib/format';
import type { Customer, Package } from '../lib/types';
import { useToast } from '../context/ToastContext';
import { Button, Field, Sheet } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
  customer?: Customer | null;
  defaultDialCode?: string;
  /** When adding a car from a flat's page, the flat is already filled in. */
  presetBay?: string | null;
  /** When adding another plate to a flat, the phone of that flat's car comes along. */
  presetPhone?: string | null;
  onSaved?: (customer: Customer) => void;
}

/**
 * Add or edit a customer. The phone and the parking bay are what the flat
 * flow needs — a car number can wait until the owner has it (the message
 * then shows the plate instead of a blank). The package is picked by
 * number — 1 to 4, the studio's four packages.
 */
export default function CustomerSheet({
  open,
  onClose,
  customer,
  defaultDialCode = '91',
  presetBay,
  presetPhone,
  onSaved,
}: Props) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [carNumber, setCarNumber] = useState('');
  const [carModel, setCarModel] = useState('');
  const [bay, setBay] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [notes, setNotes] = useState('');
  const [packages, setPackages] = useState<Package[]>([]);
  const [packageId, setPackageId] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);

  // A plate added to a flat belongs to that flat — the number is not up for
  // grabs here.
  const flatLocked = !customer && Boolean(presetBay);

  useEffect(() => {
    if (!open) return;
    setName(customer?.name ?? '');
    setPhone(
      customer?.phone ??
        presetPhone ??
        (defaultDialCode ? `+${defaultDialCode} ` : ''),
    );
    setCarNumber(customer?.carNumber ?? '');
    setCarModel(customer?.carModel ?? '');
    setBay(customer?.bay ?? presetBay ?? '');
    setOptIn(customer ? customer.whatsappOptIn === 1 : true);
    setNotes(customer?.notes ?? '');
    setPackageId(customer?.packageId ?? (customer?.packageName ? '' : ''));
  }, [open, customer, defaultDialCode, presetBay, presetPhone]);

  // The four packages load once; the owner picks by number.
  useEffect(() => {
    if (!open) return;
    api
      .packages()
      .then((found) => setPackages(found.packages))
      .catch(() => undefined);
  }, [open]);

  // A phone is the one must-have; the plate can be added whenever the owner
  // gets it — the message leaves its slot blank until then.
  const canSave = phone.replace(/\D/g, '').length >= 8;

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        name,
        phone,
        carNumber,
        carModel: carModel.trim() || null,
        bay,
        whatsappOptIn: optIn,
        notes,
        packageId: packageId === '' ? null : packageId,
      };
      const result = customer
        ? await api.updateCustomer(customer.id, payload)
        : await api.createCustomer(payload);
      toast(customer ? 'Customer updated.' : 'Customer added.', 'success');
      onSaved?.(result.customer);
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save the customer', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={customer ? 'Edit customer' : 'New customer'}
      footer={
        <Button
          className="w-full"
          size="lg"
          data-testid="customer-save"
          onClick={save}
          loading={saving}
          disabled={!canSave}
        >
          {customer ? 'Save changes' : 'Add customer'}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Car number" hint="Optional — add it whenever you have it">
            <input
              className="input uppercase"
              data-testid="customer-car-number"
              placeholder="KA01AB1234"
              value={carNumber}
              onChange={(event) => setCarNumber(event.target.value.toUpperCase())}
              autoCapitalize="characters"
            />
          </Field>
          <Field
            label="Parking flat"
            hint={flatLocked ? 'This plate belongs to that flat' : 'What the worker types on the floor'}
          >
            <input
              className={`input ${flatLocked ? 'readOnly:bg-[rgba(11,18,32,0.04)] readOnly:text-[#4a5468]' : ''}`}
              data-testid="customer-bay"
              placeholder="C132"
              value={bay}
              readOnly={flatLocked}
              onChange={(event) => setBay(event.target.value)}
            />
          </Field>
        </div>

        <Field label="Car model" hint="Optional — shown under the plate, e.g. Swift VXi">
          <input
            className="input"
            data-testid="customer-car-model"
            placeholder="Swift VXi"
            value={carModel}
            onChange={(event) => setCarModel(event.target.value)}
            maxLength={60}
          />
        </Field>

        <Field
          label="WhatsApp number"
          hint={`Include the country code (${defaultDialCode ? `e.g. +${defaultDialCode} 98765 43210` : 'e.g. +91 98765 43210'})`}
        >
          <input
            className="input"
            data-testid="customer-phone"
            placeholder="+91 98765 43210"
            value={phone}
            onChange={(event) => setPhone(cleanPhoneInput(event.target.value))}
            inputMode="tel"
            autoComplete="tel"
          />
        </Field>

        <Field label="Customer name">
          <input
            className="input"
            placeholder="Optional"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <Field label="Package" hint="The customer's plan sets the monthly limits — pick by number.">
          <select
            className="input"
            data-testid="customer-package"
            value={packageId}
            onChange={(event) => setPackageId(event.target.value === '' ? '' : Number(event.target.value))}
          >
            <option value="">No package</option>
            {packages.map((pkg) => (
              <option key={pkg.id} value={pkg.id}>
                {pkg.label} · {pkg.name}
              </option>
            ))}
          </select>
          {packageId !== '' && packages.length > 0 ? (
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#4a5468]">
              {packages.find((pkg) => pkg.id === packageId)?.description}
            </p>
          ) : null}
        </Field>

        <label className="flex items-start gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-slate-200">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-teal-700"
            checked={optIn}
            onChange={(event) => setOptIn(event.target.checked)}
          />
          <span className="text-sm text-slate-700">
            <span className="font-semibold">Send WhatsApp updates</span>
            <span className="block text-slate-500">
              Turn this off for customers who did not agree to receive messages.
            </span>
          </span>
        </label>

        <Field label="Notes">
          <textarea
            className="input min-h-[80px]"
            placeholder="Blue Swift, keys with reception…"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </Sheet>
  );
}
