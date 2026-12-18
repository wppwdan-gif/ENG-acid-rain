import * as XLSX from 'xlsx';
import { SAMPLE_EXPORT_WORDS } from '../data/defaultWordbooks';
import type {
  ColumnMapping,
  ExtractedWords,
  ParsedWorkbookData,
  WordEntry,
} from '../types';
import { normalizeEnglish } from './matching';

const WORD_HEADER_HINTS = [
  'word',
  'english',
  'eng',
  'vocab',
  'vocabulary',
  'term',
  'expression',
  'spelling',
  '단어',
  '영어',
  '영단어',
  '어휘',
  '표현',
  '스펠링',
];

const MEANING_HEADER_HINTS = [
  'meaning',
  'mean',
  'korean',
  'kor',
  'kr',
  'definition',
  'def',
  'translation',
  'trans',
  'gloss',
  '뜻',
  '의미',
  '한글',
  '한국어',
  '해석',
  '번역',
  '풀이',
];

const INDEX_HEADER_HINTS = ['no', 'no.', 'num', 'number', 'id', '#', '번호', '순번', '연번', 'day', 'unit', '과'];

function stripExtension(fileName: string): string {
  return fileName.replace(/\.(xlsx|xls|csv|tsv|ods)$/i, '').trim() || '내 단어장';
}

function normalizeRows(rawRows: unknown[][]): string[][] {
  const cleaned = rawRows.map((row) =>
    (Array.isArray(row) ? row : []).map((cell) => {
      if (cell === null || cell === undefined) return '';
      return String(cell).replace(/\r\n?/g, '\n').trim();
    })
  );

  // Drop trailing completely empty rows
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].every((c) => c === '')) {
    cleaned.pop();
  }

  // Normalize max column width
  const maxCols = cleaned.reduce((max, row) => Math.max(max, row.length), 0);
  if (maxCols === 0) return [];
  return cleaned
    .filter((row) => row.some((cell) => cell !== ''))
    .map((row) => {
      if (row.length === maxCols) return row;
      return [...row, ...Array<string>(maxCols - row.length).fill('')];
    });
}

function readCsvWithEncodingFallback(buffer: ArrayBuffer): XLSX.WorkBook {
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const utf8Text = utf8Decoder.decode(buffer);

  // Korean Excel often exports CSV files using EUC-KR / CP949
  const hasReplacementChar = utf8Text.includes('\uFFFD');
  let text = utf8Text;
  if (hasReplacementChar) {
    try {
      const eucKrDecoder = new TextDecoder('euc-kr', { fatal: false });
      const decoded = eucKrDecoder.decode(buffer);
      if (!decoded.includes('\uFFFD') || decoded.split('\uFFFD').length < utf8Text.split('\uFFFD').length) {
        text = decoded;
      }
    } catch {
      // Keep utf-8 text if euc-kr decoder is unavailable
    }
  }

  // Strip UTF-8 BOM if present
  text = text.replace(/^\uFEFF/, '');
  return XLSX.read(text, { type: 'string', raw: false });
}

export async function parseWorkbookFile(file: File): Promise<ParsedWorkbookData> {
  const lower = file.name.toLowerCase();
  const isTextDelimited = lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt');
  const buffer = await file.arrayBuffer();

  let workbook: XLSX.WorkBook;
  try {
    workbook = isTextDelimited
      ? readCsvWithEncodingFallback(buffer)
      : XLSX.read(buffer, { type: 'array', raw: false });
  } catch {
    throw new Error('파일을 읽을 수 없습니다. 올바른 엑셀(.xlsx, .xls) 또는 CSV 파일인지 확인해 주세요.');
  }

  const sheets: Record<string, string[][]> = {};
  const sheetNames: string[] = [];

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const rows = normalizeRows(raw);
    if (rows.length > 0) {
      sheets[name] = rows;
      sheetNames.push(name);
    }
  }

  if (sheetNames.length === 0) {
    throw new Error('파일에 읽을 수 있는 단어 데이터가 없습니다.');
  }

  return {
    suggestedName: stripExtension(file.name),
    sourceFileName: file.name,
    sheets,
    sheetNames,
  };
}

