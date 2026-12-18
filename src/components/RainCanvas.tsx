import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { DIFFICULTY_CONFIG, STAGE_CLEAR_TARGET } from '../data/defaultWordbooks';
import type {
  Difficulty,
  DropKind,
  GameMode,
  GameState,
  HudSnapshot,
  SubmitOutcome,
  WordEntry,
} from '../types';
import { getPrefixMatchLength, isPartialTargetMatch, matchesAnswer } from '../utils/matching';
import { sound } from '../utils/sound';

export interface RainCanvasHandle {
  startNewGame: (entries: WordEntry[], mode: GameMode, difficulty: Difficulty) => void;
  submitInput: (rawInput: string) => SubmitOutcome;
  triggerHint: () => boolean;
}

interface RainCanvasProps {
  gameState: GameState;
  mode: GameMode;
  difficulty: Difficulty;
  showMeaningCue: boolean;
  currentInput: string;
  topInset: number;
  bottomInset: number;
  onHudChange: (snapshot: HudSnapshot) => void;
  onStageUp: (stage: number) => void;
  onWordMissed: (entry: WordEntry) => void;
  onPowerUp: (label: string) => void;
  onGameOver: (summary: {
    score: number;
    stage: number;
    cleared: number;
    hits: number;
    maxCombo: number;
    attempts: number;
    missed: WordEntry[];
  }) => void;
}

interface AmbientRaindrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
}

interface FallingDrop {
  id: number;
  entry: WordEntry;
  kind: DropKind;
  x: number; // center x
  y: number; // vertical center y
  width: number;
  height: number;
  speedFactor: number;
  hintReveal: number; // revealed letters in recall_en mode
  spawnAge: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
}

interface SplashRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface WaterRipple {
  x: number;
  age: number;
  maxAge: number;
  amplitude: number;
  color: string;
}

interface BeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

interface EngineState {
  runningMode: GameMode;
  runningDifficulty: Difficulty;
  pool: WordEntry[];
  bag: WordEntry[];
  drops: FallingDrop[];
  nextId: number;
  spawnTimerMs: number;
  score: number;
  stage: number;
  wordsInStage: number;
  lives: number;
  maxLives: number;
  combo: number;
  maxCombo: number;
  cleared: number;
  hits: number;
  attempts: number;
  missed: WordEntry[];
  slowRemainingMs: number;
  shakeMs: number;
  shakeIntensity: number;
  waterFlash: number; // 0..1 warm coral flash on impact
  clearFlash: number; // 0..1 soft amber flash on clear-all
  lastSlowHudBucket: number;
  particles: Particle[];
  rings: SplashRing[];
  ripples: WaterRipple[];
  beams: BeamEffect[];
  floatingTexts: FloatingText[];
  gameOverTriggered: boolean;
}

