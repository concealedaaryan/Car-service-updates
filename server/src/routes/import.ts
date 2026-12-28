import { Router } from 'express';
import JSZip from 'jszip';
import db from '../db.js';
import { isValidPhone, normalizePhone } from '../util.js';

const router = Router();

/* ---------- tiny xlsx reader (inline strings + shared strings + merges) ---------- */

function colNumber(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    if (ch >= 'A' && ch <= 'Z') n = n * 26 + (ch.charCodeAt(0) - 64);
    else if (ch >= 'a' && ch <= 'z') n = n * 26 + (ch.charCodeAt(0) - 96);
    else break;
  }
  return n;
}

function rowNumber(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    if (ch >= '0' && ch <= '9') n = n * 10 + (ch.charCodeAt(0) - 48);
    else break;
  }
  return n;
}

/** A merged range, 0-based and inclusive on both ends. */
interface MergeRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

interface SheetParse {
  /** The tab's name in the workbook ("Sheet5", "Aug 2026"…); CSVs get "Sheet1". */
  name: string;
  grid: string[][];
  merges: MergeRange[];
}

interface CellRef {
  ref: string;
  text: string;
}

function splitTagged(xml: string, tag: RegExp): string[] {
  return xml.match(tag) ?? [];
}

async function readXlsx(buffer: Buffer): Promise<SheetParse[]> {
  const zip = await JSZip.loadAsync(buffer);
  const shared: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const xml = await sharedFile.async('string');
    for (const si of splitTagged(xml, /<si[\s\S]*?<\/si>/g)) {
      let text = '';
      for (const t of splitTagged(si, /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) {
        text += t.replace(/<t(?:\s[^>]*)?>/, '').replace(/<\/t>/, '');
      }
      shared.push(text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&'));
    }
  }

  const workbookXml = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  const relsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
  const relTarget = new Map<string, string>();
  for (const rel of splitTagged(relsXml, /<Relationship\s[^>]*\/>/g)) {
    const id = /Id="([^"]+)"/.exec(rel)?.[1];
    const target = /Target="([^"]+)"/.exec(rel)?.[1];
    if (id && target) relTarget.set(id, target);
  }

  const sheets: SheetParse[] = [];
  for (const sheetTag of splitTagged(workbookXml, /<sheet\b[^>]*\/?>(?:<\/sheet>)?/g)) {
    const name = /name="([^"]+)"/.exec(sheetTag)?.[1] ?? `sheet${sheets.length + 1}`;
    const rid = /r:id="([^"]+)"/.exec(sheetTag)?.[1];
    const target = rid ? relTarget.get(rid) : undefined;
    if (!target) continue;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^xl\//, '')}`;
    const sheetFile = zip.file(path);
    if (!sheetFile) continue;
    const xml = await sheetFile.async('string');
    const grid: string[][] = [];
    for (const rowXml of splitTagged(xml, /<row[^>]*>[\s\S]*?<\/row>|<row[^>]*\/>/g)) {
      const cells: (string | null)[] = [];
      for (const cXml of splitTagged(rowXml, /<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g)) {
        const ref = / r="([A-Z]+)\d+"/.exec(cXml)?.[1] ?? '';
        const col = colNumber(ref || String(cells.length + 1));
        const t = / t="([^"]+)"/.exec(cXml)?.[1] ?? '';
        let text = '';
        if (t === 'inlineStr') {
          text = cXml.replace(/<is>/, '').replace(/<\/is>/, '');
          for (const part of splitTagged(text, /<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g)) {
            text = part
              .replace(/<t(?:\s[^>]*)?>/, '')
              .replace(/<\/t>/, '')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'")
              .replace(/&amp;/g, '&');
          }
        } else {
          const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(cXml);
          const raw = vMatch?.[1]?.trim() ?? '';
          if (t === 's') text = shared[Number(raw)] ?? '';
          else if (t === 'b') text = raw === '1' ? 'TRUE' : 'FALSE';
          else text = raw;
        }
        while (cells.length < col) cells.push(null);
        cells[col - 1] = text.trim();
      }
      grid.push(cells.map((c) => c ?? ''));
    }
    // The studio's book is built from merged tiles — a client's name sits in
    // one cell that spills over all of their rows. Remember every range so it
    // can be filled down later.
    const merges: MergeRange[] = [];
    for (const mergeXml of splitTagged(xml, /<mergeCell\b[^>]*\/>/g)) {
      const ref = /ref="([A-Za-z]+\d+):([A-Za-z]+\d+)"/.exec(mergeXml)?.slice(1);
      if (!ref) continue;
      const [from, to] = ref;
      const c1 = colNumber(from.replace(/\d+/g, ''));
      const r1 = rowNumber(from.replace(/[A-Za-z]/g, ''));
      const c2 = colNumber(to.replace(/\d+/g, ''));
      const r2 = rowNumber(to.replace(/[A-Za-z]/g, ''));
      if (r1 && c1 && r2 && c2) {
        merges.push({ r1: Math.min(r1, r2) - 1, c1: Math.min(c1, c2) - 1, r2: Math.max(r1, r2) - 1, c2: Math.max(c1, c2) - 1 });
      }
    }
    sheets.push({ grid, merges, name });
  }
  return sheets;
}

