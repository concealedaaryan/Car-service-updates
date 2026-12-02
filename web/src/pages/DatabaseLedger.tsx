import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, ExternalLink, RefreshCw, ShieldCheck } from '../components/icons';
import { Alert, Button, Spinner, ZoneHead } from '../components/ui';
import { API_BASE, api } from '../lib/api';
import { prettyPhone } from '../lib/format';
import type { LedgerData } from '../lib/types';

/**
 * The book's left columns, in pixels. The first six never scroll away on a
 * wide screen, so a row always says which flat and which plate it belongs to.
 */
const COL = {
  name: 112,
  flat: 84,
  reg: 132,
  phone: 122,
  model: 104,
  service: 96,
  total: 48,
  left: 48,
};

/** Where each of those columns sits when it is pinned to the left. */
const PIN = {
  name: 0,
  flat: COL.name,
  reg: COL.name + COL.flat,
  phone: COL.name + COL.flat + COL.reg,
  model: COL.name + COL.flat + COL.reg + COL.phone,
  service: COL.name + COL.flat + COL.reg + COL.phone + COL.model,
};

const DAY_WIDTH = 24;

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

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * The studio's book: every customer, one under the other, each month flowing
 * past like the paper log book — except the day marks fill themselves from
 * what the workers send, so nobody writes in it.
 */
