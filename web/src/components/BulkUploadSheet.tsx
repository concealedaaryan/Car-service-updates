import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Download, Upload } from './icons';
import { Alert, Button, Sheet } from './ui';
import { api } from '../lib/api';
import type { ImportResult, ImportSheetInfo } from '../lib/types';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Fired once the server has filed the sheet, so the list can reload. */
  onImported?: (result: ImportResult) => void;
}

/** The server takes the file as a base64 data URL inside a 30 MB JSON body. */
const MAX_BYTES = 15 * 1024 * 1024;

const CSV_TEMPLATE = [
  'Name,Phone,Car Number,Parking/Flat,Package,Notes,Car Model',
  'Rahul Sharma,9810011111,HR 26 FD 1234,B1-C204,2,Blue car,Swift VXi',
  'Rahul Sharma,9810011111,DL 8C AB 5678,B1-C204,2,Second car,Creta',
  '',
].join('\n');

function plural(count: number, one: string, many: string): string {
  return count === 1 ? `${count} ${one}` : `${count} ${many}`;
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

const SHEET_KIND_LABEL: Record<ImportSheetInfo['kind'], string> = {
  cars: 'Cars',
  'plate-less': 'Names + phones',
  'phone-flat': 'Phone + Flat',
  unrecognized: 'No usable columns',
};

/**
 * Which tab to preselect: the studio's book names its curated phone/flat
 * list "Sheet5" among months of monthly sheets — otherwise the first tab
 * that looks importable, in workbook order.
 */
function defaultSheet(sheets: ImportSheetInfo[]): string | null {
  const usable = sheets.filter((s) => s.kind !== 'unrecognized');
  const sheet5 = usable.find((s) => /^sheet\s*5$/i.test(s.name.trim()));
  return sheet5?.name ?? usable[0]?.name ?? sheets[0]?.name ?? null;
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
 * Bulk customer upload: an Excel (.xlsx) or CSV sheet goes to the same
 * importer the ledger page uses — one row per car, cars already on file are
 * topped up instead of duplicated, and every row the server could not file
 * is handed back here to fix and re-upload.
 */
export default function BulkUploadSheet({ open, onClose, onImported }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState<'xlsx' | 'csv' | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<ImportSheetInfo[] | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string | null>(null);
  const [sheetsLoading, setSheetsLoading] = useState(false);
  const dataUrlFor = useRef<{ file: File; url: string } | null>(null);

  // Every opening starts clean — last time's file and result are history.
  useEffect(() => {
    if (!open) return;
    setFile(null);
    setResult(null);
    setError(null);
    setUploading(false);
    setSheets(null);
    setSelectedSheet(null);
    dataUrlFor.current = null;
    if (inputRef.current) inputRef.current.value = '';
  }, [open]);

  const pick = (candidate: File | null) => {
    if (!candidate) return;
    dragDepth.current = 0;
    setDragging(false);
    const namedLikeSpreadsheet = /\.(xlsx|csv|tsv)$/i.test(candidate.name);
    if (!namedLikeSpreadsheet && candidate.type !== 'text/csv') {
      setError(
        /\.xls$/i.test(candidate.name)
          ? 'Old .xls files are not supported — in Excel, save the file as .xlsx (or CSV) and pick it again.'
          : 'Pick an Excel (.xlsx) or CSV file.',
      );
      return;
    }
    if (candidate.size > MAX_BYTES) {
      setError(`That file is ${fileSize(candidate.size)} — uploads stop at ${fileSize(MAX_BYTES)}. Split the list, or remove photo columns and try again.`);
      return;
    }
    setError(null);
    setResult(null);
    setSheets(null);
    setSelectedSheet(null);
    dataUrlFor.current = null;
    setFile(candidate);
    void loadSheets(candidate);
  };

  // Ask the server what tabs this workbook holds (importing nothing), so a
  // multi-sheet log book offers a picker instead of silently filing the
  // wrong month. If the check itself fails, uploading still tries directly
  // and surfaces the server's own error.
  const loadSheets = async (candidate: File) => {
    setSheetsLoading(true);
    try {
      const url = await readAsDataUrl(candidate);
      dataUrlFor.current = { file: candidate, url };
      const found = await api.listImportSheets(url);
      if (dataUrlFor.current?.file !== candidate) return; // superseded by a newer pick
      setSheets(found.sheets);
      setSelectedSheet(defaultSheet(found.sheets));
    } catch {
      if (dataUrlFor.current?.file === candidate) setSheets(null);
    } finally {
      setSheetsLoading(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    pick(event.dataTransfer.files?.[0] ?? null);
  };

  const onDrag = (event: DragEvent, entering: boolean) => {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current + (entering ? 1 : -1));
    setDragging(dragDepth.current > 0);
  };

  const upload = async () => {
    if (!file || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const dataUrl =
        dataUrlFor.current?.file === file ? dataUrlFor.current.url : await readAsDataUrl(file);
      const sheet = sheets && sheets.length > 1 ? (selectedSheet ?? undefined) : undefined;
      const imported = await api.importCustomers(dataUrl, sheet);
      setResult(imported);
      onImported?.(imported);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed — try again.');
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setSheets(null);
    setSelectedSheet(null);
    dataUrlFor.current = null;
    if (inputRef.current) inputRef.current.value = '';
  };

  const downloadTemplate = async (kind: 'xlsx' | 'csv') => {
    setDownloading(kind);
    setError(null);
    try {
      if (kind === 'csv') {
        saveBlob(new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' }), 'Customers (fill this).csv');
      } else {
        const blob = await api.download('/api/export/customers-template.xlsx');
        saveBlob(blob, 'Customers (fill this).xlsx');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Template download failed.');
    } finally {
      setDownloading(null);
    }
  };

  const summary = result
    ? `${plural(result.inserted.cars, 'new car', 'new cars')} added (${plural(result.inserted.customers, 'new customer', 'new customers')}), ${plural(result.updated, 'row', 'rows')} updated. ${result.count} cars on file now.${result.sheet ? ` From sheet "${result.sheet}".` : ''}`
    : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Bulk upload customers"
      footer={
        result ? (
          <div className="flex gap-2.5">
            <Button variant="secondary" className="flex-1" onClick={reset}>
              Upload another
            </Button>
            <Button className="flex-1" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <div className="flex gap-2.5">
            <Button variant="secondary" className="flex-1" onClick={onClose} disabled={uploading}>
              Cancel
            </Button>
            <Button
              className="flex-1"
              onClick={() => void upload()}
              loading={uploading}
              disabled={!file || sheetsLoading || (Boolean(sheets && sheets.length > 1) && !selectedSheet)}
              data-testid="bulk-upload-submit"
            >
              Upload customers
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-[#4a5468]">
          Bring in the whole customer book at once — Excel (.xlsx) or CSV, one row per car. Cars already on file are
          updated, never duplicated, so it is safe to upload the same list twice.
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={downloading === 'xlsx'}
            data-testid="bulk-template-xlsx"
            onClick={() => void downloadTemplate('xlsx')}
          >
            <Download size={14} strokeWidth={2.2} /> Excel template
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={downloading === 'csv'}
            data-testid="bulk-template-csv"
            onClick={() => void downloadTemplate('csv')}
          >
            <Download size={14} strokeWidth={2.2} /> CSV template
          </Button>
        </div>

        <div
          onDragEnter={(event) => onDrag(event, true)}
          onDragLeave={(event) => onDrag(event, false)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDrop}
          className={`rounded-[1.4rem] border-2 border-dashed px-4 py-6 text-center transition-colors duration-200 ${
            dragging ? 'border-teal-700 bg-teal-50' : 'border-[rgba(11,18,32,0.16)] bg-white'
          }`}
        >
          <input
            ref={inputRef}
            id="bulk-upload-file"
            type="file"
            accept=".xlsx,.csv,.tsv"
            data-testid="bulk-upload-file"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => pick(event.target.files?.[0] ?? null)}
          />
          <label htmlFor="bulk-upload-file" className="block cursor-pointer">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[rgba(11,18,32,0.05)] text-[#0b1220]">
              <Upload size={22} strokeWidth={1.9} />
            </span>
            <span className="mt-3 block max-w-full truncate text-[15px] font-bold text-[#0b1220]">
              {file ? file.name : 'Choose a file, or drop it here'}
            </span>
            <span className="mt-1 block text-[12px] text-[#4a5468]">
              {file ? `${fileSize(file.size)} · tap to choose a different file` : `.xlsx or .csv, up to ${fileSize(MAX_BYTES)}`}
            </span>
          </label>
        </div>

        {sheetsLoading ? (
          <p className="text-[12px] text-[#4a5468]" role="status">
            Checking which sheets this file has…
          </p>
        ) : sheets && sheets.length > 1 ? (
          <div>
            <label className="label" htmlFor="bulk-upload-sheet">
              Sheet to import
            </label>
            <select
              id="bulk-upload-sheet"
              data-testid="bulk-sheet-select"
              className="input"
              value={selectedSheet ?? ''}
              disabled={uploading}
              onChange={(event) => setSelectedSheet(event.target.value)}
            >
              {sheets.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} — {SHEET_KIND_LABEL[s.kind]} · {s.rows} rows
                </option>
              ))}
            </select>
            <p className="mt-1 text-[12px] leading-relaxed text-[#4a5468]">Only this sheet's rows will be uploaded.</p>
          </div>
        ) : null}

        <p className="text-[12px] leading-relaxed text-[#4a5468]">
          Columns: <span className="font-semibold text-[#0b1220]">Name, Phone, Car Number, Parking/Flat, Package (1–4), Notes, Car Model</span>.
          Repeat the same name and phone on every row for a customer with more than one car. A list with just
          Phone and Flat Number also works — names can be added later.
        </p>

        {error ? (
          <Alert tone="error" title="Upload didn't go through">
            <p>{error}</p>
          </Alert>
        ) : null}

        {result ? (
          <div className="space-y-3">
            <Alert tone="success" title="Upload complete">
              <p role="status">{summary}</p>
            </Alert>

            {result.skipped.length > 0 ? (
              <Alert tone="warning" title={`${plural(result.skipped.length, 'row was', 'rows were')} skipped`}>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {result.skipped.slice(0, 20).map((skip, index) => (
                    <li key={index}>
                      Row {skip.row}: {skip.reason}
                    </li>
                  ))}
                </ul>
                {result.skipped.length > 20 ? (
                  <p className="mt-1">…and {result.skipped.length - 20} more. Fix the sheet and upload it again.</p>
                ) : null}
              </Alert>
            ) : null}

            {result.warnings && result.warnings.length > 0 ? (
              <Alert tone="info" title="Imported, but check these rows">
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {result.warnings.slice(0, 20).map((warn, index) => (
                    <li key={index}>
                      Row {warn.row}: {warn.text}
                    </li>
                  ))}
                </ul>
                {result.warnings.length > 20 ? <p className="mt-1">…and {result.warnings.length - 20} more.</p> : null}
              </Alert>
            ) : null}
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
