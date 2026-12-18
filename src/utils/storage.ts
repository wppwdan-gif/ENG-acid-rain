import type { BestRecord, Difficulty, GameMode, Wordbook } from '../types';

const KEYS = {
  customWordbooks: 'wordrain:customWordbooks:v1',
  activeWordbookId: 'wordrain:activeWordbookId:v1',
  mode: 'wordrain:mode:v1',
  difficulty: 'wordrain:difficulty:v1',
  showMeaningCue: 'wordrain:showMeaningCue:v1',
  muted: 'wordrain:muted:v1',
  bestRecord: 'wordrain:bestRecord:v1',
} as const;

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadCustomWordbooks(): Wordbook[] {
  const parsed = safeRead<unknown>(KEYS.customWordbooks, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is Wordbook => {
    if (!item || typeof item !== 'object') return false;
    const wb = item as Wordbook;
    return (
      typeof wb.id === 'string' &&
      typeof wb.name === 'string' &&
      Array.isArray(wb.entries) &&
      wb.entries.length > 0
    );
  });
}

export function saveCustomWordbooks(wordbooks: Wordbook[]): boolean {
  return safeWrite(KEYS.customWordbooks, wordbooks);
}

export function loadActiveWordbookId(fallback: string): string {
  const value = safeRead<string | null>(KEYS.activeWordbookId, null);
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export function saveActiveWordbookId(id: string): void {
  safeWrite(KEYS.activeWordbookId, id);
}

export function loadMode(): GameMode {
  const value = safeRead<string>(KEYS.mode, 'type_en');
  if (value === 'type_en' || value === 'recall_en' || value === 'type_ko') {
    return value;
  }
  return 'type_en';
}

export function saveMode(mode: GameMode): void {
  safeWrite(KEYS.mode, mode);
}

export function loadDifficulty(): Difficulty {
  const value = safeRead<string>(KEYS.difficulty, 'normal');
  if (value === 'easy' || value === 'normal' || value === 'hard') {
    return value;
  }
  return 'normal';
}

export function saveDifficulty(difficulty: Difficulty): void {
  safeWrite(KEYS.difficulty, difficulty);
}

export function loadShowMeaningCue(): boolean {
  return safeRead<boolean>(KEYS.showMeaningCue, true);
}

export function saveShowMeaningCue(show: boolean): void {
  safeWrite(KEYS.showMeaningCue, show);
}

export function loadMuted(): boolean {
  return safeRead<boolean>(KEYS.muted, false);
}

export function saveMuted(muted: boolean): void {
  safeWrite(KEYS.muted, muted);
}

export function loadBestRecord(): BestRecord | null {
  const record = safeRead<BestRecord | null>(KEYS.bestRecord, null);
  if (record && typeof record.score === 'number' && typeof record.stage === 'number') {
    return record;
  }
  return null;
}

export function saveBestRecord(record: BestRecord): void {
  safeWrite(KEYS.bestRecord, record);
}