function readCsv(text: string): SheetParse {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',' || ch === '\t') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return { grid: rows, merges: [], name: 'Sheet1' };
}

interface ColumnMap {
  bay: number;
  car: number;
  name: number;
  phone: number;
  pkg: number;
  time: number;
  notes: number;
  carModel: number;
  svc: number;
}

function findHeader(grid: string[][]): number {
  for (let i = 0; i < Math.min(grid.length, 30); i++) {
    const joined = grid[i].join(' ').toLowerCase();
    // The book always has a flat/parking column; a car or phone column sits
    // next to it. (The phone-number book has no car column at all yet.)
    if (/parking|flat|bay|basement/.test(joined) && /car|phone|mobile|customer number/.test(joined)) return i;
    // A plain customer list ("Name, Phone, Car Number…") has no flat column
    // at all — its header row is the one pairing a name with a phone column.
    if (/name/.test(joined) && /phone|mobile|contact|whatsapp/.test(joined)) return i;
    if (/car|registration|plate|vehicle/.test(joined) && /phone|mobile|contact|whatsapp/.test(joined)) return i;
  }
  return 0;
}

function mapColumns(header: string[]): ColumnMap {
  const find = (...words: string[]): number => {
    for (let i = 0; i < header.length; i++) {
      const h = header[i].toLowerCase();
      if (words.some((w) => h.includes(w))) return i;
    }
    return -1;
  };
  // "Customer Number" is how a phone list labels the phone column — claim it
  // for the phone before the name finder takes every "customer…" header.
  const phone = find('phone', 'mobile', 'contact', 'whatsapp', 'customer number', 'customer phone', 'customer mobile');
  const findName = (): number => {
    for (let i = 0; i < header.length; i++) {
      if (i === phone) continue;
      const h = header[i].toLowerCase();
      if (['owner', 'client', 'customer', 'name'].some((w) => h.includes(w))) return i;
    }
    return -1;
  };
  return {
    bay: find('parking', 'flat', 'bay', 'basement'),
    // The book calls it "registration number"; the template says "Car Number";
    // a plain customer list may say "Name" instead of "Owner Name". The book
    // also misspells it "Registartion" on some sheets — that counts too.
    car: find('registration', 'registartion', 'regn', 'car number', 'car no', 'vehicle number', 'vehicle no', 'reg no', 'number plate', 'plate', 'car'),
    name: findName(),
    phone,
    pkg: find('package'),
    time: find('time', 'slot'),
    notes: find('note', 'remark', 'model', 'mode'),
    // The book writes the car's model in a column of its own — it belongs on
    // the car, not in the notes.
    carModel: find('car mode', 'car model', 'vehicle model', 'model'),
    svc: find('service done', 'service'),
  };
}

type SheetKind = 'cars' | 'plate-less' | 'phone-flat';

interface SheetCandidate {
  sheet: SheetParse;
  headerRow: number;
  cols: ColumnMap;
  score: number;
  kind: SheetKind;
}

/**
 * The best header row in one sheet: the row whose columns map to the most
 * known fields and could actually file (a car column, or a phone with a
 * name/flat beside it). A phone column that is also the name/flat/car column
 * — a title banner mentioning phones and names in one cell — never counts.
 */
