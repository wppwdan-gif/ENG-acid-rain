import { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileSpreadsheet, Search, Trash2, X } from 'lucide-react';
import type { Wordbook } from '../types';
import { downloadSampleExcel, exportWordbookExcel } from '../utils/excel';

interface WordbookModalProps {
  wordbooks: Wordbook[];
  activeId: string;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenImport: () => void;
  onClose: () => void;
}

export function WordbookModal({
  wordbooks,
  activeId,
  onSelect,
  onDelete,
  onOpenImport,
  onClose,
}: WordbookModalProps) {
  const [inspectId, setInspectId] = useState(activeId);
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const inspected = useMemo(
    () => wordbooks.find((wb) => wb.id === inspectId) ?? wordbooks[0],
    [wordbooks, inspectId]
  );

  const filteredEntries = useMemo(() => {
    if (!inspected) return [];
    const q = query.trim().toLowerCase();
    if (!q) return inspected.entries;
    return inspected.entries.filter(
      (item) =>
        item.word.toLowerCase().includes(q) || item.meaning.toLowerCase().includes(q)
    );
  }, [inspected, query]);

  const customBooks = wordbooks.filter((wb) => !wb.builtIn);
  const builtInBooks = wordbooks.filter((wb) => wb.builtIn);

  const meaningCount = inspected
    ? inspected.entries.filter((e) => e.meaning.trim().length > 0).length
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wordbook-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-fade-up flex h-[82dvh] max-h-[680px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-400/20 bg-[#101c28] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-400/15 px-6 py-4">
          <div>
            <h2 id="wordbook-modal-title" className="text-lg font-semibold text-slate-100">
              단어장 관리
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              게임에 사용할 단어장을 선택하거나 엑셀 파일로 새 단어장을 추가하세요.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300"
            >
              <FileSpreadsheet className="h-4 w-4" />
              엑셀 불러오기
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Split Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[260px_1fr]">
          {/* Sidebar list */}
          <aside className="rain-scroll flex flex-col gap-5 overflow-y-auto border-b border-slate-400/15 p-4 md:border-r md:border-b-0">
            <div>
              <h3 className="px-2 text-xs font-medium text-slate-400">내 단어장</h3>
              {customBooks.length === 0 ? (
                <p className="mt-2 px-2 text-xs leading-relaxed text-slate-500">
                  아직 추가한 엑셀 단어장이 없습니다. 상단의 ‘엑셀 불러오기’로 등록해 보세요.
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {customBooks.map((wb) => {
                    const isSelected = wb.id === inspectId;
                    const isActive = wb.id === activeId;
                    return (
                      <li key={wb.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectId(wb.id);
                            setQuery('');
                            setConfirmDeleteId(null);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-slate-800/90 text-slate-100'
                              : 'text-slate-300 hover:bg-slate-800/45 hover:text-slate-100'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{wb.name}</div>
                            <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                              {wb.entries.length.toLocaleString()}단어
                              {isActive ? ' · 사용 중' : ''}
                            </div>
                          </div>
                          {isActive && <Check className="h-4 w-4 shrink-0 text-amber-400" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div>
              <h3 className="px-2 text-xs font-medium text-slate-400">기본 단어장</h3>
              <ul className="mt-1.5 space-y-1">
                {builtInBooks.map((wb) => {
                  const isSelected = wb.id === inspectId;
                  const isActive = wb.id === activeId;
                  return (
                    <li key={wb.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectId(wb.id);
                          setQuery('');
                          setConfirmDeleteId(null);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-slate-800/90 text-slate-100'
                            : 'text-slate-300 hover:bg-slate-800/45 hover:text-slate-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{wb.name}</div>
                          <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                            {wb.entries.length.toLocaleString()}단어
                            {isActive ? ' · 사용 중' : ''}
                          </div>
                        </div>
                        {isActive && <Check className="h-4 w-4 shrink-0 text-amber-400" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="mt-auto border-t border-slate-400/10 pt-3">
              <button
                type="button"
                onClick={downloadSampleExcel}
                className="inline-flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-300 transition-colors hover:bg-slate-800/60 hover:text-amber-300"
              >
                <Download className="h-3.5 w-3.5" />
                샘플 엑셀 양식 다운로드
              </button>
            </div>
          </aside>

          {/* Wordbook detail pane */}
          {inspected && (
            <section className="flex min-h-0 flex-col p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-slate-100">
                    {inspected.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                    <span>{inspected.entries.length.toLocaleString()}단어</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {meaningCount === inspected.entries.length
                        ? '모든 단어 뜻 포함'
                        : meaningCount === 0
                          ? '뜻 없음 (영단어 입력 전용)'
                          : `뜻 포함 ${meaningCount.toLocaleString()}개`}
                    </span>
                    {inspected.sourceFileName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[180px]">{inspected.sourceFileName}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => exportWordbookExcel(inspected.name, inspected.entries)}
                    className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-600/50 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    내보내기
                  </button>

                  {!inspected.builtIn &&
                    (confirmDeleteId === inspected.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(inspected.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-9 whitespace-nowrap rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-400"
                        >
                          삭제 확인
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-9 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-100"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(inspected.id)}
                        aria-label={`${inspected.name} 삭제`}
                        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-600/50 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:border-rose-400/50 hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        삭제
                      </button>
                    ))}
                </div>
              </div>

              {/* Search */}
              <div className="relative mt-4">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="단어 또는 뜻 검색"
                  className="h-10 w-full rounded-lg border border-slate-600/45 bg-slate-950/60 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {/* Table */}
              <div className="rain-scroll mt-3 min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-400/15 bg-slate-950/45">
                <table className="w-full table-fixed text-left text-sm">
                  <thead className="sticky top-0 bg-[#0d1722] text-xs text-slate-400">
                    <tr className="border-b border-slate-400/15">
                      <th className="w-14 px-3 py-2.5 font-medium">#</th>
                      <th className="w-[44%] px-3 py-2.5 font-medium">영어 단어</th>
                      <th className="px-3 py-2.5 font-medium">뜻</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-400/10">
                    {filteredEntries.slice(0, 500).map((entry, idx) => (
                      <tr key={`${entry.word}-${idx}`} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2 font-mono text-xs text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="truncate px-3 py-2 font-medium text-slate-100">
                          {entry.word}
                        </td>
                        <td className="truncate px-3 py-2 text-slate-300">
                          {entry.meaning || <span className="text-slate-500">—</span>}
                        </td>
                      </tr>
                    ))}
                    {filteredEntries.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-3 py-8 text-center text-xs text-slate-400">
                          검색 결과가 없습니다.
                        </td>
                      </tr>
                    )}
                    {filteredEntries.length > 500 && (
                      <tr>
                        <td colSpan={3} className="px-3 py-3 text-center text-xs text-slate-400">
                          성능을 위해 상위 500개만 표시합니다. (전체{' '}
                          {filteredEntries.length.toLocaleString()}개는 게임에 모두 포함됩니다)
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Bottom action */}
              <div className="mt-4 flex items-center justify-end">
                {inspected.id === activeId ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-10 whitespace-nowrap rounded-lg bg-slate-800 px-5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-700"
                  >
                    현재 선택된 단어장
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(inspected.id);
                      onClose();
                    }}
                    className="min-h-10 whitespace-nowrap rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300"
                  >
                    이 단어장 사용하기
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
