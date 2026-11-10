import { useEffect, useState } from 'react';
import { Car, ChevronLeft, ChevronRight, Search } from '../components/icons';
import { PageHeader, RowArrow, Spinner, ZoneHead } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { CountsSheet, Customer } from '../lib/types';
import DatabaseLedger from './DatabaseLedger';

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function addMonths(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const shifted = new Date(year, monthNumber - 1 + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

function daysInMonth(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber, 0).getDate();
}

/**
 * The package spreadsheet: one car, one month. Rows are the counted services
 * (plus any Custom labels used), columns are the days — every sent update
 * adds its own day automatically, so the floor never types dates. The owner
 * can switch to the Database view: every customer on one page, book-style.
 */
export default function Counts() {
  const { user } = useAuth();
  const isOwner = user?.role === 'admin';

  // The owner starts in the Database view; the floor always sees the car sheet.
  const [view, setView] = useState<'book' | 'car' | null>(null);
  const activeView = view ?? (isOwner ? 'book' : 'car');

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);

  const [month, setMonth] = useState(() => currentMonth());
  const [sheet, setSheet] = useState<CountsSheet | null>(null);
  const [loading, setLoading] = useState(false);

  // Debounced search by name, car number or bay.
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

  // The sheet for the chosen car and month, straight from the server clock.
  useEffect(() => {
    if (!customer) {
      setSheet(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .counts(customer.id, month)
      .then((found) => {
        if (!cancelled) setSheet(found);
      })
      .catch(() => {
        if (!cancelled) setSheet(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customer, month]);

  const days = Array.from({ length: sheet?.days ?? daysInMonth(month) }, (_, index) => index + 1);
  const today = new Date().getDate();
  const todayMonth = currentMonth();
  const canGoNext = month < todayMonth;

  return (
    <div className="stack">
      <PageHeader eyebrow="Packages" title="Wash counts" />

      {/* The owner's two ways to look at the same book: the whole floor, or one car. */}
      {isOwner ? (
        <div className="zone" data-hue="emerald">
          <div className="panel flex gap-1 p-1.5">
            <button
              type="button"
              onClick={() => setView('book')}
              className={`hit flex-1 rounded-[0.9rem] px-3 py-2 text-[13px] font-bold transition-all duration-200 ${
                activeView === 'book' ? 'bg-[#0b1220] text-white' : 'text-[#4a5468] hover:bg-[rgba(11,18,32,0.04)]'
              }`}
              data-testid="counts-view-book"
            >
              Database
            </button>
            <button
              type="button"
              onClick={() => setView('car')}
              className={`hit flex-1 rounded-[0.9rem] px-3 py-2 text-[13px] font-bold transition-all duration-200 ${
                activeView === 'car' ? 'bg-[#0b1220] text-white' : 'text-[#4a5468] hover:bg-[rgba(11,18,32,0.04)]'
              }`}
              data-testid="counts-view-car"
            >
              One car
            </button>
          </div>
        </div>
      ) : null}

      {isOwner && activeView === 'book' ? (
        <DatabaseLedger />
      ) : customer ? (
        <>
          <section className="zone" data-hue="blue">
            <div className="panel">
              <div className="flex items-center gap-3 p-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[1rem] bg-[var(--hue)] text-white shadow-[0_14px_26px_-20px_rgba(11,18,32,0.8)]">
                  <Car size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[16px] font-extrabold tracking-[0.02em] text-[#0b1220]">
                    {customer.carNumber}
                  </p>
                  <p className="truncate text-[12px] text-[#4a5468]">
                    {customer.name ? `${customer.name} · ` : ''}
                    {customer.bay ?? 'Bay not set'}
                  </p>
                </div>
                <button type="button" onClick={() => setCustomer(null)} className="btn btn-hue btn-sm shrink-0">
                  Change
                </button>
              </div>
            </div>
          </section>

          <section className="zone" data-hue="teal">
            <div className="panel px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => setMonth((m) => addMonths(m, -1))}
                  className="hit grid h-9 w-9 place-items-center rounded-full bg-[#0b1220] text-white transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-90"
                >
                  <ChevronLeft size={16} />
                </button>
                <p className="text-[15px] font-extrabold tracking-[-0.01em] text-[#0b1220]" data-testid="counts-month">
                  {monthLabel(month)}
                </p>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => canGoNext && setMonth((m) => addMonths(m, 1))}
                  disabled={!canGoNext}
                  className="hit grid h-9 w-9 place-items-center rounded-full bg-[#0b1220] text-white transition duration-300 [transition-timing-function:var(--ease-spring)] active:scale-90 disabled:opacity-30"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </section>

          {loading ? (
            <div className="panel p-6 text-center">
              <Spinner className="text-[#4a5468]" />
            </div>
          ) : !sheet ? (
            <p className="px-1 text-[13px] text-[#4a5468]">Could not load this month's counts.</p>
          ) : (
            <>
              <section className="zone" data-hue="teal">
                <ZoneHead title="Sent this month" meta={`every update adds its day itself`} />
                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full max-w-full min-w-[560px] border-collapse" data-testid="counts-table">
                      <thead>
                        <tr className="border-b border-[rgba(11,18,32,0.08)] bg-[#0b1220] text-white">
                          <th className="sticky left-0 z-10 min-w-[7.5rem] bg-[#0b1220] px-3 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]">
                            Service
                          </th>
                          {days.map((day) => (
                            <th
                              key={day}
                              className={`px-1 py-2 text-center font-mono text-[10px] font-semibold ${
                                day === today && month === todayMonth ? 'bg-white/25 text-white' : 'text-white/65'
                              }`}
                            >
                              {day}
                            </th>
                          ))}
                          <th className="px-2.5 py-2 text-center text-[10px] font-bold uppercase tracking-[0.12em]">
                            Total
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.rows.map((row) => {
                          const rowTotal = Object.values(row.counts).reduce((sum, n) => sum + n, 0);
                          return (
                            <tr key={row.name} className="border-b border-[rgba(11,18,32,0.05)] last:border-0">
                              <td className="sticky left-0 z-10 bg-white px-3 py-2 text-[12px] font-bold text-[#0b1220]">
                                {row.name}
                              </td>
                              {days.map((day) => {
                                const count = row.counts[String(day)] ?? 0;
                                return (
                                  <td key={day} className="px-0.5 py-1.5 text-center" data-testid={`counts-day-${day}`}>
                                    {count > 0 ? (
                                      <span className="inline-grid h-6 w-6 place-items-center rounded-full bg-[#0b1220] font-mono text-[11px] font-bold text-white">
                                        {count}
                                      </span>
                                    ) : null}
                                  </td>
                                );
                              })}
                              <td className="px-2.5 py-2 text-center font-mono text-[13px] font-extrabold text-[#0b1220]">
                                {rowTotal}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section className="zone" data-hue={sheet.remaining === 0 ? 'rose' : 'emerald'}>
                <ZoneHead title="Package" />
                <div className="panel px-4 py-3.5">
                  {sheet.package?.cleans ? (
                    <>
                      <p className="text-[16px] font-extrabold tracking-[-0.01em] text-[#0b1220]">
                        {sheet.package.label ? `${sheet.package.label} · ` : ''}
                        {sheet.package.name ?? 'Package'}
                      </p>
                      <p className="mt-0.5 font-mono text-[13px] font-semibold text-[#4a5468]">
                        {sheet.package.cleans} cleans · used {sheet.used} ·{' '}
                        <span className={sheet.remaining === 0 ? 'text-[var(--hue)]' : ''}>
                          {sheet.remaining} left this month
                        </span>
                      </p>
                      {sheet.limits && sheet.remainingByService ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {Object.entries(sheet.remainingByService).map(([service, left]) => {
                            const limit = sheet.limits?.[service] ?? 0;
                            if (!limit) return null;
                            return (
                              <span
                                key={service}
                                className="rounded-full bg-[rgba(11,18,32,0.05)] px-2.5 py-1 font-mono text-[11px] font-bold text-[#0b1220]"
                              >
                                {service === 'waterless'
                                  ? 'Waterless'
                                  : service === 'interior'
                                    ? 'Interior'
                                    : service === 'foam'
                                      ? 'Foam'
                                      : service}{' '}
                                {left} left / {limit}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                      {sheet.package.description ? (
                        <p className="mt-2 text-[12px] leading-relaxed text-[#4a5468]">
                          {sheet.package.description}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="text-[16px] font-extrabold tracking-[-0.01em] text-[#0b1220]">No package set</p>
                      <p className="mt-0.5 font-mono text-[13px] font-semibold text-[#4a5468]">
                        {sheet.used} sent this month
                      </p>
                    </>
                  )}
                </div>
              </section>
            </>
          )}
        </>
      ) : (
        <>
          <div className="zone" data-hue="teal">
            <div className="panel p-2">
              <div className="relative">
                <Search
                  size={17}
                  strokeWidth={2}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
                />
                <input
                  data-testid="counts-search"
                  className="input pl-10"
                  placeholder="Car number, bay or name"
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
                    data-testid="counts-car-option"
                    onClick={() => setCustomer(item)}
                    className="group flex w-full items-center gap-3 px-4 py-3 text-left transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.02)] active:bg-[rgba(11,18,32,0.05)]"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.9rem] bg-[var(--hue-tint)] text-[var(--hue)]">
                      <Car size={17} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[15px] font-extrabold tracking-wide text-[#0b1220]">
                        {item.carNumber}
                      </span>
                      <span className="block truncate text-[12px] text-[#4a5468]">
                        {item.name ? `${item.name} · ` : ''}
                        {item.bay ?? 'Bay not set'}
                      </span>
                    </span>
                    <RowArrow />
                  </button>
                ))}
              </div>
            ) : null}

            {query.trim() && !searching && results.length === 0 ? (
              <p className="mt-2.5 px-1 text-[13px] text-[#4a5468]">No match for “{query.trim()}”.</p>
            ) : null}
          </div>

          <p className="px-1 text-[13px] leading-relaxed text-[#4a5468]">
            Search a car to see its month: every service lands on its own day by itself — no one types dates. The
            package total and what is left of it sit below the sheet.
          </p>
        </>
      )}
    </div>
  );
}
