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
  onSaved?: (customer: Customer) => void;
}

/**
 * Add or edit a customer. Car number, phone and parking bay are the three
 * fields the WhatsApp message needs, so they sit at the top. The package is
 * picked by number — 1 to 4, the studio's four packages.
 */
export default function CustomerSheet({ open, onClose, customer, defaultDialCode = '91', onSaved }: Props) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [carNumber, setCarNumber] = useState('');
  const [bay, setBay] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [notes, setNotes] = useState('');
  const [packages, setPackages] = useState<Package[]>([]);
  const [packageId, setPackageId] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(customer?.name ?? '');
    setPhone(customer?.phone ?? (defaultDialCode ? `+${defaultDialCode} ` : ''));
    setCarNumber(customer?.carNumber ?? '');
    setBay(customer?.bay ?? '');
    setOptIn(customer ? customer.whatsappOptIn === 1 : true);
    setNotes(customer?.notes ?? '');
    setPackageId(customer?.packageId ?? (customer?.packageName ? '' : ''));
  }, [open, customer, defaultDialCode]);

  // The four packages load once; the owner picks by number.
  useEffect(() => {
    if (!open) return;
    api
      .packages()
      .then((found) => setPackages(found.packages))
      .catch(() => undefined);
  }, [open]);

  const canSave = carNumber.trim().length > 0 && phone.replace(/\D/g, '').length >= 8;

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        name,
        phone,
        carNumber,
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
          <Field label="Car number">
            <input
              className="input uppercase"
              data-testid="customer-car-number"
              placeholder="KA01AB1234"
              value={carNumber}
              onChange={(event) => setCarNumber(event.target.value.toUpperCase())}
              autoCapitalize="characters"
            />
          </Field>
          <Field label="Parking bay">
            <input
              className="input"
              data-testid="customer-bay"
              placeholder="B1-C204 · Bay 4"
              value={bay}
              onChange={(event) => setBay(event.target.value)}
            />
          </Field>
        </div>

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
