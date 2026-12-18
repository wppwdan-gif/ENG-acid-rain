export interface WordEntry {
  word: string;
  meaning: string;
}

export interface Wordbook {
  id: string;
  name: string;
  description?: string;
  entries: WordEntry[];
  builtIn?: boolean;
  createdAt: number;
  sourceFileName?: string;
}

/**
 * - 'type_en': English word falls (optional Korean hint underneath); player types English word.
 * - 'recall_en': Korean meaning falls; player types matching English word.
 * - 'type_ko': English word falls; player types Korean meaning.
 */
export type GameMode = 'type_en' | 'recall_en' | 'type_ko';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type DropKind = 'normal' | 'heal' | 'slow' | 'clear';

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  summary: string;
  lives: number;
  baseSpeed: number; // px per second
  speedPerStage: number;
  maxSpeed: number;
  baseSpawnMs: number;
  spawnDropPerStage: number;
  minSpawnMs: number;
  maxConcurrent: number;
  scoreMultiplier: number;
}

export interface ModeOption {
  id: GameMode;
  label: string;
  shortDesc: string;
  inputPlaceholder: string;
  requiresMeaning: boolean;
}

export interface HudSnapshot {
  score: number;
  stage: number;
  lives: number;
  maxLives: number;
  combo: number;
  maxCombo: number;
  cleared: number;
  hits: number;
  attempts: number;
  slowRemainingMs: number;
  wordsInStage: number;
  stageTarget: number;
}

export interface GameResult {
  score: number;
  stage: number;
  cleared: number;
  maxCombo: number;
  accuracy: number;
  missed: WordEntry[];
  isNewBest: boolean;
  wordbookName: string;
  isReviewRound: boolean;
}

export interface BestRecord {
  score: number;
  stage: number;
  updatedAt: number;
}

export interface ParsedWorkbookData {
  suggestedName: string;
  sourceFileName?: string;
  sheets: Record<string, string[][]>;
  sheetNames: string[];
}

export interface ColumnMapping {
  sheetName: string;
  hasHeader: boolean;
  wordCol: number;
  meaningCol: number; // -1 means none
  deduplicate: boolean;
}

export interface ExtractedWords {
  entries: WordEntry[];
  skippedEmpty: number;
  skippedDuplicates: number;
  meaningCount: number;
}

export interface SubmitOutcome {
  matched: boolean;
  clearedWord?: WordEntry;
  kind?: DropKind;
  points?: number;
}