export function parsePastedText(text: string): ParsedWorkbookData {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    throw new Error('붙여넣은 내용이 비어 있습니다.');
  }

  const hasTabs = lines.some((line) => line.includes('\t'));
  const rawRows = lines.map((line) => {
    if (hasTabs) {
      return line.split('\t').map((cell) => cell.trim());
    }
    // Split on first comma when user pastes "apple, 사과, 열매"
    const commaIdx = line.indexOf(',');
    if (commaIdx !== -1) {
      return [line.slice(0, commaIdx).trim(), line.slice(commaIdx + 1).trim()];
    }
    return [line.trim()];
  });

  const rows = normalizeRows(rawRows);
  if (rows.length === 0) {
    throw new Error('읽을 수 있는 단어 행이 없습니다.');
  }

  return {
    suggestedName: '붙여넣은 단어장',
    sheets: { '입력 데이터': rows },
    sheetNames: ['입력 데이터'],
  };
}

function matchesAnyHint(cell: string, hints: string[]): boolean {
  const cleaned = cell.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!cleaned) return false;
  return hints.some((hint) => {
    const h = hint.replace(/[\s_-]+/g, '');
    return cleaned === h || (h.length >= 2 && cleaned.includes(h) && cleaned.length <= 16);
  });
}

function isPureNumber(cell: string): boolean {
  return /^\d+([.)])?$/.test(cell.trim());
}

