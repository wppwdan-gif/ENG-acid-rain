import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Snowflake,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ExcelImportModal } from './components/ExcelImportModal';
import { RainCanvas, type RainCanvasHandle } from './components/RainCanvas';
import { WordbookModal } from './components/WordbookModal';
import {
  DEFAULT_WORDBOOKS,
  DIFFICULTY_CONFIG,
  MODE_OPTIONS,
  STAGE_CLEAR_TARGET,
} from './data/defaultWordbooks';
import type {
  BestRecord,
  Difficulty,
  GameMode,
  GameResult,
  GameState,
  HudSnapshot,
  ParsedWorkbookData,
  WordEntry,
  Wordbook,
} from './types';
import { downloadSampleExcel, exportWordbookExcel, parseWorkbookFile } from './utils/excel';
import { hasUsableMeanings } from './utils/matching';
import { sound } from './utils/sound';
import {
  loadActiveWordbookId,
  loadBestRecord,
  loadCustomWordbooks,
  loadDifficulty,
  loadMode,
  loadMuted,
  loadShowMeaningCue,
  saveActiveWordbookId,
  saveBestRecord,
  saveCustomWordbooks,
  saveDifficulty,
  saveMode,
  saveMuted,
  saveShowMeaningCue,
} from './utils/storage';

const BACKDROP_URL = '/src/assets/images/rainy_twilight_skyline_1797580338220.jpg';
const TOP_BAR_HEIGHT = 56;
const INPUT_DOCK_HEIGHT = 86;

function makeInitialHud(difficulty: Difficulty): HudSnapshot {
  const cfg = DIFFICULTY_CONFIG[difficulty];
  return {
    score: 0,
    stage: 1,
    lives: cfg.lives,
    maxLives: cfg.lives,
    combo: 0,
    maxCombo: 0,
    cleared: 0,
    hits: 0,
    attempts: 0,
    slowRemainingMs: 0,
    wordsInStage: 0,
    stageTarget: STAGE_CLEAR_TARGET,
  };
}