function evaluateSheet(sheet: SheetParse): SheetCandidate | null {
  let best: SheetCandidate | null = null;
  for (let i = 0; i < Math.min(sheet.grid.length, 30); i++) {
    const cols = mapColumns(sheet.grid[i] ?? []);
    if (cols.phone >= 0 && (cols.phone === cols.name || cols.phone === cols.bay || cols.phone === cols.car)) continue;
    const flatOnlyCand = cols.car < 0 && cols.phone >= 0 && (cols.name >= 0 || cols.bay >= 0);
    if (cols.car < 0 && !flatOnlyCand) continue;
    const mapped = new Set(
      [cols.bay, cols.car, cols.name, cols.phone, cols.pkg, cols.time, cols.notes, cols.carModel, cols.svc].filter(
        (v) => v >= 0,
      ),
    );
    const score = mapped.size * 10 + (cols.car >= 0 ? 15 : 0) + (cols.phone >= 0 ? 10 : 0) + (cols.name >= 0 ? 5 : 0);
    const kind: SheetKind = cols.car >= 0 ? 'cars' : cols.name >= 0 ? 'plate-less' : 'phone-flat';
    if (!best || score > best.score) best = { sheet, headerRow: i, cols, score, kind };
  }
  return best;
}

/** The most usable sheet in the workbook; ties go to the widest, then longest. */
function bestSheetCandidate(sheets: SheetParse[]): SheetCandidate | null {
  let best: SheetCandidate | null = null;
  for (const sheet of sheets) {
    const candidate = evaluateSheet(sheet);
    if (!candidate) continue;
    if (!best || candidate.score > best.score) {
      best = candidate;
      continue;
    }
    if (candidate.score === best.score) {
      const width = (s: SheetParse) => s.grid[0]?.length ?? 0;
      if (width(candidate.sheet) > width(best.sheet)) best = candidate;
      else if (width(candidate.sheet) === width(best.sheet) && candidate.sheet.grid.length > best.sheet.grid.length) {
        best = candidate;
      }
    }
  }
  return best;
}

/**
 * Merged tiles carry their value into every cell they span, so a whole block
 * reads the client's name/flat/phone from its top row. Two rules keep the
 * book honest: the plate column is never filled down (one plate is one car —
 * continuation rows stay blank and skip), and typed values never get
 * overwritten.
 */
function applyMerges(grid: string[][], merges: MergeRange[], plateCol: number): void {
  for (const m of merges) {
    const anchor = grid[m.r1]?.[m.c1];
    if (anchor === undefined || anchor === '') continue;
    for (let r = m.r1; r <= m.r2; r++) {
      const row = grid[r];
      if (!row) continue;
      for (let c = m.c1; c <= m.c2; c++) {
        if (c === plateCol && !(r === m.r1 && c === m.c1)) continue;
        if ((row[c] ?? '') === '') row[c] = anchor;
      }
    }
  }
}

/**
 * Some books split the registration across two cells ("HR98C | 6293"). The
 * partner is the column right after the plate column when its header is a
 * continuation of the same column (same text via a merge, blank, or more
 * registration wording).
 */
function platePartner(header: string[], cols: ColumnMap, carHeaderText: string): number {
  const next = cols.car + 1;
  const mapped = new Set<number>();
  for (const key of ['bay', 'name', 'phone', 'pkg', 'time', 'notes', 'carModel', 'svc'] as const) {
    const idx = cols[key];
    if (idx !== next) mapped.add(idx);
  }
  if (mapped.has(next)) return -1;
  const text = (header[next] ?? '').trim();
  if (!text) return next;
  const low = text.toLowerCase();
  if (low === carHeaderText.toLowerCase()) return next;
  if (/registr|regn|plate|car\s*no|number\s*plate/.test(low)) return next;
  return -1;
}

function parsePackage(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const label = /package\s*#?\s*(\d)/.exec(s)?.[1];
  if (label) return Number(label);
  const n = Number(s);
  if (Number.isInteger(n) && n >= 1 && n <= 4) return n;
  return null;
}

/**
 * The phone-number book types timing rules inside the name tile —
 * "Mukul Kumar ( Before 7:30am )", "Sidhant Dua BY 10 A.M. ON CALL",
 * "Mr Pankaj Mehta Mon Wed Sat". The rule moves to the notes; the name
 * stays a name.
 */
