import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { ColumnMapping, ParsedWorkbookData, Wordbook } from '../types';
import {
  detectDefaultMapping,
  downloadSampleExcel,
  extractWordEntries,
  getColumnLabel,
  parsePastedText,
  parseWorkbookFile,
} from '../utils/excel';

interface ExcelImportModalProps {
  initialData?: ParsedWorkbookData | null;
  initialTab?: InputTab;
  onClose: () => void;
  onImport: (wordbook: Wordbook) => void;
}

type InputTab = 'file' | 'paste';

export function ExcelImportModal({
  initialData,
  initialTab = 'file',
  onClose,
  onImport,
}: ExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<InputTab>(initialTab);
  const [parsed, setParsed] = useState<ParsedWorkbookData | null>(initialData ?? null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(() => {
    if (!initialData) return null;
    const firstSheet = initialData.sheetNames[0];
    return detectDefaultMapping(firstSheet, initialData.sheets[firstSheet] ?? []);
  });
  const [deckName, setDeckName] = useState(initialData?.suggestedName ?? '');
  const [pasteText, setPasteText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const applyParsedWorkbook = (data: ParsedWorkbookData) => {
    const firstSheet = data.sheetNames[0];
    const rows = data.sheets[firstSheet] ?? [];
    setParsed(data);
    setMapping(detectDefaultMapping(firstSheet, rows));
    setDeckName(data.suggestedName);
    setError(null);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const data = await parseWorkbookFile(file);
      applyParsedWorkbook(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '파일을 처리하는 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleParsePaste = () => {
    try {
      const data = parsePastedText(pasteText);
      applyParsedWorkbook(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '내용을 해석할 수 없습니다.');
    }
  };

  const currentRows = useMemo(() => {
    if (!parsed || !mapping) return [];
    return parsed.sheets[mapping.sheetName] ?? [];
  }, [parsed, mapping]);

  const colCount = currentRows[0]?.length ?? 0;

  const columnOptions = useMemo(() => {
    const headerRow = currentRows[0] ?? [];
    const sampleRow = currentRows[mapping?.hasHeader ? 1 : 0] ?? [];
    return Array.from({ length: colCount }, (_, idx) => {
      const base = getColumnLabel(idx);
      const preview = (
        mapping?.hasHeader ? headerRow[idx] || sampleRow[idx] || '' : sampleRow[idx] || ''
      ).replace(/\s+/g, ' ');
      const trimmed = preview.length > 18 ? `${preview.slice(0, 18)}…` : preview;
      return {
        index: idx,
        label: trimmed ? `${base} (${trimmed})` : base,
      };
    });
  }, [currentRows, colCount, mapping?.hasHeader]);

  const extracted = useMemo(() => {
    if (!mapping || currentRows.length === 0) return null;
    return extractWordEntries(currentRows, mapping);
  }, [currentRows, mapping]);

  const handleSheetChange = (sheetName: string) => {
    if (!parsed) return;
    const rows = parsed.sheets[sheetName] ?? [];
    setMapping(detectDefaultMapping(sheetName, rows));
  };

  const handleSave = () => {
    if (!parsed || !extracted || extracted.entries.length === 0) return;
    const wordbook: Wordbook = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: deckName.trim() || parsed.suggestedName || '내 단어장',
      entries: extracted.entries,
      builtIn: false,
      createdAt: Date.now(),
      sourceFileName: parsed.sourceFileName,
    };
    onImport(wordbook);
  };

  const handleReset = () => {
    setParsed(null);
    setMapping(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-fade-up flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-400/20 bg-[#101c28] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-400/15 px-6 py-4">
          <div>
            <h2 id="excel-import-title" className="text-lg font-semibold text-slate-100">
              {parsed ? '단어장 열 매핑 확인' : '엑셀 단어장 불러오기'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {parsed
                ? '영어 단어와 뜻이 들어 있는 열을 확인한 뒤 저장하세요.'
                : '.xlsx, .xls, .csv 파일을 올리거나 엑셀 셀을 그대로 붙여넣을 수 있습니다.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="rain-scroll flex-1 overflow-y-auto px-6 py-5">
          {!parsed ? (
            <div className="space-y-5">
              {/* Source mode segmented control */}
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900/90 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('file');
                    setError(null);
                  }}
                  className={`flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    tab === 'file'
                      ? 'bg-slate-700/90 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  파일 업로드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('paste');
                    setError(null);
                  }}
                  className={`flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    tab === 'paste'
                      ? 'bg-slate-700/90 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  직접 붙여넣기
                </button>
              </div>

              {tab === 'file' ? (
                <div>
                  <input
                    ref={fileInputRef}
                    id="excel-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv,.tsv"
                    className="sr-only"
                    onChange={(e) => void handleFile(e.target.files?.[0])}
                  />
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      void handleFile(e.dataTransfer.files?.[0]);
                    }}
                    className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors ${
                      isDragging
                        ? 'border-amber-400 bg-amber-400/10'
                        : 'border-slate-500/45 bg-slate-900/45 hover:border-slate-400/70'
                    }`}
                  >
                    <Upload className="h-8 w-8 text-amber-400" />
                    <p className="mt-3 text-sm font-medium text-slate-100">
                      {loading ? '파일을 읽고 있습니다…' : '여기로 엑셀 파일을 끌어다 놓으세요'}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      지원 형식: .xlsx, .xls, .csv (모든 파일은 브라우저 안에서만 처리됩니다)
                    </p>
                    <label
                      htmlFor="excel-file-input"
                      className="mt-5 inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300"
                    >
                      파일 선택
                    </label>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
                    <span>영어 단어만 있는 1열 파일도, 뜻이 함께 있는 2열 파일도 지원합니다.</span>
                    <button
                      type="button"
                      onClick={downloadSampleExcel}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-amber-300 transition-colors hover:text-amber-200 hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      샘플 엑셀 다운로드
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <label htmlFor="paste-words-area" className="block text-xs text-slate-300">
                    엑셀에서 두 열을 복사해 붙여넣거나, 한 줄에{' '}
                    <span className="font-mono text-slate-200">apple, 사과</span> 형식으로 입력하세요.
                  </label>
                  <textarea
                    id="paste-words-area"
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`resilient\t회복력 있는\neloquent\t유창한\npragmatic\t실용적인`}
                    className="rain-scroll w-full rounded-xl border border-slate-600/50 bg-slate-950/70 p-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleParsePaste}
                      disabled={pasteText.trim().length === 0}
                      className="min-h-10 whitespace-nowrap rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      미리보기 확인
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-lg border border-rose-400/35 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
                  {error}
                </p>
              )}
            </div>
          ) : mapping && extracted ? (
            <div className="space-y-5">
              {/* Source metadata line */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{parsed.sourceFileName ? `파일: ${parsed.sourceFileName}` : '직접 입력 데이터'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">총 {currentRows.length.toLocaleString()}행</span>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="whitespace-nowrap font-medium text-amber-300 hover:text-amber-200 hover:underline"
                >
                  다른 파일 선택
                </button>
              </div>

              {/* Wordbook name & sheet picker */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="deck-name-input" className="block text-xs font-medium text-slate-300">
                    단어장 이름
                  </label>
                  <input
                    id="deck-name-input"
                    type="text"
                    value={deckName}
                    onChange={(e) => setDeckName(e.target.value)}
                    maxLength={60}
                    placeholder="예: 토익 Day 1"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-600/50 bg-slate-950/70 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                {parsed.sheetNames.length > 1 ? (
                  <div>
                    <label htmlFor="sheet-select" className="block text-xs font-medium text-slate-300">
                      시트 선택
                    </label>
                    <select
                      id="sheet-select"
                      value={mapping.sheetName}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-600/50 bg-slate-950/90 px-3 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                    >
                      {parsed.sheetNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex flex-col justify-end pb-1">
                    <span className="text-xs text-slate-400">
                      시트: <span className="text-slate-200">{mapping.sheetName}</span>
                    </span>
                  </div>
                )}
              </div>

              {/* Column mapping selectors */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="word-col-select" className="block text-xs font-medium text-slate-300">
                    영어 단어 열
                  </label>
                  <select
                    id="word-col-select"
                    value={mapping.wordCol}
                    onChange={(e) => {
                      const nextWordCol = Number(e.target.value);
                      setMapping({
                        ...mapping,
                        wordCol: nextWordCol,
                        meaningCol: mapping.meaningCol === nextWordCol ? -1 : mapping.meaningCol,
                      });
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-600/50 bg-slate-950/90 px-3 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                  >
                    {columnOptions.map((opt) => (
                      <option key={opt.index} value={opt.index}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="meaning-col-select" className="block text-xs font-medium text-slate-300">
                    뜻(한국어) 열
                  </label>
                  <select
                    id="meaning-col-select"
                    value={mapping.meaningCol}
                    onChange={(e) =>
                      setMapping({ ...mapping, meaningCol: Number(e.target.value) })
                    }
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-600/50 bg-slate-950/90 px-3 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                  >
                    <option value={-1}>사용 안 함 (영단어만 불러오기)</option>
                    {columnOptions
                      .filter((opt) => opt.index !== mapping.wordCol)
                      .map((opt) => (
                        <option key={opt.index} value={opt.index}>
                          {opt.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Options row */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={mapping.hasHeader}
                    onChange={(e) => setMapping({ ...mapping, hasHeader: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-500 bg-slate-900 accent-amber-400"
                  />
                  첫 행을 제목(헤더)으로 건너뛰기
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={mapping.deduplicate}
                    onChange={(e) => setMapping({ ...mapping, deduplicate: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-500 bg-slate-900 accent-amber-400"
                  />
                  중복 영단어 제거
                </label>
              </div>

              {/* Live preview table */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">미리보기 (상위 8개)</span>
                  <div className="flex flex-wrap items-center gap-2 text-slate-400 tabular-nums">
                    <span className="font-medium text-amber-300">
                      저장될 단어 {extracted.entries.length.toLocaleString()}개
                    </span>
                    {extracted.meaningCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>뜻 포함 {extracted.meaningCount.toLocaleString()}개</span>
                      </>
                    )}
                    {extracted.skippedDuplicates > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>중복 제외 {extracted.skippedDuplicates}개</span>
                      </>
                    )}
                    {extracted.skippedEmpty > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>빈 행 제외 {extracted.skippedEmpty}개</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-400/15 bg-slate-950/55">
                  <table className="w-full table-fixed text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-400/15 text-xs text-slate-400">
                        <th className="w-12 px-3 py-2.5 font-medium">#</th>
                        <th className="w-[44%] px-3 py-2.5 font-medium">영어 단어</th>
                        <th className="px-3 py-2.5 font-medium">뜻</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-400/10">
                      {extracted.entries.slice(0, 8).map((item, idx) => (
                        <tr key={`${item.word}-${idx}`}>
                          <td className="px-3 py-2 font-mono text-xs text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="truncate px-3 py-2 font-medium text-slate-100">
                            {item.word}
                          </td>
                          <td className="truncate px-3 py-2 text-slate-300">
                            {item.meaning || <span className="text-slate-500">—</span>}
                          </td>
                        </tr>
                      ))}
                      {extracted.entries.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-3 py-6 text-center text-xs text-rose-300">
                            선택한 열에서 유효한 단어를 찾지 못했습니다. 다른 열을 선택해 주세요.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-400/15 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            취소
          </button>
          {parsed && (
            <button
              type="button"
              onClick={handleSave}
              disabled={!extracted || extracted.entries.length === 0}
              className="min-h-10 whitespace-nowrap rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              단어장 저장 및 선택
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
