import { Router } from 'express';
import JSZip from 'jszip';
import db from '../db.js';
import { isValidPhone, normalizePhone } from '../util.js';

const router = Router();

/* ---------- tiny xlsx reader (inline strings + shared strings) ---------- */

function colNumber(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    if (ch >= 'A' && ch <= 'Z') n = n * 26 + (ch.charCodeAt(0) - 64);
    else if (ch >= 'a' && ch <= 'z') n = n * 26 + (ch.charCodeAt(0) - 96);
    else break;
  }
  return n;
}

interface CellRef {
  ref: string;
  text: string;
}

function splitTagged(xml: string, tag: RegExp): string[] {
  return xml.match(tag) ?? [];
}

async function readXlsx(buffer: Buffer): Promise<string[][][]> {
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

  const sheets: string[][][] = [];
  for (const sheetTag of splitTagged(workbookXml, /<sheet\b[^>]*\/?>(?:<\/sheet>)?/g)) {
    const name = /name="([^"]+)"/.exec(sheetTag)?.[1] ?? `sheet${sheets.length + 1}`;
    void name;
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
      for (const cXml of splitTagged(rowXml, /<c\b[^>]*>[\s\S]*?<\/c>|<c\b[^>]*\/>/g)) {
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
    sheets.push(grid);
  }
  return sheets;
}

function readCsv(text: string): string[][] {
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
  return rows;
}

type CellGrid = string[][];

function findHeader(grid: CellGrid): number {
  for (let i = 0; i < Math.min(grid.length, 30); i++) {
    const joined = grid[i].join(' ').toLowerCase();
    if (/parking|flat|bay/.test(joined) && /car/.test(joined)) return i;
  }
  return 0;
}

function mapColumns(header: string[]): Record<string, number> {
  const find = (...words: string[]): number => {
    for (let i = 0; i < header.length; i++) {
      const h = header[i].toLowerCase();
      if (words.some((w) => h.includes(w))) return i;
    }
    return -1;
  };
  return {
    bay: find('parking', 'flat', 'bay'),
    car: find('car number', 'car no', 'number plate', 'plate', 'car'),
    name: find('owner', 'client', 'customer'),
    phone: find('phone', 'mobile', 'contact', 'whatsapp'),
    pkg: find('package'),
    time: find('time', 'slot'),
    notes: find('note', 'remark', 'model'),
  };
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

/* ----------------------- the import itself ----------------------- */

interface ImportSkip {
  row: number;
  reason: string;
}

/**
 * POST /api/import/customers — { file: dataURL } (xlsx or csv export from any
 * spreadsheet). One row per car; repeat parking/name/phone/package for every
 * car of the same customer. Cars already on file keep their id; their bay,
 * name, phone and package get topped up. Everything is reported back so the
 * owner can fix the sheet and re-run.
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
    if (allSheets.every((sheet) => sheet.length === 0)) {
      return res.status(400).json({ error: 'The sheet is empty — check the saved file.' });
    }
    // The widest sheet wins: template files have a rules banner in the middle.
    const grid = allSheets.slice().sort((a, b) => b[0]?.length - a[0]?.length || b.length - a.length)[0];

    const headerRow = findHeader(grid);
    const cols = mapColumns(grid[headerRow] ?? []);
    if (cols.car < 0) {
      return res.status(400).json({ error: 'Could not find a "Car Number" column in the sheet.' });
    }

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
    let carsCreated = 0;
    let rowsUpdated = 0;
    let customersCreated = 0;
    const ownerSeen = new Set<string>(); // distinct people met so far

    // The database keeps one row per car — grouping by (phone, name) happens
    // when the book is DISPLAYED (ledger, exports), never in the data.
    for (let i = headerRow + 1; i < grid.length; i++) {
      const cells = grid[i];
      const val = (idx: number) => (idx >= 0 ? String(cells[idx] ?? '').trim() : '');
      const carNumber = val(cols.car).toUpperCase();
      if (!carNumber) continue; // blank or banner rows
      if (/^(parking|car number)/i.test(carNumber)) continue; // repeated header

      const bay = val(cols.bay) || null;
      const name = val(cols.name) || null;
      const phoneRaw = val(cols.phone);
      const pkgRaw = val(cols.pkg);
      let pkg: number | null = null;
      if (pkgRaw) {
        pkg = parsePackage(pkgRaw);
        if (pkg === null) {
          skipped.push({ row: i + 1, reason: `Package "${pkgRaw}" is not one of 1–4.` });
          continue;
        }
      }
      const time = val(cols.time);
      const notes = [time ? `Time: ${time}` : '', val(cols.notes)].filter(Boolean).join(' | ') || null;
      let phone = '';
      if (phoneRaw) {
        phone = normalizePhone(phoneRaw, dial);
        if (!isValidPhone(phone)) {
          skipped.push({ row: i + 1, reason: `Phone "${phoneRaw}" does not look right.` });
          continue;
        }
      }

      const pkgInfo = pkg !== null ? packageFor(pkg) : null;
      const packageName = pkgInfo ? pkgInfo.name : null;

      const existingCar = db
        .prepare(`SELECT id FROM customers WHERE UPPER(car_number) = ?`)
        .get(carNumber) as { id: number } | undefined;
      const carExisted = Boolean(existingCar);
      const customerId = existingCar?.id ?? null;

      if (existingCar && !(name && phone)) {
        // Fill-in only: update what the sheet says about the car already on file.
        db.prepare(
          `UPDATE customers SET
             bay = COALESCE(?, bay),
             notes = CASE WHEN ? THEN ? ELSE notes END,
             updated_at = datetime('now')
           WHERE id = ?`,
        ).run(bay, notes, notes, existingCar.id);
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
        if (bay) sets.push('bay = ?'), params.push(bay);
        if (name) sets.push(`name = ?`), params.push(name);
        if (phone) sets.push('phone = ?'), params.push(phone);
        if (notes) {
          sets.push(`notes = CASE WHEN notes IS NULL OR notes = '' THEN ? ELSE notes || ? END`);
          params.push(notes, ` | ${notes}`);
        }
        if (pkgInfo) {
          sets.push('package_id = ?', 'package_name = ?', 'package_cleans = ?');
          params.push(pkgInfo.id, pkgInfo.name, pkgInfo.cleans);
        }
        params.push(customerId);
        db.prepare(`UPDATE customers SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...params);
        rowsUpdated++;
        continue;
      }

      // A brand-new car row: needs at least a phone to be reachable.
      if (!phone || !name) {
        skipped.push({ row: i + 1, reason: 'New car without owner name and phone — add both.' });
        continue;
      }
      const info = db
        .prepare(
          `INSERT INTO customers (name, phone, car_number, bay, whatsapp_opt_in, notes, package_name, package_cleans, package_id)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(name, phone, carNumber, bay, notes, packageName, pkgInfo ? pkgInfo.cleans : null, pkgInfo ? pkgInfo.id : null);
      carsCreated++;
      const key = `${phone.replace(/\D/g, '').slice(-10)}|${name.toLowerCase()}`;
      if (!ownerSeen.has(key)) {
        ownerSeen.add(key);
        customersCreated++;
      }
    }

    res.json({
      inserted: { customers: customersCreated, cars: carsCreated },
      updated: rowsUpdated,
      skipped,
      count: (db.prepare(`SELECT COUNT(*) AS n FROM customers`).get() as { n: number }).n,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