function splitSchedule(raw: string): { name: string; notes: string } {
  let name = raw.replace(/\s+/g, ' ').trim();
  const found: string[] = [];
  name = name.replace(/\(([^)]*)\)/g, (_m: string, inner: string) => {
    const t = inner.trim();
    if (t) found.push(t);
    return ' ';
  });
  const tails = [
    /\b(?:BEFORE|BY)\s+[\d.:\s]*\d[\d:.]*\s*(?:A\.?M\.?|P\.?M\.?)?[\s,A-Z.]*$/i,
    /\b(?:MON|TUE|WED|THU|FRI|SAT|SUN)[A-Z]*\b[\s\S]*$/i,
  ];
  for (const re of tails) {
    const m = re.exec(name);
    if (m) {
      const t = m[0].trim();
      if (t) found.push(t);
      name = name.slice(0, m.index);
    }
  }
  return { name: name.replace(/\s+/g, ' ').trim(), notes: found.join(' · ') };
}

/**
 * A flat typed inside the name when the flat cell is empty — "Triputi F242",
 * "Pradyot Ghate 1524A". Tower bays here are a letter and three digits
 * ("F242", "A103") or digits and a letter ("1524A", "618A").
 */
function bayFromName(name: string): { name: string; bay: string } | null {
  for (const re of [/\b([A-Z]\s?\d{3}\s?[A-Z]?)\b/, /\b(\d{1,4}\s?[A-Z])\b/]) {
    const m = re.exec(name);
    if (m) {
      const bay = m[1].replace(/\s+/g, '').toUpperCase().replace(/\.0$/, '');
      return { name: name.replace(m[1], ' ').replace(/\s+/g, ' ').trim(), bay };
    }
  }
  return null;
}

const normBay = (bay: string): string => bay.toUpperCase().replace(/\s+/g, '').replace(/\.0$/, '');

/* ----------------------- the import itself ----------------------- */

interface ImportSkip {
  row: number;
  reason: string;
}

interface ImportWarning {
  row: number;
  text: string;
}

/** One car, read during the first sweep of the sheet. */
interface CarBlock {
  row: number;
  plate: string;
  bay: string;
  name: string;
  phone: string;
  pkg: string;
  time: string;
  notes: string;
  carModel: string;
  labels: string[];
}

/**
 * POST /api/import/customers — { file: dataURL, sheet?: tab name } (xlsx or
 * csv export from any spreadsheet); { file, dryRun: true } only lists the
 * workbook's sheets so the uploader can pick one. One row per car; repeat
 * parking/name/phone/package for every
 * car of the same customer. Cars already on file keep their id; their bay,
 * name, phone and package get topped up. Everything is reported back so the
 * owner can fix the sheet and re-run.
 *
 * The studio book also goes straight in: client name/flat/phone tiles merged
 * over their rows, the registration split into two cells ("HR98C | 6293"),
 * the free-form "service done" rows (WWW / Interior / Foam wash / anything)
 * below a plate become that car's service list, and blocks whose owner is
 * typed only on the top row fill down.
 */