export default function DatabaseLedger() {
  const [month, setMonth] = useState(() => currentMonth());
  const [data, setData] = useState<LedgerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  // spreadsheets
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<'csv' | null>(null);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importNotices, setImportNotices] = useState<string[]>([]);

  const load = useCallback(async (forMonth: string) => {
    setLoading(true);
    try {
      setData(await api.ledger(forMonth));
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month]);

  useEffect(() => {
    api
      .exportToken()
      .then((found) => setToken(found.token))
      .catch(() => undefined);
  }, []);

  const csvUrl = (path: string) => {
    const joiner = path.includes('?') ? '&' : '?';
    return token ? `${API_BASE}${path}${joiner}token=${token}` : `${API_BASE}${path}`;
  };

  const downloadWorkbook = async () => {
    setDownloading(true);
    try {
      const blob = await api.download(`/api/export/ledger.xlsx?month=${month}`);
      saveBlob(blob, `Cars database (${month}).xlsx`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  const copyCsv = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(csvUrl(`/api/export/ledger.csv?month=${month}`));
      setCopied('csv');
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      // clipboard blocked — the input is selectable
    }
  };

  const rotate = async () => {
    if (!window.confirm('Rotate the share token? Anything pasted into Google Sheets with the old link stops updating.')) return;
    try {
      const next = await api.rotateExportToken();
      setToken(next.token);
    } catch {
      // leave the old one displayed
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    setImporting(true);
    setImportSummary(null);
    setImportErrors([]);
    setImportNotices([]);
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read that file.'));
        reader.readAsDataURL(file);
      });
      const result = await api.importCustomers(dataUrl);
      const added = result.inserted.cars;
      const updated = result.updated;
      const people = result.inserted.customers;
      setImportSummary(
        `${added} new car${added === 1 ? '' : 's'} added${people ? ` (${people} new customer${people === 1 ? '' : 's'})` : ''}, ${updated} row${updated === 1 ? '' : 's'} updated. ${result.count} cars on file now.`,
      );
      if (result.skipped.length > 0) {
        setImportErrors(result.skipped.slice(0, 8).map((skip) => `Row ${skip.row}: ${skip.reason}`));
      }
      if (result.warnings && result.warnings.length > 0) {
        setImportNotices(result.warnings.slice(0, 8).map((warn) => `Row ${warn.row}: ${warn.text}`));
      }
      void load(month);
    } catch (err) {
      setImportErrors([err instanceof Error ? err.message : 'Import failed']);
    } finally {
      setImporting(false);
    }
  };

  const today = new Date().getDate();
  const todayMonth = currentMonth();
  const canGoNext = month < todayMonth;
  const days = Array.from({ length: data?.days ?? 30 }, (_, i) => i + 1);
  // The table is exactly as wide as its columns, so the pinned left columns
  // land where they are meant to.
  const tableWidth =
    COL.name +
    COL.flat +
    COL.reg +
    COL.phone +
    COL.model +
    COL.service +
    days.length * DAY_WIDTH +
    COL.total +
    COL.left;

  return (
    <div className="stack">
      <div className="zone" data-hue="blue">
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
            <p className="text-[15px] font-extrabold tracking-[-0.01em] text-[#0b1220]">{monthLabel(month)}</p>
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
      </div>

      {loading ? (
        <div className="panel p-6 text-center">
          <Spinner className="text-[#4a5468]" />
        </div>
      ) : !data || data.blocks.length === 0 ? (
        <p className="px-1 text-[13px] text-[#4a5468]">No customers on the books yet.</p>
      ) : (
        data.blocks.map((block) => {
          // Every plate in the flat gets its three rows — waterless, foam,
          // interior — so the flat's row count is the sum of its cars' rows.
          const flatRows = block.cars.reduce((sum, car) => sum + car.rows.length, 0);
          const packages = [...new Set(block.cars.map((car) => car.package?.label).filter(Boolean))];
          return (
            <section key={block.key || 'no-flat'} className="zone" data-hue={packages.length > 0 ? 'teal' : 'amber'}>
              <ZoneHead
                title={block.bay ? `Flat ${block.bay}` : 'No flat yet'}
                meta={`${block.cars.length} car${block.cars.length === 1 ? '' : 's'}${
                  packages.length > 0 ? ` · ${packages.join(', ')}` : ''
                } · ${block.total} done`}
              />
              <div className="panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="border-collapse" style={{ tableLayout: 'fixed', width: tableWidth }}>
                    <colgroup>
                      <col style={{ width: COL.name }} />
                      <col style={{ width: COL.flat }} />
                      <col style={{ width: COL.reg }} />
                      <col style={{ width: COL.phone }} />
                      <col style={{ width: COL.model }} />
                      <col style={{ width: COL.service }} />
                      {days.map((day) => (
                        <col key={day} style={{ width: DAY_WIDTH }} />
                      ))}
                      <col style={{ width: COL.total }} />
                      <col style={{ width: COL.left }} />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-[rgba(11,18,32,0.08)] bg-[#0b1220] text-white">
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.name }}
                        >
                          Client Name
                        </th>
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.flat }}
                        >
                          Flat Number
                        </th>
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.reg }}
                        >
                          Registration Number
                        </th>
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.phone }}
                        >
                          Phone Number
                        </th>
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.model }}
                        >
                          Car Model
                        </th>
                        <th
                          className="md:sticky md:z-20 bg-[#0b1220] px-2 py-2 text-left text-[10px] font-bold uppercase tracking-[0.12em]"
                          style={{ left: PIN.service }}
                        >
                          Service Done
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
                        <th className="px-2 py-2 text-center text-[10px] font-bold uppercase tracking-[0.12em]">Total</th>
                        <th className="px-2 py-2 text-center text-[10px] font-bold uppercase tracking-[0.12em]">Left</th>
                      </tr>
                    </thead>
                    <tbody>
                      {block.cars.map((car, carIndex) =>
                        car.rows.map((row, rowIndex) => {
                          const first = rowIndex === 0;
                          return (
                            <tr
                              key={`${car.id}-${row.name}`}
                              className="border-b border-[rgba(11,18,32,0.05)] last:border-0"
                            >
                              {first ? (
                                <>
                                  <td
                                    rowSpan={car.rows.length}
                                    className="md:sticky md:z-10 bg-white px-2 py-2 align-top"
                                    style={{ left: PIN.name }}
                                  >
                                    <span className="block truncate text-[12px] font-semibold text-[#0b1220]">
                                      {car.name ?? '—'}
                                    </span>
                                  </td>
                                  {carIndex === 0 ? (
                                    <td
                                      rowSpan={flatRows}
                                      className="md:sticky md:z-10 bg-white px-2 py-2 align-top"
                                      style={{ left: PIN.flat }}
                                    >
                                      <span className="block truncate font-mono text-[12px] font-extrabold text-[#0b1220]">
                                        {block.bay ?? '—'}
                                      </span>
                                    </td>
                                  ) : null}
                                  <td
                                    rowSpan={car.rows.length}
                                    className="md:sticky md:z-10 bg-white px-2 py-2 align-top"
                                    style={{ left: PIN.reg }}
                                  >
                                    <span className="block truncate font-mono text-[12px] font-extrabold tracking-wide text-[#0b1220]">
                                      {car.carNumber || '—'}
                                    </span>
                                  </td>
                                  <td
                                    rowSpan={car.rows.length}
                                    className="md:sticky md:z-10 bg-white px-2 py-2 align-top"
                                    style={{ left: PIN.phone }}
                                  >
                                    <span className="block truncate font-mono text-[11px] text-[#4a5468]">
                                      {car.phone ? prettyPhone(car.phone) : '—'}
                                    </span>
                                  </td>
                                  <td
                                    rowSpan={car.rows.length}
                                    className="md:sticky md:z-10 bg-white px-2 py-2 align-top"
                                    style={{ left: PIN.model }}
                                  >
                                    <span className="block truncate text-[12px] text-[#0b1220]">
                                      {car.carModel || '—'}
                                    </span>
                                  </td>
                                </>
                              ) : null}
                              <td
                                className="md:sticky md:z-10 bg-white px-2 py-2"
                                style={{ left: PIN.service }}
                              >
                                <span className="block truncate text-[12px] font-bold text-[#0b1220]">
                                  {row.label}
                                </span>
                              </td>
                              {days.map((day) => {
                                const count = row.counts[String(day)] ?? 0;
                                return (
                                  <td key={day} className="px-0.5 py-1.5 text-center">
                                    {count > 0 ? (
                                      <span className="inline-grid h-6 w-6 place-items-center rounded-full bg-[#0b1220] font-mono text-[11px] font-bold text-white">
                                        {count}
                                      </span>
                                    ) : null}
                                  </td>
                                );
                              })}
                              <td className="px-1 py-2 text-center font-mono text-[13px] font-extrabold text-[#0b1220]">
                                {row.total}
                              </td>
                              <td className="px-1 py-2 text-center font-mono text-[11px] font-bold text-[#4a5468]">
                                {row.left !== null ? row.left : row.limit === 0 ? '—' : ''}
                              </td>
                            </tr>
                          );
                        }),
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          );
        })
      )}

      {/* workbook, spreadsheet links and the import — all owner material */}
      <section className="zone" data-hue="emerald">
        <ZoneHead title="Downloads & import" meta="the Excel mirror" />
        <div className="panel px-4 py-3.5 stack-sm">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void downloadWorkbook()} loading={downloading}>
              <RefreshCw size={14} /> This month, Excel
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void api
                  .download('/api/export/customers-template.xlsx')
                  .then((blob) => {
                    saveBlob(blob, 'Customers (fill this).xlsx');
                  })
                  .catch((err) => alert(err instanceof Error ? err.message : 'Download failed'))
              }
            >
              Blank form
            </Button>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4a5468]">
              Google Sheets: paste the formula below into any cell
            </p>
            <code className="mt-1 block break-all rounded-[0.6rem] bg-[rgba(11,18,32,0.05)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[#0b1220]">
              {token
                ? `=IMPORTDATA("${csvUrl(`/api/export/ledger.csv?month=${month}`)}")`
                : 'Loading share link…'}
            </code>
            <div className="mt-1.5 flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void copyCsv()}
                aria-label="Copy the Google Sheets link"
              >
                <Copy size={13} /> {copied ? 'Copied' : 'Copy link'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void rotate()}>
                Invalidate &amp; re-issue
              </Button>
            </div>
            <p className="mt-1 text-[11px] text-[#4a5468]">
              Google refetches it over the next hour — the sheet then refreshes itself.
            </p>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4a5468]">
              Import: fill in the blank form, then pick the file
            </p>
            <input
              type="file"
              accept=".xlsx,.csv,.tsv"
              data-testid="import-file"
              onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
              className="input mt-1 file:mr-3"
              disabled={importing}
            />
            {importing ? (
              <p className="mt-1 text-[12px] text-[#4a5468]">Reading the sheet…</p>
            ) : importSummary ? (
              <p className="mt-1.5 text-[12px] font-semibold text-[var(--hue)]">{importSummary}</p>
            ) : null}
            {importErrors.length > 0 ? (
              <Alert tone="warning" title="Some rows were skipped">
                <ul className="list-inside list-disc space-y-0.5 text-[12px]">
                  {importErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            {importNotices.length > 0 ? (
              <Alert tone="info" title="Imported, but waiting on a phone number">
                <ul className="list-inside list-disc space-y-0.5 text-[12px]">
                  {importNotices.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </div>

          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[#4a5468]">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            The share link is a private key: anyone with it can read the whole book. Re-issue it if it ever leaks.
          </p>
        </div>
      </section>
    </div>
  );
}