function latinRatio(cell: string): number {
  const letters = cell.replace(/[\s\d\-'".,!?()/]/g, '');
  if (!letters) return 0;
  const latin = (letters.match(/[A-Za-z]/g) ?? []).length;
  return latin / letters.length;
}

function hangulRatio(cell: string): number {
  const letters = cell.replace(/[\s\d\-'".,!?()/]/g, '');
  if (!letters) return 0;
  const hangul = (letters.match(/[가-힣ㄱ-ㅎㅏ-ㅣ]/g) ?? []).length;
  return hangul / letters.length;
}

export function detectDefaultMapping(sheetName: string, rows: string[][]): ColumnMapping {
  const colCount = rows[0]?.length ?? 1;
  const firstRow = rows[0] ?? [];

  let headerWordCol = -1;
  let headerMeaningCol = -1;
  let headerHits = 0;

  for (let c = 0; c < colCount; c++) {
    const cell = firstRow[c] ?? '';
    if (headerWordCol === -1 && matchesAnyHint(cell, WORD_HEADER_HINTS)) {
      headerWordCol = c;
      headerHits++;
    } else if (headerMeaningCol === -1 && matchesAnyHint(cell, MEANING_HEADER_HINTS)) {
      headerMeaningCol = c;
      headerHits++;
    } else if (matchesAnyHint(cell, INDEX_HEADER_HINTS)) {
      headerHits++;
    }
  }

  const hasHeader = rows.length > 1 && headerHits > 0;
  const sampleRows = rows.slice(hasHeader ? 1 : 0, Math.min(rows.length, 25));

  let wordCol = headerWordCol;
  let meaningCol = headerMeaningCol;

  if (wordCol === -1 || (meaningCol === -1 && colCount > 1)) {
    const colScores = Array.from({ length: colCount }, (_, c) => {
      let nonEmpty = 0;
      let latinSum = 0;
      let hangulSum = 0;
      let numCount = 0;
      for (const row of sampleRows) {
        const val = row[c] ?? '';
        if (!val) continue;
        nonEmpty++;
        latinSum += latinRatio(val);
        hangulSum += hangulRatio(val);
        if (isPureNumber(val)) numCount++;
      }
      if (nonEmpty === 0) return { c, latin: 0, hangul: 0, numeric: 1 };
      return {
        c,
        latin: latinSum / nonEmpty,
        hangul: hangulSum / nonEmpty,
        numeric: numCount / nonEmpty,
      };
    });

    if (wordCol === -1) {
      const bestLatin = [...colScores]
        .filter((s) => s.c !== meaningCol)
        .sort((a, b) => b.latin - b.numeric - (a.latin - a.numeric))[0];
      wordCol = bestLatin && bestLatin.latin > 0.2 ? bestLatin.c : 0;
    }

    if (meaningCol === -1 && colCount > 1) {
      const bestHangul = [...colScores]
        .filter((s) => s.c !== wordCol)
        .sort((a, b) => b.hangul - b.numeric - (a.hangul - a.numeric))[0];
      if (bestHangul && bestHangul.hangul > 0.2) {
        meaningCol = bestHangul.c;
      } else {
        const fallback = colScores.find((s) => s.c !== wordCol && s.numeric < 0.7);
        meaningCol = fallback ? fallback.c : -1;
      }
    }
  }

  return {
    sheetName,
    hasHeader,
    wordCol: Math.max(0, Math.min(colCount - 1, wordCol)),
    meaningCol: meaningCol >= 0 && meaningCol < colCount && meaningCol !== wordCol ? meaningCol : -1,
    deduplicate: true,
  };
}

export function getColumnLabel(index: number): string {
  let label = '';
  let n = index;
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return `${label}열`;
}

export function extractWordEntries(rows: string[][], mapping: ColumnMapping): ExtractedWords {
  const startIndex = mapping.hasHeader ? 1 : 0;
  const seenIndex = new Map<string, number>();
  const entries: WordEntry[] = [];
  let skippedEmpty = 0;
  let skippedDuplicates = 0;
  let meaningCount = 0;

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    const word = (row[mapping.wordCol] ?? '').replace(/\s+/g, ' ').trim();
    if (!word) {
      skippedEmpty++;
      continue;
    }

    const rawMeaning = mapping.meaningCol >= 0 ? (row[mapping.meaningCol] ?? '') : '';
    const meaning = rawMeaning
      .split(/\n+/)
      .map((line) => line.replace(/[ \t]+/g, ' ').trim().replace(/[,，、;；]+$/, ''))
      .filter((line) => line.length > 0)
      .join(', ');

    const key = normalizeEnglish(word);
    const existingIdx = seenIndex.get(key);
    if (mapping.deduplicate && existingIdx !== undefined) {
      // Merge distinct meanings from duplicate rows so either meaning counts as correct
      if (meaning) {
        const existing = entries[existingIdx];
        if (!existing.meaning) {
          existing.meaning = meaning;
          meaningCount++;
        } else if (!existing.meaning.includes(meaning)) {
          existing.meaning = `${existing.meaning}, ${meaning}`;
        }
      }
      skippedDuplicates++;
      continue;
    }
    seenIndex.set(key, entries.length);

    if (meaning.length > 0) meaningCount++;
    entries.push({ word, meaning });
  }

  return { entries, skippedEmpty, skippedDuplicates, meaningCount };
}

export function downloadSampleExcel(): void {
  const rows = SAMPLE_EXPORT_WORDS.map((item) => ({
    '영어 단어': item.word,
    '뜻': item.meaning,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [{ wch: 22 }, { wch: 30 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, '영단어장');
  XLSX.writeFile(workbook, '샘플_영단어장.xlsx');
}

export function exportWordbookExcel(name: string, entries: WordEntry[]): void {
  const rows = entries.map((item) => ({
    '영어 단어': item.word,
    '뜻': item.meaning,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [{ wch: 24 }, { wch: 34 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, '단어목록');
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_').trim() || '단어장';
  XLSX.writeFile(workbook, `${safeName}.xlsx`);
}