router.post('/customers', async (req, res, next) => {
  try {
    const file = typeof (req.body ?? {}).file === 'string' ? String(req.body.file) : '';
    if (!file) return res.status(400).json({ error: 'Attach the Excel or CSV file first.' });
    const comma = file.indexOf(',');
    const b64 = comma >= 0 ? file.slice(comma + 1) : file;
    let buffer: Buffer;
    try {
      buffer = Buffer.from(b64, 'base64');
    } catch {
      buffer = Buffer.alloc(0);
    }
    if (buffer.length === 0) return res.status(400).json({ error: 'That file could not be read.' });

    const isXlsx = buffer.subarray(0, 2).toString('latin1') === 'PK';
    const allSheets = isXlsx ? await readXlsx(buffer) : [readCsv(buffer.toString('utf8'))];
    if (allSheets.every((sheet) => sheet.grid.length === 0)) {
      return res.status(400).json({ error: 'The sheet is empty — check the saved file.' });
    }

    // A dry run only lists the workbook's sheets (with the kind of customer
    // list each one looks like), so the uploader can pick one — a log book
    // holds months of monthly sheets beside the one list that should file.
    if (req.body?.dryRun === true) {
      return res.json({
        sheets: allSheets
          .filter((s) => s.grid.length > 0)
          .map((s) => {
            const candidate = evaluateSheet(s);
            return {
              name: s.name,
              rows: s.grid.length,
              kind: candidate ? candidate.kind : 'unrecognized',
              headerRow: candidate ? candidate.headerRow + 1 : null,
            };
          }),
      });
    }

    // Which sheet files? The one the uploader picked by name; otherwise the
    // most usable sheet in the book (the widest sheet used to win, which is
    // how a monthly grid with 31 day columns hid the phone list).
    const requestedSheet = typeof req.body?.sheet === 'string' ? req.body.sheet.trim() : '';
    let sheet: SheetParse;
    let headerRow: number;
    let cols: ColumnMap;
    if (requestedSheet) {
      const found = allSheets.find((s) => s.name.toLowerCase() === requestedSheet.toLowerCase());
      if (!found) return res.status(400).json({ error: `Sheet "${requestedSheet}" is not in this file.` });
      sheet = found;
      headerRow = findHeader(sheet.grid);
      cols = mapColumns(sheet.grid[headerRow] ?? []);
    } else {
      const best = bestSheetCandidate(allSheets);
      if (best) {
        sheet = best.sheet;
        headerRow = best.headerRow;
        cols = best.cols;
      } else {
        // Nothing usable anywhere — fall back to the widest sheet so the
        // error below names the same missing column as before.
        sheet = allSheets
          .slice()
          .sort((a, b) => (b.grid[0]?.length ?? 0) - (a.grid[0]?.length ?? 0) || b.grid.length - a.grid.length)[0];
        headerRow = findHeader(sheet.grid);
        cols = mapColumns(sheet.grid[headerRow] ?? []);
      }
    }
    const grid = sheet.grid;
    // A book can start as flat + phone only — plates get typed later. When
    // there is no car column but phones exist with a name or a flat, the rows
    // file as plate-less customers instead of erroring. A bare phone + flat
    // list (no name column at all) files too: phone + flat is the match key,
    // and the name gets typed in later.
    const flatOnly = cols.car < 0 && cols.phone >= 0 && (cols.name >= 0 || cols.bay >= 0);
    if (cols.car < 0 && !flatOnly) {
      return res.status(400).json({
        error:
          'Could not find a "Car Number" column in the sheet. Use the template columns — Name, Phone, Car Number, Parking/Flat, Package (1–4), Notes, Car Model — or a Name + Phone list, or a bare Phone + Flat list, with no plate column.',
      });
    }
    applyMerges(grid, sheet.merges, flatOnly ? -1 : cols.car);

    if (flatOnly) {
      const dial = process.env.DEFAULT_DIAL_CODE ?? '91';
      const skipped: ImportSkip[] = [];
      const warnings: ImportWarning[] = [];
      let carsCreated = 0;
      let rowsUpdated = 0;
      let customersCreated = 0;
      const ownerSeen = new Set<string>();

      // One person = one name tile. The tile's first row with a phone is the
      // record; the rows below it are the tile's padding. A flat cell can
      // carry several bays ("B224 , B2104") — one row each.
      interface FlatRecord {
        row: number;
        name: string;
        notes: string;
        phone: string;
        bay: string;
      }
      const records: FlatRecord[] = [];
      let carriedName = '';
      let carriedNotes = '';
      let curPhone = '';
      let curBays = '';

      for (let i = headerRow + 1; i < grid.length; i++) {
        const cells = grid[i];
        const val = (idx: number) => (idx >= 0 ? String(cells[idx] ?? '').trim() : '');

        const rawName = val(cols.name);
        if (rawName) {
          const parsed = splitSchedule(rawName);
          // A fresh name starts a new tile — reset the tile context so the
          // previous person's phone/flat never carries into theirs.
          const incoming = parsed.name || carriedName;
          if (incoming.replace(/\s+/g, ' ').toLowerCase() !== carriedName.replace(/\s+/g, ' ').toLowerCase()) {
            curPhone = '';
            curBays = '';
          }
          if (parsed.name) carriedName = parsed.name;
          carriedNotes = parsed.notes;
        }
        const phoneRaw = val(cols.phone);
        const phone = phoneRaw ? normalizePhone(phoneRaw, dial) : '';
        const bayRaw = val(cols.bay);
        if (!phone && !bayRaw && !rawName) continue;

        const bays = bayRaw
          ? bayRaw
              .split(/[;,/]+/)
              .map((b) => b.replace(/\s+/g, ' ').trim().replace(/\.0$/, ''))
              .filter((b) => b && !/^flat\b/i.test(b))
          : [];
        const baysKey = bays.join('|');
        // A tile's padding rows (merged name and flat, no phone of their own)
        // never file again — the tile's first row, the one holding the phone,
        // already made the record.
        if (!phone && curPhone) continue;
        // The same phone repeated on the same flat is a duplicate line.
        if (phone && phone === curPhone && (baysKey === curBays || bays.length === 0)) continue;

        if (bays.length === 0) {
          const fromName = carriedName ? bayFromName(carriedName) : null;
          if (fromName) carriedName = fromName.name;
          records.push({
            row: i,
            name: fromName ? fromName.name : carriedName,
            notes: carriedNotes,
            phone,
            bay: fromName ? fromName.bay : '',
          });
        } else {
          for (const bay of bays) {
            records.push({ row: i, name: carriedName, notes: carriedNotes, phone, bay });
          }
        }
        curPhone = phone;
        curBays = baysKey;
      }

      for (const rec of records) {
        const rowNo = rec.row + 1;
        if (rec.phone && !isValidPhone(rec.phone)) {
          skipped.push({ row: rowNo, reason: `Phone "${rec.phone}" does not look right.` });
          continue;
        }
        const notes = rec.notes || null;
        // Same person, same flat, seen again — matched by phone when the
        // sheet has one, by name when it does not.
        const existing = rec.phone
          ? (db
              .prepare(
                `SELECT id FROM customers WHERE phone = ? AND UPPER(REPLACE(IFNULL(bay,''),' ','')) = ?`,
              )
              .get(rec.phone, normBay(rec.bay)) as { id: number } | undefined)
          : rec.name
            ? (db
                .prepare(
                  `SELECT id FROM customers WHERE TRIM(car_number) = '' AND LOWER(name) = LOWER(?) AND UPPER(REPLACE(IFNULL(bay,''),' ','')) = ?`,
                )
                .get(rec.name, normBay(rec.bay)) as { id: number } | undefined)
            : undefined;
        if (existing) {
          // Same person, same flat, seen again — top up the name and notes.
          db.prepare(
            `UPDATE customers SET
               name = COALESCE(?, name),
               notes = CASE WHEN ? IS NULL OR ? = '' THEN notes ELSE CASE WHEN notes IS NULL OR notes = '' THEN ? ELSE notes || ' | ' || ? END END,
               updated_at = datetime('now')
             WHERE id = ?`,
          ).run(rec.name || null, notes, notes, notes, notes, existing.id);
          rowsUpdated++;
          continue;
        }
        // A row with neither name nor phone has nothing to file under. A
        // phone + flat row with no name yet files anyway — the name is typed
        // in later, and a repeat upload tops the same row up by phone + flat.
        if (!rec.name && !rec.phone) {
          skipped.push({ row: rowNo, reason: 'No owner name on this row — type it in the name tile.' });
          continue;
        }
        db.prepare(
          `INSERT INTO customers (name, phone, car_number, bay, whatsapp_opt_in, notes, package_name, package_cleans, package_id)
           VALUES (?, ?, '', ?, 1, ?, NULL, NULL, NULL)`,
        ).run(rec.name || null, rec.phone, rec.bay || null, notes);
        carsCreated++;
        if (!rec.name) {
          warnings.push({ row: rowNo, text: 'No customer name yet — add it so the floor can find this customer.' });
        }
        if (!rec.phone) {
          warnings.push({ row: rowNo, text: 'No phone number yet — add it so this customer can receive updates.' });
        }
        if (!rec.bay) {
          warnings.push({ row: rowNo, text: 'No flat number yet — add it so the floor can find this customer.' });
        }
        const key = `${rec.phone.replace(/\D/g, '').slice(-10)}|${rec.name.toLowerCase()}`;
        if (!ownerSeen.has(key)) {
          ownerSeen.add(key);
          customersCreated++;
        }
      }

      return res.json({
        inserted: { customers: customersCreated, cars: carsCreated },
        updated: rowsUpdated,
        skipped,
        warnings,
        sheet: sheet.name,
        count: (db.prepare(`SELECT COUNT(*) AS n FROM customers`).get() as { n: number }).n,
      });
    }

    const carHeaderText = String(grid[headerRow][cols.car] ?? '').trim();
    const partner = platePartner(grid[headerRow] ?? [], cols, carHeaderText);

    /* ---- first sweep: pick out the cars and their blocks ---- */

    const blocks: CarBlock[] = [];
    let current: CarBlock | null = null;
    // Block fill-down: bay/phone/package/time typed on the customer's first
    // row are reused by their next car rows below — until a FRESH client name
    // starts the next block, so one customer's detail never leaks into
    // another's.
    let carried = { bay: '', name: '', phone: '', pkg: '', time: '' };

    for (let i = headerRow + 1; i < grid.length; i++) {
      const cells = grid[i];
      const val = (idx: number) => (idx >= 0 ? String(cells[idx] ?? '').trim() : '');

      const firstPart = val(cols.car);
      const secondPart = partner >= 0 ? val(partner) : '';
      const plate =
        [firstPart, secondPart && secondPart.toLowerCase() !== firstPart.toLowerCase() ? secondPart : '']
          .filter(Boolean)
          .join(' ')
          .toUpperCase() || '';
      const isHeaderText =
        !plate ||
        plate === carHeaderText.toUpperCase() ||
        /^(parking|car number|car no|registration|regn)\b/i.test(plate);
      if (isHeaderText) {
        // Not a car — but its "service done" cell might describe the car above.
        const label = cols.svc >= 0 ? val(cols.svc) : '';
        if (current && label && label.toLowerCase() !== 'service done') current.labels.push(label);
        continue;
      }

      const freshName = val(cols.name);
      if (freshName) {
        // A fresh client names a new block — reset anything carried over.
        carried = { bay: '', name: freshName, phone: '', pkg: '', time: '' };
      }
      const take = (idx: number, key: 'bay' | 'phone' | 'pkg' | 'time'): string => {
        const raw = val(idx);
        if (raw) carried[key] = raw;
        return raw || carried[key];
      };

      current = {
        row: i,
        plate,
        bay: take(cols.bay, 'bay'),
        name: freshName || carried.name,
        phone: take(cols.phone, 'phone'),
        pkg: take(cols.pkg, 'pkg'),
        time: take(cols.time, 'time'),
        notes: val(cols.notes),
        carModel: val(cols.carModel),
        labels: [],
      };
      const label = cols.svc >= 0 ? val(cols.svc) : '';
      if (label && label.toLowerCase() !== 'service done') current.labels.push(label);
      blocks.push(current);
    }

    /* ---- second sweep: file each car, exactly as before ---- */

    const dial = process.env.DEFAULT_DIAL_CODE ?? '91';
    const pkgRows = db
      .prepare(`SELECT id, sort, label, name, waterless_limit AS w, interior_limit AS i, foam_limit AS f FROM packages`)
      .all() as { id: number; sort: number; label: string; name: string; w: number; i: number; f: number }[];
    const pkgBySort = new Map(pkgRows.map((p) => [p.sort, p]));
    const packageFor = (sort: number) =>
      pkgBySort.get(sort)
        ? {
            id: pkgBySort.get(sort)!.id,
            name: `${pkgBySort.get(sort)!.label} · ${pkgBySort.get(sort)!.name}`,
            cleans: pkgBySort.get(sort)!.w + pkgBySort.get(sort)!.i + pkgBySort.get(sort)!.f,
          }
        : null;

    const skipped: ImportSkip[] = [];
    const warnings: ImportWarning[] = [];
    let carsCreated = 0;
    let rowsUpdated = 0;
    let customersCreated = 0;
    const ownerSeen = new Set<string>(); // distinct people met so far

    // The database keeps one row per car — grouping by (phone, name) happens
    // when the book is DISPLAYED (ledger, exports), never in the data.
    for (const block of blocks) {
      const rowNo = block.row + 1;
      const carNumber = block.plate;

      const phoneRaw = block.phone;
      let phone = '';
      if (phoneRaw) {
        phone = normalizePhone(phoneRaw, dial);
        if (!isValidPhone(phone)) {
          skipped.push({ row: rowNo, reason: `Phone "${phoneRaw}" does not look right.` });
          continue;
        }
      }

      let pkg: number | null = null;
      let unrecognizedPkg = '';
      if (block.pkg) {
        pkg = parsePackage(block.pkg);
        if (pkg === null) {
          // A plain out-of-range number ("9", "Package 7") is a typo worth
          // stopping for. Free text is the old book's own plan wording
          // ("Sr. No. 4", "Quaterly Package") — the car still files, with no
          // package, and the wording rides along in the notes.
          if (/^\s*#?\d+\s*$/.test(block.pkg) || /package\s*#?\s*\d/i.test(block.pkg)) {
            skipped.push({ row: rowNo, reason: `Package "${block.pkg}" is not one of 1–4.` });
            continue;
          }
          unrecognizedPkg = block.pkg;
          warnings.push({
            row: rowNo,
            text: `Package "${block.pkg}" is not one of 1–4 — imported with no package.`,
          });
        }
      }
      const labelList = block.labels.join(', ');
      const notes =
        [
          block.time ? `Time: ${block.time}` : '',
          unrecognizedPkg ? `Package: ${unrecognizedPkg}` : '',
          labelList ? `Service done: ${labelList}` : '',
          block.notes,
        ]
          .filter(Boolean)
          .join(' | ') || null;

      const pkgInfo = pkg !== null ? packageFor(pkg) : null;
      const packageName = pkgInfo ? pkgInfo.name : null;
      const carModel = block.carModel.trim() || null;

      const existingCar = db
        .prepare(`SELECT id FROM customers WHERE UPPER(car_number) = ?`)
        .get(carNumber) as { id: number } | undefined;
      const carExisted = Boolean(existingCar);
      const customerId = existingCar?.id ?? null;

      if (existingCar && !(block.name && phone)) {
        // Fill-in only: update what the sheet says about the car already on file.
        db.prepare(
          `UPDATE customers SET
             bay = COALESCE(?, bay),
             notes = CASE WHEN ? THEN ? ELSE notes END,
             car_model = COALESCE(?, car_model),
             updated_at = datetime('now')
           WHERE id = ?`,
        ).run(block.bay || null, notes, notes, carModel, existingCar.id);
        if (pkgInfo) {
          db.prepare(`UPDATE customers SET package_id = ?, package_name = ?, package_cleans = ? WHERE id = ?`)
            .run(pkgInfo.id, pkgInfo.name, pkgInfo.cleans, existingCar.id);
        }
        rowsUpdated++;
        continue;
      }

      // The database keeps one row per car. A repeated owner only means the
      // next car belongs to the same person — each becomes its own row.
      if (customerId !== null) {
        const sets: string[] = [];
        const params: (string | number | null)[] = [];
        if (block.bay) sets.push('bay = ?'), params.push(block.bay);
        if (block.name) sets.push(`name = ?`), params.push(block.name);
        if (phone) sets.push('phone = ?'), params.push(phone);
        if (notes) {
          sets.push(`notes = CASE WHEN notes IS NULL OR notes = '' THEN ? ELSE notes || ? END`);
          params.push(notes, ` | ${notes}`);
        }
        if (pkgInfo) {
          sets.push('package_id = ?', 'package_name = ?', 'package_cleans = ?');
          params.push(pkgInfo.id, pkgInfo.name, pkgInfo.cleans);
        }
        if (carModel) {
          sets.push('car_model = ?');
          params.push(carModel);
        }
        params.push(customerId);
        db.prepare(`UPDATE customers SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...params);
        rowsUpdated++;
        continue;
      }

      // A brand-new car row: needs at least a name; the phone can wait.
      if (!block.name) {
        skipped.push({ row: rowNo, reason: 'New car without owner name — add it in the name tile.' });
        continue;
      }
      const info = db
        .prepare(
          `INSERT INTO customers (name, phone, car_number, car_model, bay, whatsapp_opt_in, notes, package_name, package_cleans, package_id)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(block.name, phone, carNumber, carModel, block.bay || null, notes, packageName, pkgInfo ? pkgInfo.cleans : null, pkgInfo ? pkgInfo.id : null);
      carsCreated++;
      void info;
      void carExisted;
      if (!phone) {
        warnings.push({
          row: rowNo,
          text: 'No phone number yet — add it so this customer can receive updates.',
        });
      }
      const key = `${phone.replace(/\D/g, '').slice(-10)}|${block.name.toLowerCase()}`;
      if (!ownerSeen.has(key)) {
        ownerSeen.add(key);
        customersCreated++;
      }
    }

    res.json({
      inserted: { customers: customersCreated, cars: carsCreated },
      updated: rowsUpdated,
      skipped,
      warnings,
      sheet: sheet.name,
      count: (db.prepare(`SELECT COUNT(*) AS n FROM customers`).get() as { n: number }).n,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
export { readXlsx };