const SLOW_DURATION_MS = 5200;

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getComboMultiplier(combo: number): number {
  if (combo >= 20) return 2;
  if (combo >= 12) return 1.6;
  if (combo >= 6) return 1.3;
  if (combo >= 3) return 1.15;
  return 1;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return text.slice(0, Math.max(1, low)) + ellipsis;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function buildHintMask(word: string, revealCount: number): string {
  if (revealCount <= 0) return '';
  let revealed = 0;
  return Array.from(word)
    .map((ch) => {
      if (ch === ' ' || ch === '-' || ch === "'") return ch;
      if (revealed < revealCount) {
        revealed++;
        return ch;
      }
      return '_';
    })
    .join(' ');
}

function createInitialEngine(mode: GameMode, difficulty: Difficulty): EngineState {
  const cfg = DIFFICULTY_CONFIG[difficulty];
  return {
    runningMode: mode,
    runningDifficulty: difficulty,
    pool: [],
    bag: [],
    drops: [],
    nextId: 1,
    spawnTimerMs: 350,
    score: 0,
    stage: 1,
    wordsInStage: 0,
    lives: cfg.lives,
    maxLives: cfg.lives,
    combo: 0,
    maxCombo: 0,
    cleared: 0,
    hits: 0,
    attempts: 0,
    missed: [],
    slowRemainingMs: 0,
    shakeMs: 0,
    shakeIntensity: 0,
    waterFlash: 0,
    clearFlash: 0,
    lastSlowHudBucket: 0,
    particles: [],
    rings: [],
    ripples: [],
    beams: [],
    floatingTexts: [],
    gameOverTriggered: false,
  };
}

export const RainCanvas = forwardRef<RainCanvasHandle, RainCanvasProps>(function RainCanvas(
  {
    gameState,
    mode,
    difficulty,
    showMeaningCue,
    currentInput,
    topInset,
    bottomInset,
    onHudChange,
    onStageUp,
    onWordMissed,
    onPowerUp,
    onGameOver,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 1280, height: 720, dpr: 1 });
  const ambientRef = useRef<AmbientRaindrop[]>([]);
  const engineRef = useRef<EngineState>(createInitialEngine(mode, difficulty));
  const reducedMotionRef = useRef(false);

  const propsRef = useRef({
    gameState,
    showMeaningCue,
    currentInput,
    topInset,
    bottomInset,
    onHudChange,
    onStageUp,
    onWordMissed,
    onPowerUp,
    onGameOver,
  });

  useEffect(() => {
    propsRef.current = {
      gameState,
      showMeaningCue,
      currentInput,
      topInset,
      bottomInset,
      onHudChange,
      onStageUp,
      onWordMissed,
      onPowerUp,
      onGameOver,
    };
  }, [
    gameState,
    showMeaningCue,
    currentInput,
    topInset,
    bottomInset,
    onHudChange,
    onStageUp,
    onWordMissed,
    onPowerUp,
    onGameOver,
  ]);

  const emitHud = (eng: EngineState) => {
    propsRef.current.onHudChange({
      score: eng.score,
      stage: eng.stage,
      lives: eng.lives,
      maxLives: eng.maxLives,
      combo: eng.combo,
      maxCombo: eng.maxCombo,
      cleared: eng.cleared,
      hits: eng.hits,
      attempts: eng.attempts,
      slowRemainingMs: eng.slowRemainingMs,
      wordsInStage: eng.wordsInStage,
      stageTarget: STAGE_CLEAR_TARGET,
    });
  };

  const spawnBurst = (
    eng: EngineState,
    x: number,
    y: number,
    color: string,
    count = 14,
    upwardBias = 0
  ) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 55 + Math.random() * 140;
      eng.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - upwardBias,
        radius: 1.6 + Math.random() * 2.4,
        color,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.28,
        gravity: 260,
      });
    }
    eng.rings.push({
      x,
      y,
      radius: 10,
      maxRadius: 56,
      color,
      life: 0,
      maxLife: 0.36,
    });
  };

  const measureDrop = (
    ctx: CanvasRenderingContext2D | null,
    entry: WordEntry,
    runMode: GameMode,
    kind: DropKind,
    showCue: boolean,
    viewportWidth: number
  ): { width: number; height: number } => {
    const primary = runMode === 'recall_en' ? entry.meaning : entry.word;
    const secondary = runMode === 'type_en' && showCue && entry.meaning ? entry.meaning : '';
    const maxPlaqueW = Math.max(150, Math.min(290, viewportWidth - 40));

    let primaryW = primary.length * (runMode === 'recall_en' ? 14 : 10);
    let secondaryW = secondary.length * 10;

    if (ctx) {
      ctx.font =
        runMode === 'recall_en'
          ? '600 16px "Noto Sans KR", "Plus Jakarta Sans", sans-serif'
          : '600 17px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
      primaryW = ctx.measureText(primary).width;
      if (secondary) {
        ctx.font = '400 12px "Noto Sans KR", sans-serif';
        secondaryW = ctx.measureText(secondary).width;
      }
    }

    const contentW = Math.max(primaryW, Math.min(secondaryW, maxPlaqueW - 28));
    const minW = kind === 'normal' ? 76 : 96;
    const width = Math.min(maxPlaqueW, Math.max(minW, Math.ceil(contentW) + 32));
    const hasTag = kind !== 'normal';
    const hasSub = secondary.length > 0;
    const height = 40 + (hasSub ? 17 : 0) + (hasTag ? 15 : 0);
    return { width, height };
  };

  const drawNextWord = (eng: EngineState): WordEntry | null => {
    if (eng.pool.length === 0) return null;
    if (eng.bag.length === 0) {
      eng.bag = shuffle(eng.pool);
    }

    const activeWords = new Set(eng.drops.map((d) => d.entry.word.toLowerCase()));
    const activeMeanings = new Set(
      eng.drops.map((d) => d.entry.meaning.trim().toLowerCase()).filter(Boolean)
    );

    const pickIdx = eng.bag.findIndex((candidate) => {
      const wKey = candidate.word.toLowerCase();
      if (activeWords.has(wKey)) return false;
      if (
        (eng.runningMode === 'recall_en' || eng.runningMode === 'type_ko') &&
        candidate.meaning.trim() &&
        activeMeanings.has(candidate.meaning.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });

    if (pickIdx !== -1) {
      const [chosen] = eng.bag.splice(pickIdx, 1);
      return chosen;
    }

    // If every remaining bag entry is currently on screen, allow a repeat only when deck is tiny
    if (eng.pool.length <= eng.drops.length) {
      return eng.bag.pop() ?? null;
    }

    eng.bag = shuffle(eng.pool);
    const retryIdx = eng.bag.findIndex((c) => !activeWords.has(c.word.toLowerCase()));
    if (retryIdx !== -1) {
      return eng.bag.splice(retryIdx, 1)[0];
    }
    return eng.bag.pop() ?? null;
  };

  const spawnDrop = (eng: EngineState) => {
    const cfg = DIFFICULTY_CONFIG[eng.runningDifficulty];
    if (eng.drops.length >= cfg.maxConcurrent) return;

    const entry = drawNextWord(eng);
    if (!entry) return;

    let kind: DropKind = 'normal';
    const hasSpecialOnScreen = eng.drops.some((d) => d.kind !== 'normal');
    if (eng.cleared >= 4 && !hasSpecialOnScreen && Math.random() < 0.13) {
      const options: DropKind[] = ['slow', 'clear'];
      if (eng.lives < eng.maxLives) {
        options.push('heal', 'heal');
      }
      kind = options[Math.floor(Math.random() * options.length)];
    }

    const { width: viewW } = sizeRef.current;
    const ctx = canvasRef.current?.getContext('2d') ?? null;
    const { width, height } = measureDrop(
      ctx,
      entry,
      eng.runningMode,
      kind,
      propsRef.current.showMeaningCue,
      viewW
    );

    const horizontalPad = Math.max(18, width / 2 + 16);
    const minX = horizontalPad;
    const maxX = Math.max(minX, viewW - horizontalPad);

    const startY = propsRef.current.topInset + height / 2 + 10;

    // Pick horizontal slot farthest from nearby upper droplets to avoid overlap
    let bestX = (minX + maxX) / 2;
    let bestScore = -Infinity;
    const candidates = 18;
    const upperDrops = eng.drops.filter((d) => d.y < startY + 230);

    if (upperDrops.length === 0) {
      bestX = minX + Math.random() * (maxX - minX);
    } else {
      for (let i = 0; i < candidates; i++) {
        const t = (i + 0.15 + Math.random() * 0.7) / candidates;
        const cx = minX + t * (maxX - minX);
        let minClearance = Infinity;
        for (const other of upperDrops) {
          const dx = Math.abs(cx - other.x) - (width + other.width) / 2;
          const dy = Math.max(0, other.y - startY);
          const clearance = dx + dy * 0.65;
          if (clearance < minClearance) minClearance = clearance;
        }
        if (minClearance > bestScore) {
          bestScore = minClearance;
          bestX = cx;
        }
      }
    }

    // Slightly slower for long words so they feel fair
    const lengthRelief = Math.max(0.84, 1.04 - entry.word.length * 0.012);
    const jitter = 0.92 + Math.random() * 0.16;

    eng.drops.push({
      id: eng.nextId++,
      entry,
      kind,
      x: bestX,
      y: startY,
      width,
      height,
      speedFactor: lengthRelief * jitter,
      hintReveal: 0,
      spawnAge: 0,
    });
  };

  useImperativeHandle(ref, () => ({
    startNewGame(entries: WordEntry[], nextMode: GameMode, nextDifficulty: Difficulty) {
      const next = createInitialEngine(nextMode, nextDifficulty);
      const eligible =
        nextMode === 'type_en'
          ? entries
          : entries.filter((item) => item.meaning.trim().length > 0);
      next.pool = eligible.length > 0 ? [...eligible] : [...entries];
      next.bag = shuffle(next.pool);
      engineRef.current = next;
      // Drop the first word right away so play starts briskly
      spawnDrop(next);
      next.spawnTimerMs = DIFFICULTY_CONFIG[nextDifficulty].baseSpawnMs * 0.68;
      emitHud(next);
    },

    submitInput(rawInput: string): SubmitOutcome {
      const eng = engineRef.current;
      if (propsRef.current.gameState !== 'PLAYING' || eng.gameOverTriggered) {
        return { matched: false };
      }

      const trimmed = rawInput.trim();
      if (!trimmed) return { matched: false };

      eng.attempts += 1;

      // Match the lowest (most urgent) droplet first
      let targetIdx = -1;
      let lowestY = -Infinity;
      for (let i = 0; i < eng.drops.length; i++) {
        const drop = eng.drops[i];
        if (matchesAnswer(trimmed, drop.entry, eng.runningMode)) {
          if (drop.y > lowestY) {
            lowestY = drop.y;
            targetIdx = i;
          }
        }
      }

      if (targetIdx === -1) {
        eng.combo = 0;
        sound.playWrong();
        emitHud(eng);
        return { matched: false };
      }

      const [hit] = eng.drops.splice(targetIdx, 1);
      const { width: viewW, height: viewH } = sizeRef.current;
      const waterY = viewH - propsRef.current.bottomInset;
      const cfg = DIFFICULTY_CONFIG[eng.runningDifficulty];

      eng.combo += 1;
      if (eng.combo > eng.maxCombo) eng.maxCombo = eng.combo;
      eng.cleared += 1;
      eng.hits += 1;
      eng.wordsInStage += 1;

      const basePoints = 80 + Math.min(80, hit.entry.word.length * 6);
      const comboMult = getComboMultiplier(eng.combo);
      const points = Math.round(basePoints * comboMult * cfg.scoreMultiplier);
      eng.score += points;

      const beamColor =
        hit.kind === 'heal'
          ? '#34D399'
          : hit.kind === 'slow'
            ? '#38BDF8'
            : '#FBBF24';

      eng.beams.push({
        x1: viewW / 2,
        y1: waterY,
        x2: hit.x,
        y2: hit.y,
        color: beamColor,
        life: 0,
        maxLife: 0.22,
      });
      spawnBurst(eng, hit.x, hit.y, beamColor, hit.kind === 'clear' ? 22 : 14);
      eng.floatingTexts.push({
        x: hit.x,
        y: hit.y - 8,
        text: `+${points}`,
        color: beamColor,
        life: 0,
        maxLife: 0.78,
        size: 16,
      });

      sound.playHit(eng.combo, hit.kind);

      // Apply power-up effects
      if (hit.kind === 'heal') {
        if (eng.lives < eng.maxLives) {
          eng.lives += 1;
          propsRef.current.onPowerUp('보호막이 1칸 회복되었습니다.');
          eng.floatingTexts.push({
            x: hit.x,
            y: hit.y - 30,
            text: '보호막 +1',
            color: '#6EE7B7',
            life: 0,
            maxLife: 0.95,
            size: 13,
          });
        } else {
          eng.score += 150;
          eng.floatingTexts.push({
            x: hit.x,
            y: hit.y - 30,
            text: '보너스 +150',
            color: '#6EE7B7',
            life: 0,
            maxLife: 0.95,
            size: 13,
          });
        }
      } else if (hit.kind === 'slow') {
        eng.slowRemainingMs = SLOW_DURATION_MS;
        propsRef.current.onPowerUp('5초 동안 낙하 속도가 느려집니다.');
        eng.floatingTexts.push({
          x: hit.x,
          y: hit.y - 30,
          text: '감속 활성화',
          color: '#7DD3FC',
          life: 0,
          maxLife: 0.95,
          size: 13,
        });
      } else if (hit.kind === 'clear') {
        eng.clearFlash = 0.28;
        const swept = eng.drops.splice(0, eng.drops.length);
        let sweepBonus = 0;
        for (const extra of swept) {
          const extraPts = Math.round(60 * cfg.scoreMultiplier);
          sweepBonus += extraPts;
          eng.cleared += 1;
          eng.wordsInStage += 1;
          spawnBurst(eng, extra.x, extra.y, '#FCD34D', 10);
          eng.floatingTexts.push({
            x: extra.x,
            y: extra.y,
            text: `+${extraPts}`,
            color: '#FDE68A',
            life: 0,
            maxLife: 0.72,
            size: 14,
          });
        }
        eng.score += sweepBonus;
        propsRef.current.onPowerUp(
          swept.length > 0
            ? `화면의 단어 ${swept.length}개를 모두 제거했습니다.`
            : '전체 소거 발동!'
        );
      }

      // Advance stage every STAGE_CLEAR_TARGET words
      while (eng.wordsInStage >= STAGE_CLEAR_TARGET) {
        eng.wordsInStage -= STAGE_CLEAR_TARGET;
        eng.stage += 1;
        sound.playStageUp();
        propsRef.current.onStageUp(eng.stage);
      }

      // Avoid dead-air pause when board becomes completely empty
      if (eng.drops.length === 0) {
        eng.spawnTimerMs = Math.min(eng.spawnTimerMs, 420);
      }

      emitHud(eng);
      return {
        matched: true,
        clearedWord: hit.entry,
        kind: hit.kind,
        points,
      };
    },

    triggerHint(): boolean {
      const eng = engineRef.current;
      if (propsRef.current.gameState !== 'PLAYING' || eng.drops.length === 0) return false;
      if (eng.runningMode !== 'recall_en') return false;

      // Reveal next letter of the lowest droplet that still has hidden letters
      const sorted = [...eng.drops].sort((a, b) => b.y - a.y);
      const target = sorted[0];
      if (!target) return false;

      const lettersOnly = target.entry.word.replace(/[^A-Za-z]/g, '').length;
      const maxReveal = Math.max(1, Math.min(lettersOnly - 1, Math.ceil(lettersOnly * 0.6)));
      if (target.hintReveal >= maxReveal) return false;

      target.hintReveal += 1;
      // Ensure plaque height expands slightly for the hint row
      const hasSub = target.hintReveal > 0;
      const hasTag = target.kind !== 'normal';
      target.height = 40 + (hasSub ? 19 : 0) + (hasTag ? 15 : 0);
      return true;
    },
  }));

  useEffect(() => {
    const eng = engineRef.current;
    if (eng.drops.length === 0 || eng.runningMode !== 'type_en') return;
    const ctx = canvasRef.current?.getContext('2d') ?? null;
    const { width: viewW } = sizeRef.current;
    for (const drop of eng.drops) {
      const dims = measureDrop(ctx, drop.entry, eng.runningMode, drop.kind, showMeaningCue, viewW);
      drop.width = dims.width;
      drop.height = dims.height;
      const pad = drop.width / 2 + 12;
      drop.x = Math.max(pad, Math.min(viewW - pad, drop.x));
    }
  }, [showMeaningCue]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initAmbient = (w: number, h: number) => {
      const count = reducedMotionRef.current
        ? Math.min(28, Math.floor(w / 48))
        : Math.min(110, Math.max(42, Math.floor(w / 14)));
      const list: AmbientRaindrop[] = [];
      for (let i = 0; i < count; i++) {
        const depth = Math.random();
        list.push({
          x: Math.random() * (w + 160) - 80,
          y: Math.random() * h,
          len: 14 + depth * 28,
          speed: 260 + depth * 380,
          alpha: 0.06 + depth * 0.14,
          width: 0.7 + depth * 0.75,
        });
      }
      ambientRef.current = list;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, rect.width);
      const h = Math.max(320, rect.height);
      sizeRef.current = { width: w, height: h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (ambientRef.current.length === 0) {
        initAmbient(w, h);
      }

      // Clamp active droplets horizontally inside resized viewport
      for (const drop of engineRef.current.drops) {
        const pad = drop.width / 2 + 12;
        drop.x = Math.max(pad, Math.min(w - pad, drop.x));
      }
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      elapsed += dt;

      const { width, height } = sizeRef.current;
      const { gameState: state, currentInput: inputVal, showMeaningCue: showCue, bottomInset: bInset } =
        propsRef.current;
      const eng = engineRef.current;
      const isPlaying = state === 'PLAYING';
      const isPaused = state === 'PAUSED';
      const waterY = height - bInset;
      const slowFactor = isPlaying && eng.slowRemainingMs > 0 ? 0.38 : 1;

      // Update ambient rain
      const ambientRate = isPaused ? 0 : (state === 'TITLE_MENU' ? 0.55 : 0.95) * slowFactor;
      const windX = -32;
      for (const r of ambientRef.current) {
        r.y += r.speed * dt * ambientRate;
        r.x += windX * dt * ambientRate;
        if (r.y - r.len > height) {
          r.y = -r.len - Math.random() * 40;
          r.x = Math.random() * (width + 180) - 40;
        }
        if (r.x < -120) {
          r.x = width + 80;
        }
      }

      // Update gameplay simulation
      if (isPlaying && !eng.gameOverTriggered) {
        const cfg = DIFFICULTY_CONFIG[eng.runningDifficulty];

        if (eng.slowRemainingMs > 0) {
          eng.slowRemainingMs = Math.max(0, eng.slowRemainingMs - dt * 1000);
          const bucket = Math.ceil(eng.slowRemainingMs / 100);
          if (bucket !== eng.lastSlowHudBucket) {
            eng.lastSlowHudBucket = bucket;
            emitHud(eng);
          }
        }

        const stageSpeed = Math.min(
          cfg.maxSpeed,
          cfg.baseSpeed + (eng.stage - 1) * cfg.speedPerStage
        );
        const spawnInterval = Math.max(
          cfg.minSpawnMs,
          cfg.baseSpawnMs - (eng.stage - 1) * cfg.spawnDropPerStage
        );

        eng.spawnTimerMs -= dt * 1000 * (eng.slowRemainingMs > 0 ? 0.55 : 1);
        if (eng.spawnTimerMs <= 0) {
          spawnDrop(eng);
          eng.spawnTimerMs = spawnInterval * (0.88 + Math.random() * 0.24);
        }

        let hudDirty = false;

        for (let i = eng.drops.length - 1; i >= 0; i--) {
          const drop = eng.drops[i];
          drop.spawnAge += dt;
          drop.y += stageSpeed * drop.speedFactor * slowFactor * dt;

          if (drop.y + drop.height / 2 >= waterY) {
            eng.drops.splice(i, 1);
            eng.lives = Math.max(0, eng.lives - 1);
            eng.combo = 0;
            eng.waterFlash = 0.85;
            if (!reducedMotionRef.current) {
              eng.shakeMs = 240;
              eng.shakeIntensity = 6;
            }
            eng.ripples.push({
              x: drop.x,
              age: 0,
              maxAge: 1.25,
              amplitude: 7,
              color: '#F87171',
            });
            spawnBurst(eng, drop.x, waterY - 2, '#F87171', 16, 110);
            sound.playSplash();

            // Deduplicate missed words list while preserving order
            if (!eng.missed.some((m) => m.word.toLowerCase() === drop.entry.word.toLowerCase())) {
              eng.missed.push(drop.entry);
            }
            propsRef.current.onWordMissed(drop.entry);
            hudDirty = true;

            if (eng.lives <= 0 && !eng.gameOverTriggered) {
              eng.gameOverTriggered = true;
              sound.playGameOver();
              emitHud(eng);
              propsRef.current.onGameOver({
                score: eng.score,
                stage: eng.stage,
                cleared: eng.cleared,
                hits: eng.hits,
                maxCombo: eng.maxCombo,
                attempts: eng.attempts,
                missed: [...eng.missed],
              });
              break;
            }
          }
        }

        if (hudDirty && !eng.gameOverTriggered) {
          emitHud(eng);
        }
      }

      // Decay visual effects (continue softly in GAME_OVER so explosions settle)
      if (!isPaused) {
        if (eng.shakeMs > 0) eng.shakeMs = Math.max(0, eng.shakeMs - dt * 1000);
        if (eng.waterFlash > 0) eng.waterFlash = Math.max(0, eng.waterFlash - dt * 2.2);
        if (eng.clearFlash > 0) eng.clearFlash = Math.max(0, eng.clearFlash - dt * 1.4);

        for (let i = eng.particles.length - 1; i >= 0; i--) {
          const p = eng.particles[i];
          p.life += dt;
          if (p.life >= p.maxLife) {
            eng.particles.splice(i, 1);
            continue;
          }
          p.vy += p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }

        for (let i = eng.rings.length - 1; i >= 0; i--) {
          const r = eng.rings[i];
          r.life += dt;
          if (r.life >= r.maxLife) {
            eng.rings.splice(i, 1);
            continue;
          }
          const t = r.life / r.maxLife;
          r.radius = 10 + (r.maxRadius - 10) * (1 - Math.pow(1 - t, 3));
        }

        for (let i = eng.ripples.length - 1; i >= 0; i--) {
          const rp = eng.ripples[i];
          rp.age += dt;
          if (rp.age >= rp.maxAge) eng.ripples.splice(i, 1);
        }

        for (let i = eng.beams.length - 1; i >= 0; i--) {
          const b = eng.beams[i];
          b.life += dt;
          if (b.life >= b.maxLife) eng.beams.splice(i, 1);
        }

        for (let i = eng.floatingTexts.length - 1; i >= 0; i--) {
          const ft = eng.floatingTexts[i];
          ft.life += dt;
          if (ft.life >= ft.maxLife) {
            eng.floatingTexts.splice(i, 1);
            continue;
          }
          ft.y -= 34 * dt;
        }
      }

      // === RENDER ===
      ctx.clearRect(0, 0, width, height);
      ctx.save();

      if (eng.shakeMs > 0 && !reducedMotionRef.current) {
        const mag = (eng.shakeMs / 240) * eng.shakeIntensity;
        ctx.translate(Math.sin(elapsed * 75) * mag, 0);
      }

      // 1. Ambient rain streaks
      ctx.lineCap = 'round';
      for (const r of ambientRef.current) {
        ctx.strokeStyle =
          eng.slowRemainingMs > 0 && (isPlaying || isPaused)
            ? `rgba(186, 230, 253, ${r.alpha * 1.1})`
            : `rgba(203, 213, 225, ${r.alpha})`;
        ctx.lineWidth = r.width;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - r.len * 0.09, r.y - r.len);
        ctx.stroke();
      }

      // 2. Subtle ice tint while slow power-up is active
      if ((isPlaying || isPaused) && eng.slowRemainingMs > 0) {
        const fade = Math.min(1, eng.slowRemainingMs / 600);
        const grad = ctx.createLinearGradient(0, 0, 0, waterY);
        grad.addColorStop(0, `rgba(56, 189, 248, ${0.1 * fade})`);
        grad.addColorStop(0.25, 'rgba(56, 189, 248, 0)');
        grad.addColorStop(0.8, 'rgba(56, 189, 248, 0)');
        grad.addColorStop(1, `rgba(56, 189, 248, ${0.14 * fade})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, waterY);
      }

      // 3. Soft flash when clear-all triggers
      if (eng.clearFlash > 0) {
        ctx.fillStyle = `rgba(251, 191, 36, ${eng.clearFlash * 0.45})`;
        ctx.fillRect(0, 0, width, height);
      }

      // 4. Beams from typing dock to cleared droplets
      for (const b of eng.beams) {
        const alpha = 1 - b.life / b.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha * 0.72;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2.5 * alpha + 0.8;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.restore();
      }

      // 5. Falling word droplets
      if (state === 'PLAYING' || state === 'PAUSED' || state === 'GAME_OVER') {
        const travelSpan = Math.max(120, waterY - propsRef.current.topInset);
        const dropAlphaGlobal = state === 'GAME_OVER' ? 0.35 : 1;

        for (const drop of eng.drops) {
          const progress = Math.max(
            0,
            Math.min(1, (drop.y - propsRef.current.topInset) / travelSpan)
          );
          const isDanger = progress > 0.82;
          const isWarning = progress > 0.66 && !isDanger;
          const isMatched =
            state === 'PLAYING' &&
            inputVal.trim().length > 0 &&
            isPartialTargetMatch(inputVal, drop.entry, eng.runningMode);
          const prefixLen =
            state === 'PLAYING'
              ? getPrefixMatchLength(inputVal, drop.entry, eng.runningMode)
              : 0;

          const entryFade = Math.min(1, drop.spawnAge / 0.18) * dropAlphaGlobal;
          const left = drop.x - drop.width / 2;
          const top = drop.y - drop.height / 2;

          // Subtle upward raindrop tail
          const tailGrad = ctx.createLinearGradient(drop.x, top - 34, drop.x, top);
          tailGrad.addColorStop(0, 'rgba(148, 163, 184, 0)');
          tailGrad.addColorStop(
            1,
            drop.kind === 'heal'
              ? 'rgba(52, 211, 153, 0.35)'
              : drop.kind === 'slow'
                ? 'rgba(56, 189, 248, 0.35)'
                : drop.kind === 'clear'
                  ? 'rgba(251, 191, 36, 0.4)'
                  : isDanger
                    ? 'rgba(248, 113, 113, 0.36)'
                    : 'rgba(203, 213, 225, 0.24)'
          );

          ctx.save();
          ctx.globalAlpha = entryFade;

          ctx.strokeStyle = tailGrad;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(drop.x, top - 34);
          ctx.lineTo(drop.x, top);
          ctx.stroke();

          // Plaque fill and border colors
          let bgColor = 'rgba(12, 23, 34, 0.88)';
          let borderColor = 'rgba(148, 163, 184, 0.36)';
          let borderWidth = 1.2;

          if (drop.kind === 'heal') {
            bgColor = 'rgba(9, 31, 29, 0.92)';
            borderColor = 'rgba(52, 211, 153, 0.82)';
            borderWidth = 1.5;
          } else if (drop.kind === 'slow') {
            bgColor = 'rgba(10, 29, 44, 0.92)';
            borderColor = 'rgba(56, 189, 248, 0.82)';
            borderWidth = 1.5;
          } else if (drop.kind === 'clear') {
            bgColor = 'rgba(34, 27, 13, 0.92)';
            borderColor = 'rgba(251, 191, 36, 0.88)';
            borderWidth = 1.6;
          } else if (isDanger) {
            bgColor = 'rgba(38, 17, 23, 0.92)';
            borderColor = 'rgba(248, 113, 113, 0.9)';
            borderWidth = 1.6;
          } else if (isWarning) {
            borderColor = 'rgba(251, 191, 36, 0.62)';
            borderWidth = 1.35;
          }

          if (isMatched) {
            borderColor = '#FBBF24';
            borderWidth = 2;
            bgColor = 'rgba(22, 32, 44, 0.96)';
          }

          ctx.shadowColor = isMatched
            ? 'rgba(251, 191, 36, 0.28)'
            : 'rgba(2, 6, 23, 0.45)';
          ctx.shadowBlur = isMatched ? 14 : 10;
          ctx.shadowOffsetY = 4;

          drawRoundedRect(ctx, left, top, drop.width, drop.height, 10);
          ctx.fillStyle = bgColor;
          ctx.fill();

          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = borderWidth;
          ctx.stroke();

          // Tiny teardrop crest at top center
          ctx.fillStyle = borderColor;
          ctx.beginPath();
          ctx.moveTo(drop.x, top - 4.5);
          ctx.lineTo(drop.x + 3.5, top + 0.5);
          ctx.lineTo(drop.x - 3.5, top + 0.5);
          ctx.closePath();
          ctx.fill();

          let cursorY = top + 11;

          // Explicit icon + text label for special power-up drops (never hue-only)
          if (drop.kind !== 'normal') {
            ctx.font = '600 10.5px "Noto Sans KR", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            if (drop.kind === 'heal') {
              ctx.fillStyle = '#6EE7B7';
              ctx.fillText('+ 회복', drop.x, cursorY - 3);
            } else if (drop.kind === 'slow') {
              ctx.fillStyle = '#7DD3FC';
              ctx.fillText('❄ 감속', drop.x, cursorY - 3);
            } else {
              ctx.fillStyle = '#FCD34D';
              ctx.fillText('★ 전체 소거', drop.x, cursorY - 3);
            }
            cursorY += 15;
          }

          // Primary word/meaning line
          const rawPrimary = eng.runningMode === 'recall_en' ? drop.entry.meaning : drop.entry.word;
          ctx.font =
            eng.runningMode === 'recall_en'
              ? '600 16px "Noto Sans KR", "Plus Jakarta Sans", sans-serif'
              : '600 17px "Plus Jakarta Sans", "Noto Sans KR", sans-serif';
          const maxTextW = drop.width - 26;
          const displayPrimary = truncateText(ctx, rawPrimary, maxTextW);
          ctx.textBaseline = 'top';

          if (prefixLen > 0 && eng.runningMode === 'type_en') {
            const visiblePrefixLen = Math.min(prefixLen, displayPrimary.length);
            const matchedPart = displayPrimary.slice(0, visiblePrefixLen);
            const restPart = displayPrimary.slice(visiblePrefixLen);
            const totalW = ctx.measureText(displayPrimary).width;
            const matchedW = ctx.measureText(matchedPart).width;
            const startX = drop.x - totalW / 2;

            ctx.textAlign = 'left';
            ctx.fillStyle = '#FBBF24';
            ctx.fillText(matchedPart, startX, cursorY);
            ctx.fillStyle = '#F8FAFC';
            ctx.fillText(restPart, startX + matchedW, cursorY);
          } else {
            ctx.textAlign = 'center';
            ctx.fillStyle = isMatched ? '#FDE68A' : '#F8FAFC';
            ctx.fillText(displayPrimary, drop.x, cursorY);
          }

          // Secondary caption (Korean meaning in type_en, or letter hint in recall_en)
          if (eng.runningMode === 'type_en' && showCue && drop.entry.meaning) {
            ctx.font = '400 12px "Noto Sans KR", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#94A3B8';
            const displaySub = truncateText(ctx, drop.entry.meaning, maxTextW);
            ctx.fillText(displaySub, drop.x, cursorY + 21);
          } else if (eng.runningMode === 'recall_en' && drop.hintReveal > 0) {
            ctx.font = '500 12px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#FCD34D';
            const mask = buildHintMask(drop.entry.word, drop.hintReveal);
            ctx.fillText(truncateText(ctx, mask, maxTextW), drop.x, cursorY + 22);
          }

          ctx.restore();
        }
      }

      // 6. Protective water horizon line during active play
      if ((state === 'PLAYING' || state === 'PAUSED') && bInset > 0) {
        const lifeRatio = eng.maxLives > 0 ? eng.lives / eng.maxLives : 0;
        const lowLives = lifeRatio <= 0.34;
        const waveGrad = ctx.createLinearGradient(0, waterY - 12, 0, waterY + 24);
        const tint =
          eng.waterFlash > 0.05
            ? `rgba(248, 113, 113, ${0.22 + eng.waterFlash * 0.25})`
            : lowLives
              ? 'rgba(248, 113, 113, 0.2)'
              : 'rgba(56, 189, 248, 0.16)';
        waveGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
        waveGrad.addColorStop(0.55, tint);
        waveGrad.addColorStop(1, 'rgba(10, 18, 26, 0.85)');

        ctx.beginPath();
        ctx.moveTo(0, waterY + 28);
        const step = 18;
        for (let x = 0; x <= width + step; x += step) {
          let y = waterY + Math.sin(x * 0.018 + elapsed * 2.1) * 1.6;
          for (const rp of eng.ripples) {
            const dist = Math.abs(x - rp.x);
            const waveFront = rp.age * 240;
            const spread = 68;
            if (Math.abs(dist - waveFront) < spread) {
              const env =
                (1 - rp.age / rp.maxAge) *
                Math.cos(((dist - waveFront) / spread) * (Math.PI / 2));
              y += Math.sin((dist - waveFront) * 0.18) * rp.amplitude * env;
            }
          }
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, waterY + 28);
        ctx.closePath();
        ctx.fillStyle = waveGrad;
        ctx.fill();

        // Crisp water rim stroke
        ctx.beginPath();
        for (let x = 0; x <= width + step; x += step) {
          let y = waterY + Math.sin(x * 0.018 + elapsed * 2.1) * 1.6;
          for (const rp of eng.ripples) {
            const dist = Math.abs(x - rp.x);
            const waveFront = rp.age * 240;
            const spread = 68;
            if (Math.abs(dist - waveFront) < spread) {
              const env =
                (1 - rp.age / rp.maxAge) *
                Math.cos(((dist - waveFront) / spread) * (Math.PI / 2));
              y += Math.sin((dist - waveFront) * 0.18) * rp.amplitude * env;
            }
          }
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          eng.waterFlash > 0.05
            ? `rgba(252, 165, 165, ${0.5 + eng.waterFlash * 0.45})`
            : lowLives
              ? 'rgba(248, 113, 113, 0.52)'
              : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // 7. Splash rings
      for (const r of eng.rings) {
        const alpha = 1 - r.life / r.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha * 0.65;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 1.8 * alpha + 0.5;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 8. Particles
      for (const p of eng.particles) {
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (0.4 + alpha * 0.6), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 9. Floating score/status text
      for (const ft of eng.floatingTexts) {
        const t = ft.life / ft.maxLife;
        const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = `600 ${ft.size}px "JetBrains Mono", "Noto Sans KR", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full"
    />
  );
});
