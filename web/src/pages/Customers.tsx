import { useCallback, useEffect, useState } from 'react';
import { Car, Pencil, Plus, Search, Trash2, Upload, Users } from '../components/icons';
import BulkUploadSheet from '../components/BulkUploadSheet';
import CustomerSheet from '../components/CustomerSheet';
import { Button, EmptyState, PageHeader, Reveal, Row, RowArrow, Section, Sheet, SkeletonSection } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { carPlate, prettyPhone } from '../lib/format';
import type { Customer } from '../lib/types';

export default function Customers() {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.customers(query.trim() || undefined);
      setCustomers(result.customers);
    } catch {
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  const remove = async () => {
    if (!selected) return;
    if (!window.confirm(`Remove ${selected.name ?? carPlate(selected.carNumber)}? Their job history is removed too.`)) {
      return;
    }
    setDeleting(true);
    try {
      await api.deleteCustomer(selected.id);
      toast('Customer removed.', 'success');
      setSelected(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="stack">
      <PageHeader
        eyebrow="Book"
        title="Customers"
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              data-testid="bulk-upload-open"
              onClick={() => setUploadOpen(true)}
            >
              <Upload size={15} strokeWidth={2.4} /> Upload
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setEditing(null);
                setSheetOpen(true);
              }}
            >
              <Plus size={15} strokeWidth={2.4} /> Add
            </Button>
          </div>
        }
      />

      <div className="relative">
        <Search
          size={17}
          strokeWidth={2}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
        />
        <input
          className="input pl-10"
          placeholder="Search name, car number, bay or phone"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {loading && customers.length === 0 ? (
        <SkeletonSection title="Cars on the books" rows={4} withThumb={false} hue="blue" />
      ) : customers.length === 0 ? (
        <EmptyState
          icon={<Users size={28} strokeWidth={1.6} />}
          title={query ? 'No matching customer' : 'No customers yet'}
          body="Add the cars you look after — or bulk upload an Excel or CSV list with the Upload button above."
        />
      ) : (
        <Reveal delay={60}>
          <Section
            title="Cars on the books"
            hue="blue"
            aside={<span className="chip">{customers.length}</span>}
          >
            {customers.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => setSelected(customer)}
                className="group flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.02)] active:bg-[rgba(11,18,32,0.05)]"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[1.1rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                  <Car size={19} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[15px] font-extrabold tracking-wide text-[#0b1220]">
                      {carPlate(customer.carNumber)}
                    </span>
                    {!customer.whatsappOptIn ? (
                      <span className="chip bg-[rgba(11,18,32,0.05)] text-[#4a5468]">No messages</span>
                    ) : null}
                    {customer.bay ? (
                      <span className="chip" data-hue="blue">
                        {customer.bay}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-[#4a5468]">
                    {customer.name ?? 'No name'} · {customer.phone ? prettyPhone(customer.phone) : '—'}
                    {customer.carModel ? ` · ${customer.carModel}` : ''}
                  </span>
                </span>
                <RowArrow />
              </button>
            ))}
          </Section>
        </Reveal>
      )}

      <CustomerSheet open={sheetOpen} onClose={() => setSheetOpen(false)} customer={editing} onSaved={() => void load()} />

      <BulkUploadSheet
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onImported={() => {
          // Land on the full book so the new cars are actually visible;
          // clearing the search re-runs the load effect on its own.
          if (query) setQuery('');
          else void load();
        }}
      />

      <Sheet open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name ?? 'Customer'}>
        {selected ? (
          <div className="space-y-4">
            <div className="panel hairline">
              <Row label="Car number" value={<span className="font-mono tracking-wide">{carPlate(selected.carNumber)}</span>} />
              <Row label="Car model" value={selected.carModel ?? '—'} />
              <Row label="Parking bay" value={selected.bay ?? '—'} />
              <Row label="WhatsApp" value={selected.phone ? prettyPhone(selected.phone) : '—'} />
              <Row label="Messages" value={selected.whatsappOptIn ? 'Allowed' : 'Not allowed'} />
            </div>

            {selected.notes ? (
              <p className="panel-inset px-4 py-3 text-[13px] leading-relaxed text-[#4a5468]">
                {selected.notes}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setEditing(selected);
                  setSelected(null);
                  setSheetOpen(true);
                }}
              >
                <Pencil size={15} strokeWidth={2.2} /> Edit
              </Button>
              <Button variant="secondary" size="md" className="text-[#be123c]" onClick={remove} loading={deleting}>
                <Trash2 size={15} strokeWidth={2.2} /> Remove
              </Button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