export default function App() {
  const canvasRef = useRef<RainCanvasHandle | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const quickFileRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const stageTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const isComposingRef = useRef(false);

  const [customWordbooks, setCustomWordbooks] = useState<Wordbook[]>(() => loadCustomWordbooks());
  const allWordbooks = useMemo(
    () => [...customWordbooks, ...DEFAULT_WORDBOOKS],
    [customWordbooks]
  );

  const [activeWordbookId, setActiveWordbookId] = useState<string>(() =>
    loadActiveWordbookId(DEFAULT_WORDBOOKS[0].id)
  );
  const activeWordbook = useMemo(
    () => allWordbooks.find((wb) => wb.id === activeWordbookId) ?? DEFAULT_WORDBOOKS[0],
    [allWordbooks, activeWordbookId]
  );

  const [mode, setMode] = useState<GameMode>(() => loadMode());
  const [difficulty, setDifficulty] = useState<Difficulty>(() => loadDifficulty());
  const [showMeaningCue, setShowMeaningCue] = useState<boolean>(() => loadShowMeaningCue());
  const [muted, setMuted] = useState<boolean>(() => loadMuted());
  const [bestRecord, setBestRecord] = useState<BestRecord | null>(() => loadBestRecord());

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [hud, setHud] = useState<HudSnapshot>(() => makeInitialHud(difficulty));
  const [inputValue, setInputValue] = useState('');
  const [isShaking, setIsShaking] = useState(false);
  const [stageBanner, setStageBanner] = useState<number | null>(null);
  const [playNotice, setPlayNotice] = useState<{ text: string; tone: 'miss' | 'info' } | null>(
    null
  );
  const [result, setResult] = useState<GameResult | null>(null);
  const [activeRoundEntries, setActiveRoundEntries] = useState<WordEntry[] | null>(null);
  const [isReviewRound, setIsReviewRound] = useState(false);

  const [showWordbookModal, setShowWordbookModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importInitialTab, setImportInitialTab] = useState<'file' | 'paste'>('file');
  const [pendingImportData, setPendingImportData] = useState<ParsedWorkbookData | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [windowDragging, setWindowDragging] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const deckHasMeanings = useMemo(
    () => hasUsableMeanings(activeWordbook.entries),
    [activeWordbook.entries]
  );

  const meaningEntryCount = useMemo(
    () => activeWordbook.entries.filter((e) => e.meaning.trim().length > 0).length,
    [activeWordbook.entries]
  );

  // Sync effective mode if active wordbook lacks Korean meanings
  const effectiveMode: GameMode =
    !deckHasMeanings && (mode === 'recall_en' || mode === 'type_ko') ? 'type_en' : mode;

  useEffect(() => {
    sound.setMuted(muted);
    saveMuted(muted);
  }, [muted]);

  useEffect(() => {
    saveActiveWordbookId(activeWordbook.id);
  }, [activeWordbook.id]);

  useEffect(() => {
    saveMode(mode);
  }, [mode]);

  useEffect(() => {
    saveDifficulty(difficulty);
  }, [difficulty]);

  useEffect(() => {
    saveShowMeaningCue(showMeaningCue);
  }, [showMeaningCue]);

  const showTransientNotice = useCallback((text: string, tone: 'miss' | 'info', ms = 3200) => {
    setPlayNotice({ text, tone });
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setPlayNotice(null);
    }, ms);
  }, []);

  const focusInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  const startRound = useCallback(
    (entries: WordEntry[], review = false) => {
      const targetMode =
        !hasUsableMeanings(entries) && (effectiveMode === 'recall_en' || effectiveMode === 'type_ko')
          ? 'type_en'
          : effectiveMode;

      setActiveRoundEntries(entries);
      setIsReviewRound(review);
      setResult(null);
      setInputValue('');
      setPlayNotice(null);
      setStageBanner(null);
      setGlobalError(null);
      setHud(makeInitialHud(difficulty));
      setGameState('PLAYING');
      canvasRef.current?.startNewGame(entries, targetMode, difficulty);
      focusInput();
    },
    [difficulty, effectiveMode, focusInput]
  );

  const handleStartGame = () => {
    startRound(activeWordbook.entries, false);
  };

  const handleRestartRound = () => {
    const entries = activeRoundEntries ?? activeWordbook.entries;
    startRound(entries, isReviewRound);
  };

  const handleStartReviewMissed = () => {
    if (!result || result.missed.length === 0) return;
    startRound(result.missed, true);
  };

  const handleReturnTitle = () => {
    setGameState('TITLE_MENU');
    setInputValue('');
    setPlayNotice(null);
    setStageBanner(null);
  };

  const handleTogglePause = useCallback(() => {
    setGameState((prev) => {
      if (prev === 'PLAYING') return 'PAUSED';
      if (prev === 'PAUSED') {
        focusInput();
        return 'PLAYING';
      }
      return prev;
    });
  }, [focusInput]);

  // Global keyboard shortcuts (Esc to pause/resume)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showImportModal || showWordbookModal) return;
      if (e.key === 'Escape' && (gameState === 'PLAYING' || gameState === 'PAUSED')) {
        e.preventDefault();
        handleTogglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, handleTogglePause, showImportModal, showWordbookModal]);

  // Auto-pause when tab loses visibility during active play
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && gameState === 'PLAYING') {
        setGameState('PAUSED');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [gameState]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (stageTimerRef.current) window.clearTimeout(stageTimerRef.current);
      if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  // Global drag-and-drop Excel file on the title screen
  useEffect(() => {
    if (gameState !== 'TITLE_MENU' || showImportModal || showWordbookModal) {
      setWindowDragging(false);
      return;
    }

    let dragDepth = 0;

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth += 1;
      setWindowDragging(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };

    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth -= 1;
      if (dragDepth <= 0) {
        dragDepth = 0;
        setWindowDragging(false);
      }
    };

    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragDepth = 0;
      setWindowDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      try {
        const data = await parseWorkbookFile(file);
        setPendingImportData(data);
        setShowImportModal(true);
        setGlobalError(null);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : '파일을 읽을 수 없습니다.');
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [gameState, showImportModal, showWordbookModal]);

  const handleQuickFileSelect = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = await parseWorkbookFile(file);
      setPendingImportData(data);
      setShowImportModal(true);
      setGlobalError(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '파일을 읽을 수 없습니다.');
    } finally {
      if (quickFileRef.current) quickFileRef.current.value = '';
    }
  };

  const handleImportWordbook = (wordbook: Wordbook) => {
    const updated = [wordbook, ...customWordbooks];
    const saved = saveCustomWordbooks(updated);
    if (!saved) {
      setGlobalError(
        '브라우저 저장 공간이 부족해 단어장을 영구 저장하지 못했습니다. 현재 세션에서는 바로 사용할 수 있습니다.'
      );
    } else {
      setGlobalError(null);
    }
    setCustomWordbooks(updated);
    setActiveWordbookId(wordbook.id);
    setShowImportModal(false);
    setPendingImportData(null);
  };

  const handleDeleteWordbook = (id: string) => {
    const updated = customWordbooks.filter((wb) => wb.id !== id);
    setCustomWordbooks(updated);
    saveCustomWordbooks(updated);
    if (activeWordbookId === id) {
      setActiveWordbookId(updated[0]?.id ?? DEFAULT_WORDBOOKS[0].id);
    }
  };

  const triggerShake = useCallback(() => {
    setIsShaking(false);
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    window.requestAnimationFrame(() => {
      setIsShaking(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setIsShaking(false);
      }, 250);
    });
  }, []);

  const submitCurrentInput = useCallback(() => {
    if (gameState !== 'PLAYING') return;
    const raw = inputRef.current?.value ?? inputValue;
    if (!raw.trim()) return;

    const outcome = canvasRef.current?.submitInput(raw);
    setInputValue('');
    if (outcome && !outcome.matched) {
      triggerShake();
    }
    focusInput();
  }, [focusInput, gameState, inputValue, triggerShake]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isComposingRef.current) return;
    submitCurrentInput();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Respect Korean IME composition before submitting
      if (e.nativeEvent.isComposing || isComposingRef.current || e.keyCode === 229) {
        return;
      }
      e.preventDefault();
      submitCurrentInput();
      return;
    }
    if (e.key === 'Tab' && effectiveMode === 'recall_en' && gameState === 'PLAYING') {
      e.preventDefault();
      canvasRef.current?.triggerHint();
    }
  };

  const handleStageUp = useCallback((stage: number) => {
    setStageBanner(stage);
    if (stageTimerRef.current) window.clearTimeout(stageTimerRef.current);
    stageTimerRef.current = window.setTimeout(() => {
      setStageBanner(null);
    }, 1650);
  }, []);

  const handleWordMissed = useCallback(
    (entry: WordEntry) => {
      const label = entry.meaning ? `${entry.word} — ${entry.meaning}` : entry.word;
      showTransientNotice(`놓친 단어: ${label}`, 'miss', 3400);
    },
    [showTransientNotice]
  );

  const handlePowerUp = useCallback(
    (label: string) => {
      showTransientNotice(label, 'info', 2600);
    },
    [showTransientNotice]
  );

  const handleGameOver = useCallback(
    (summary: {
      score: number;
      stage: number;
      cleared: number;
      hits: number;
      maxCombo: number;
      attempts: number;
      missed: WordEntry[];
    }) => {
      const accuracy =
        summary.attempts > 0 ? Math.min(100, Math.round((summary.hits / summary.attempts) * 100)) : 0;

      const isNewBest =
        !isReviewRound && summary.score > 0 && (!bestRecord || summary.score > bestRecord.score);
      if (isNewBest) {
        const next: BestRecord = {
          score: summary.score,
          stage: summary.stage,
          updatedAt: Date.now(),
        };
        setBestRecord(next);
        saveBestRecord(next);
      }

      setResult({
        score: summary.score,
        stage: summary.stage,
        cleared: summary.cleared,
        maxCombo: summary.maxCombo,
        accuracy,
        missed: summary.missed,
        isNewBest,
        wordbookName: activeWordbook.name,
        isReviewRound,
      });
      setGameState('GAME_OVER');
    },
    [activeWordbook.name, bestRecord, isReviewRound]
  );

  const activeModeMeta =
    MODE_OPTIONS.find((opt) => opt.id === effectiveMode) ?? MODE_OPTIONS[0];
  const accuracyPct =
    hud.attempts > 0 ? Math.min(100, Math.round((hud.hits / hud.attempts) * 100)) : 100;
  const isPlayingOrPaused = gameState === 'PLAYING' || gameState === 'PAUSED';

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-gradient-to-b from-[#0d1924] via-[#152635] to-[#0a131c] text-slate-100">
      {/* Atmospheric painted twilight backdrop with resilient gradient fallback */}
      {!backdropFailed && (
        <img
          src={BACKDROP_URL}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBackdropFailed(true)}
          className="pointer-events-none fixed inset-0 h-full w-full object-cover object-bottom"
        />
      )}

      {/* Measured contrast scrim so falling words always maintain crisp readability */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity duration-300 ${
          gameState === 'PLAYING'
            ? 'bg-gradient-to-b from-[#0a1520]/62 via-[#0d1a26]/48 to-[#071018]/78'
            : 'bg-gradient-to-b from-[#0a1520]/58 via-[#0d1a26]/52 to-[#071018]/82'
        }`}
      />

      {/* Full-viewport 2D acid rain canvas */}
      <RainCanvas
        ref={canvasRef}
        gameState={gameState}
        mode={effectiveMode}
        difficulty={difficulty}
        showMeaningCue={showMeaningCue}
        currentInput={inputValue}
        topInset={TOP_BAR_HEIGHT}
        bottomInset={isPlayingOrPaused ? INPUT_DOCK_HEIGHT : 0}
        onHudChange={setHud}
        onStageUp={handleStageUp}
        onWordMissed={handleWordMissed}
        onPowerUp={handlePowerUp}
        onGameOver={handleGameOver}
      />

      {/* Hidden quick file input for direct upload on title screen */}
      <input
        ref={quickFileRef}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv"
        className="sr-only"
        onChange={(e) => void handleQuickFileSelect(e.target.files?.[0])}
      />

      {/* Single-row top bar / active HUD */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-300/10 bg-[#0b151f]/72 px-4 backdrop-blur-md sm:px-6">
        <button
          type="button"
          onClick={() => {
            if (gameState === 'PLAYING') {
              handleTogglePause();
            } else if (gameState === 'GAME_OVER' || gameState === 'PAUSED') {
              handleReturnTitle();
            }
          }}
          className="font-display whitespace-nowrap shrink-0 text-base font-bold tracking-tight text-slate-100 transition-colors hover:text-amber-300"
        >
          워드레인
        </button>

        {isPlayingOrPaused ? (
          <div className="flex min-w-0 items-center gap-3 overflow-x-auto text-xs sm:gap-5 sm:text-sm">
            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-xs text-slate-400">점수</span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {hud.score.toLocaleString()}
              </span>
            </div>

            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>

            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="text-xs text-slate-400">단계</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {hud.stage}
              </span>
            </div>

            <span aria-hidden="true" className="hidden text-slate-600 sm:inline">
              ·
            </span>

            <div className="hidden items-baseline gap-1.5 whitespace-nowrap sm:flex">
              <span className="text-xs text-slate-400">콤보</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {hud.combo}
              </span>
            </div>

            <span aria-hidden="true" className="hidden text-slate-600 md:inline">
              ·
            </span>

            <div className="hidden items-baseline gap-1.5 whitespace-nowrap md:flex">
              <span className="text-xs text-slate-400">정확도</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {accuracyPct}%
              </span>
            </div>

            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>

            <div
              className="flex items-center gap-1.5 whitespace-nowrap"
              aria-label={`보호막 ${hud.lives} / ${hud.maxLives}`}
            >
              <div className="flex items-center gap-0.5">
                {Array.from({ length: hud.maxLives }).map((_, idx) => {
                  const filled = idx < hud.lives;
                  return (
                    <Shield
                      key={idx}
                      className={`h-3.5 w-3.5 transition-colors ${
                        filled
                          ? hud.lives <= 2
                            ? 'fill-rose-400 text-rose-300'
                            : 'fill-amber-400 text-amber-300'
                          : 'text-slate-600'
                      }`}
                    />
                  );
                })}
              </div>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {hud.lives}/{hud.maxLives}
              </span>
            </div>

            {hud.slowRemainingMs > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <div className="flex items-center gap-1 whitespace-nowrap text-sky-300">
                  <Snowflake className="h-3.5 w-3.5" />
                  <span className="font-mono text-xs font-medium tabular-nums">
                    {(hud.slowRemainingMs / 1000).toFixed(1)}초
                  </span>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="hidden text-xs text-slate-400 sm:block">
            {activeWordbook.name} · {activeWordbook.entries.length.toLocaleString()}단어
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          {isPlayingOrPaused && effectiveMode === 'type_en' && deckHasMeanings && (
            <button
              type="button"
              onClick={() => setShowMeaningCue((v) => !v)}
              aria-label={showMeaningCue ? '뜻 힌트 숨기기' : '뜻 힌트 표시'}
              title={showMeaningCue ? '뜻 숨기기' : '뜻 표시'}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-slate-100"
            >
              {showMeaningCue ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMuted((v) => !v)}
            aria-label={muted ? '효과음 켜기' : '효과음 끄기'}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-slate-800/80 hover:text-slate-100"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {isPlayingOrPaused ? (
            <button
              type="button"
              onClick={handleTogglePause}
              aria-label={gameState === 'PAUSED' ? '계속하기' : '일시정지'}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-slate-800/80"
            >
              {gameState === 'PAUSED' ? (
                <Play className="h-4 w-4" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowWordbookModal(true)}
              className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800/80 hover:text-amber-300"
            >
              <BookOpen className="h-4 w-4" />
              단어장 관리
            </button>
          )}
        </div>
      </header>

      {/* Main viewport stage */}
      <main
        className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-4"
        onClick={() => {
          if (gameState === 'PLAYING') inputRef.current?.focus();
        }}
      >
        {/* TITLE MENU */}
        {gameState === 'TITLE_MENU' && (
          <section className="animate-fade-up w-full max-w-xl rounded-2xl border border-slate-300/18 bg-[#0e1a26]/86 p-6 shadow-2xl backdrop-blur-md sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
                영어단어 산성비
              </h1>
              {bestRecord && (
                <div className="text-xs text-slate-300 tabular-nums">
                  최고 기록{' '}
                  <span className="font-mono font-semibold text-amber-300">
                    {bestRecord.score.toLocaleString()}점
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-600">
                    ·
                  </span>
                  <span>{bestRecord.stage}단계</span>
                </div>
              )}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
              원하는 엑셀 단어장을 불러와 떨어지는 영단어를 입력하며 익혀 보세요.
            </p>

            {/* Active wordbook + direct Excel upload row */}
            <div className="mt-6 border-y border-slate-400/15 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-400">선택된 단어장</div>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                    <span className="truncate text-base font-semibold text-slate-100">
                      {activeWordbook.name}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {activeWordbook.entries.length.toLocaleString()}단어
                      {meaningEntryCount === 0
                        ? ' · 영단어만'
                        : ` · 뜻 ${meaningEntryCount.toLocaleString()}개`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => quickFileRef.current?.click()}
                    className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-amber-300/45 bg-amber-400/10 px-4 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/20"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    엑셀 불러오기
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWordbookModal(true)}
                    className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg border border-slate-500/35 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800/80"
                  >
                    변경
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>화면 아무 곳에나 .xlsx, .xls, .csv 파일을 끌어다 놓아도 됩니다.</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingImportData(null);
                      setImportInitialTab('paste');
                      setShowImportModal(true);
                    }}
                    className="whitespace-nowrap text-slate-300 transition-colors hover:text-amber-300 hover:underline"
                  >
                    직접 붙여넣기
                  </button>
                  <button
                    type="button"
                    onClick={downloadSampleExcel}
                    className="inline-flex items-center gap-1 whitespace-nowrap text-slate-300 transition-colors hover:text-amber-300 hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    샘플 양식
                  </button>
                </div>
              </div>
            </div>

            {globalError && (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-rose-400/35 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {globalError}
              </p>
            )}

            {/* Mode selection */}
            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">플레이 모드</span>
                  <span className="text-slate-400">{activeModeMeta.shortDesc}</span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950/70 p-1">
                  {MODE_OPTIONS.map((opt) => {
                    const disabled = opt.requiresMeaning && !deckHasMeanings;
                    const active = effectiveMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setMode(opt.id)}
                        className={`min-h-10 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium transition-colors sm:text-sm ${
                          active
                            ? 'bg-slate-700/95 text-slate-50 shadow-sm'
                            : 'text-slate-400 hover:text-slate-200'
                        } disabled:cursor-not-allowed disabled:opacity-35`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {!deckHasMeanings && (
                  <p className="mt-1.5 text-xs text-slate-400">
                    현재 단어장에는 한국어 뜻이 없어 ‘영단어 입력’ 모드로 진행됩니다.
                  </p>
                )}
              </div>

              {/* Difficulty selection */}
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">낙하 속도</span>
                  <span className="text-slate-400">{DIFFICULTY_CONFIG[difficulty].summary}</span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950/70 p-1">
                  {(['easy', 'normal', 'hard'] as Difficulty[]).map((level) => {
                    const active = difficulty === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setDifficulty(level)}
                        className={`min-h-10 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium transition-colors sm:text-sm ${
                          active
                            ? 'bg-slate-700/95 text-slate-50 shadow-sm'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {DIFFICULTY_CONFIG[level].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Meaning hint toggle for type_en */}
            {effectiveMode === 'type_en' && deckHasMeanings && (
              <label className="mt-4 inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={showMeaningCue}
                  onChange={(e) => setShowMeaningCue(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-500 bg-slate-900 accent-amber-400"
                />
                떨어지는 영어 단어 아래에 뜻 함께 보기
              </label>
            )}

            {/* Primary CTA */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-400">
                특수 방울: <span className="text-emerald-300">+ 회복</span> ·{' '}
                <span className="text-sky-300">❄ 감속</span> ·{' '}
                <span className="text-amber-300">★ 전체 소거</span>
              </div>
              <button
                type="button"
                onClick={handleStartGame}
                className="min-h-11 w-full whitespace-nowrap rounded-xl bg-amber-400 px-8 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 sm:w-auto"
              >
                게임 시작
              </button>
            </div>
          </section>
        )}

        {/* STAGE-UP NON-BLOCKING BANNER */}
        {gameState === 'PLAYING' && stageBanner !== null && (
          <div
            key={stageBanner}
            aria-live="polite"
            className="animate-stage-pop pointer-events-none select-none text-center"
          >
            <div className="font-display text-3xl font-bold tracking-tight text-amber-200 drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)] sm:text-4xl">
              {stageBanner}단계
            </div>
            <div className="mt-1 text-xs font-medium text-slate-200/90 drop-shadow">
              낙하 속도가 조금 빨라집니다
            </div>
          </div>
        )}

        {/* PAUSED OVERLAY */}
        {gameState === 'PAUSED' && (
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-title"
            className="animate-fade-up w-full max-w-sm rounded-2xl border border-slate-300/20 bg-[#0e1a26]/92 p-7 text-center shadow-2xl backdrop-blur-md"
          >
            <h2 id="pause-title" className="text-xl font-bold text-slate-50">
              일시정지
            </h2>
            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
              {activeWordbook.name} · {hud.stage}단계 · {hud.score.toLocaleString()}점
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="min-h-11 whitespace-nowrap rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300"
              >
                계속하기
              </button>
              <button
                type="button"
                onClick={handleRestartRound}
                className="min-h-10 whitespace-nowrap rounded-xl border border-slate-500/35 px-5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800"
              >
                처음부터 다시
              </button>
              <button
                type="button"
                onClick={handleReturnTitle}
                className="min-h-10 whitespace-nowrap rounded-xl px-5 py-2 text-sm font-medium text-slate-400 transition-colors hover:bg-slate-800/60 hover:text-slate-100"
              >
                메뉴로 돌아가기
              </button>
            </div>
          </section>
        )}

        {/* GAME OVER SUMMARY & MISSED WORDS */}
        {gameState === 'GAME_OVER' && result && (
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="gameover-title"
            className="animate-fade-up flex max-h-[84dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-300/20 bg-[#0e1a26]/92 shadow-2xl backdrop-blur-md"
          >
            <div className="p-6 sm:p-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="gameover-title" className="text-2xl font-bold text-slate-50">
                  게임 종료
                </h2>
                {result.isNewBest ? (
                  <span className="text-xs font-semibold text-amber-300">새 최고 기록</span>
                ) : (
                  <span className="text-xs text-slate-400">
                    {result.isReviewRound ? '오답 복습 라운드' : result.wordbookName}
                  </span>
                )}
              </div>

              {/* Metrics row (clean unboxed numerals, zero pills) */}
              <div className="mt-5 grid grid-cols-2 gap-4 border-y border-slate-400/15 py-4 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-400">최종 점수</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
                    {result.score.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">맞힌 단어</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                    {result.cleared}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">최대 콤보</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                    {result.maxCombo}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">정확도</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                    {result.accuracy}%
                  </div>
                </div>
              </div>

              {/* Missed words review */}
              {result.missed.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-200 tabular-nums">
                      놓친 단어 {result.missed.length}개
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
                        exportWordbookExcel(`오답노트_${stamp}`, result.missed);
                      }}
                      className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-amber-300 hover:text-amber-200 hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      오답 엑셀 저장
                    </button>
                  </div>
                  <div className="rain-scroll max-h-44 overflow-y-auto rounded-xl border border-slate-400/15 bg-slate-950/55">
                    <table className="w-full table-fixed text-left text-sm">
                      <tbody className="divide-y divide-slate-400/10">
                        {result.missed.map((item, idx) => (
                          <tr key={`${item.word}-${idx}`}>
                            <td className="w-[46%] truncate px-3.5 py-2 font-medium text-slate-100">
                              {item.word}
                            </td>
                            <td className="truncate px-3.5 py-2 text-slate-300">
                              {item.meaning || <span className="text-slate-500">—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={handleReturnTitle}
                  className="min-h-10 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-slate-100"
                >
                  메뉴로
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  {result.missed.length > 0 && (
                    <button
                      type="button"
                      onClick={handleStartReviewMissed}
                      className="min-h-10 whitespace-nowrap rounded-xl border border-amber-300/45 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-200 transition-colors hover:bg-amber-400/20"
                    >
                      오답만 다시 풀기
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRestartRound}
                    className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300"
                  >
                    <RotateCcw className="h-4 w-4" />
                    다시 도전
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Subtle transient feedback line just above the water dock */}
        {isPlayingOrPaused && playNotice && (
          <div
            aria-live="polite"
            className={`pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-medium drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] ${
              playNotice.tone === 'miss' ? 'text-rose-200' : 'text-sky-200'
            }`}
          >
            {playNotice.text}
          </div>
        )}
      </main>

      {/* Bottom typing dock during active play / pause */}
      {isPlayingOrPaused && (
        <footer className="relative z-20 flex h-[86px] shrink-0 items-center justify-center bg-[#09131c]/90 px-4 backdrop-blur-md">
          <form
            onSubmit={handleSubmit}
            className="flex w-full max-w-xl items-center gap-2.5"
          >
            <div className={`relative flex-1 ${isShaking ? 'animate-shake-x' : ''}`}>
              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  setInputValue(e.currentTarget.value);
                }}
                onKeyDown={handleInputKeyDown}
                disabled={gameState !== 'PLAYING'}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="단어 입력"
                placeholder={activeModeMeta.inputPlaceholder}
                className="h-12 w-full rounded-xl border border-slate-400/30 bg-[#0e1c29] px-4 text-center text-base font-medium text-slate-50 placeholder:text-slate-500 transition-colors focus:border-amber-400 focus:outline-none disabled:opacity-50"
              />
            </div>

            {effectiveMode === 'recall_en' && (
              <button
                type="button"
                onClick={() => {
                  canvasRef.current?.triggerHint();
                  focusInput();
                }}
                disabled={gameState !== 'PLAYING'}
                title="가장 아래 단어의 철자 힌트 (Tab)"
                className="inline-flex h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-500/35 bg-slate-900/80 px-3.5 text-xs font-medium text-amber-200 transition-colors hover:bg-slate-800 disabled:opacity-40"
              >
                <Lightbulb className="h-4 w-4" />
                힌트
              </button>
            )}

            <button
              type="submit"
              disabled={gameState !== 'PLAYING' || inputValue.trim().length === 0}
              className="h-12 shrink-0 whitespace-nowrap rounded-xl bg-amber-400 px-5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              입력
            </button>
          </form>
        </footer>
      )}

      {/* Full-window drag-and-drop overlay on title screen */}
      {windowDragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-sm">
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-amber-400 bg-[#0f1d2a]/90 px-12 py-10 text-center">
            <Upload className="h-10 w-10 text-amber-400" />
            <p className="mt-3 text-lg font-semibold text-slate-50">
              여기에 엑셀 파일을 놓아주세요
            </p>
            <p className="mt-1 text-xs text-slate-300">.xlsx, .xls, .csv 지원</p>
          </div>
        </div>
      )}

      {/* Modals */}
      {showWordbookModal && (
        <WordbookModal
          wordbooks={allWordbooks}
          activeId={activeWordbook.id}
          onSelect={(id) => setActiveWordbookId(id)}
          onDelete={handleDeleteWordbook}
          onOpenImport={() => {
            setShowWordbookModal(false);
            setPendingImportData(null);
            setImportInitialTab('file');
            setShowImportModal(true);
          }}
          onClose={() => setShowWordbookModal(false)}
        />
      )}

      {showImportModal && (
        <ExcelImportModal
          initialData={pendingImportData}
          initialTab={importInitialTab}
          onClose={() => {
            setShowImportModal(false);
            setPendingImportData(null);
          }}
          onImport={handleImportWordbook}
        />
      )}
    </div>
  );
}
