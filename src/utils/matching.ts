import type { GameMode, WordEntry } from '../types';

export function normalizeEnglish(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

const PARTICLE_SLASH_PLACEHOLDER = '__P__';

const PARTICLE_SLASH_RE =
  /([을를이가은는와과로에])\/(를|을|가|이|는|은|과|와|으로|로|에게|에서|야|나|이랑)/g;

const POS_WORDS =
  '(?:타동사|자동사|형용사|전치사|접속사|대명사|감탄사|관용어|관용구|구동사|명사|동사|부사|관사|수사|조사|자동|타동|숙어|명|동|형|부|전|접|대|감|관|자|타|interj|prep|conj|pron|adj|adv|aux|art|phr|int|vt|vi|ad|n|v|a)';

const BRACKET_POS_RE = new RegExp(`[\\[(（]\\s*${POS_WORDS}\\.?\\s*[\\])）]`, 'gi');
const INLINE_POS_RE = new RegExp(
  `(?:^|\\s)${POS_WORDS}\\s*[.):](?=\\s|[가-힣~〜…(]|$)`,
  'gi'
);
const NUMBERED_MARKER_RE = /(?:^|\s)\(?\d{1,2}\s*[.)](?=\s|[가-힣A-Za-z~〜…([[]|$)/g;
const PAREN_NUMBER_RE = /\(\s*\d{1,2}\s*\)/g;
const CIRCLED_NUMBER_RE = /[①-⑳]/g;
const MEANING_DELIMITERS_RE = /(?:\r?\n|\t|\s{2,}|[,，、;；/／|｜·ㆍ•∙・]|\s+[&+]\s+)/g;

const LEADING_TILDE_PARTICLE_RE =
  /^(?:[~〜…⋯-]+\s*(?:(?:을|를|이|가|은|는|와|과|에|에게|에게서|에서|의|로|으로|로부터|부터|까지|처럼|보다|과|와)(?:\/(?:을|를|이|가|은|는|와|과|에|에게|으로|로|에서))?)?\s*)+/;

const NON_VERB_DA_WORDS = new Set(['다', '보다', '마다', '바다', '그다', '모다', '게다가']);

const BARE_PARTICLES = new Set([
  '을',
  '를',
  '이',
  '가',
  '은',
  '는',
  '와',
  '과',
  '에',
  '에게',
  '의',
  '로',
  '으로',
  '에서',
  '까지',
  '부터',
  '을/를',
  '를/을',
  '이/가',
  '은/는',
  '와/과',
  '에/에게',
  '로/으로',
]);

function cleanKoreanText(value: string): string {
  return value
    .replace(/[~〜…⋯·ㆍ•∙・,，、;；|｜.,!?'"“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeKoreanToken(value: string): string {
  const withoutParens = value
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/（[^）]*）/g, ' ');
  return cleanKoreanText(withoutParens);
}

/**
 * Splits a single-space-separated chunk of complete Korean verbs/adjectives
 * ending in '~다' (e.g. "성취하다 달성하다" or "명확히 하다 분명히 하다")
 * while keeping phrases like "보다 빠른" or "바다 위의" untouched.
 */
function splitSpaceSeparatedVerbs(chunk: string): string[] {
  const trimmed = chunk.trim();
  if (!trimmed || !trimmed.endsWith('다')) return [trimmed];

  const words = trimmed.split(/\s+/);
  if (words.length < 2) return [trimmed];

  const parts: string[] = [];
  let current: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    current.push(w);
    const isLast = i === words.length - 1;
    const stripped = w.replace(/[^\uAC00-\uD7A3]/g, '');
    const isAuxiliaryEnd = (stripped === '하다' || stripped === '되다') && current.length >= 2;
    const isStandaloneVerbEnd =
      stripped !== '하다' &&
      stripped !== '되다' &&
      stripped.length >= 2 &&
      stripped.endsWith('다') &&
      !NON_VERB_DA_WORDS.has(stripped);
    if (!isLast && (isAuxiliaryEnd || isStandaloneVerbEnd)) {
      parts.push(current.join(' '));
      current = [];
    }
  }

  if (current.length > 0) {
    parts.push(current.join(' '));
  }

  return parts.length > 1 ? parts : [trimmed];
}

function addKoreanVariants(rawChunk: string, target: Set<string>, allowBare: boolean): void {
  const add = (candidate: string) => {
    const cleaned = cleanKoreanText(candidate);
    if (!cleaned) return;
    if (!allowBare && BARE_PARTICLES.has(cleaned)) return;
    target.add(cleaned);
    const compact = cleaned.replace(/\s+/g, '');
    if (compact) target.add(compact);
  };

  // Base form without parenthetical qualifiers
  const stripped = rawChunk
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .trim();

  add(stripped);

  // Strip leading placeholder markers such as "~을/를 ", "~에 ", "~ "
  const withoutTilde = stripped.replace(LEADING_TILDE_PARTICLE_RE, '').trim();
  if (withoutTilde && withoutTilde !== stripped) {
    add(withoutTilde);
  }

  // Expand compact optional suffixes like "명확(한)" -> "명확한", "지속(하다)" -> "지속하다"
  const expanded = rawChunk
    .replace(/([가-힣])\(([가-힣]{1,3})\)/g, '$1$2')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .trim();
  if (expanded && expanded !== stripped) {
    add(expanded);
    const expandedNoTilde = expanded.replace(LEADING_TILDE_PARTICLE_RE, '').trim();
    if (expandedNoTilde) add(expandedNoTilde);
  }
}

export function splitKoreanMeanings(raw: string): string[] {
  if (!raw || !raw.trim()) return [];

  const marked = raw
    .replace(PARTICLE_SLASH_RE, `$1${PARTICLE_SLASH_PLACEHOLDER}$2`)
    .replace(CIRCLED_NUMBER_RE, '\n')
    .replace(PAREN_NUMBER_RE, '\n')
    .replace(BRACKET_POS_RE, '\n')
    .replace(NUMBERED_MARKER_RE, '\n')
    .replace(INLINE_POS_RE, '\n')
    .replace(MEANING_DELIMITERS_RE, '\n');

  const rawChunks = marked
    .split('\n')
    .map((part) => part.replaceAll(PARTICLE_SLASH_PLACEHOLDER, '/').trim())
    .filter((part) => part.length > 0);

  const result: string[] = [];
  for (const chunk of rawChunks) {
    for (const sub of splitSpaceSeparatedVerbs(chunk)) {
      if (sub) result.push(sub);
    }
  }
  return result;
}

export function getAcceptedAnswers(entry: WordEntry, mode: GameMode): string[] {
  if (mode === 'type_ko') {
    const raw = entry.meaning ?? '';
    const unique = new Set<string>();
    const chunks = splitKoreanMeanings(raw);

    for (const chunk of chunks) {
      addKoreanVariants(chunk, unique, chunks.length === 1);
    }

    // Keep full normalized meaning so typing the entire cell also passes
    const full = normalizeKoreanToken(raw);
    if (full.length > 0) {
      unique.add(full);
      const compactFull = full.replace(/\s+/g, '');
      if (compactFull.length > 0) unique.add(compactFull);
    }

    return Array.from(unique);
  }
  return [normalizeEnglish(entry.word)];
}

export function matchesAnswer(input: string, entry: WordEntry, mode: GameMode): boolean {
  if (mode === 'type_ko') {
    const normalized = normalizeKoreanToken(input);
    if (!normalized) return false;
    const compact = normalized.replace(/\s+/g, '');
    const accepted = getAcceptedAnswers(entry, mode);
    return accepted.includes(normalized) || accepted.includes(compact);
  }
  const normalized = normalizeEnglish(input);
  if (!normalized) return false;
  return normalized === normalizeEnglish(entry.word);
}

/**
 * Returns the number of characters at the start of the visible droplet text
 * matching the current input buffer (used for crisp live prefix highlighting).
 */
export function getPrefixMatchLength(
  input: string,
  entry: WordEntry,
  mode: GameMode
): number {
  const trimmed = input.trimStart();
  if (!trimmed) return 0;

  if (mode === 'type_en') {
    const target = entry.word;
    const query = trimmed.replace(/\s+/g, ' ').toLowerCase();
    const targetLower = target.toLowerCase();
    if (targetLower.startsWith(query)) {
      return Math.min(query.length, target.length);
    }
    return 0;
  }

  return 0;
}

export function isPartialTargetMatch(
  input: string,
  entry: WordEntry,
  mode: GameMode
): boolean {
  const trimmed = input.trimStart();
  if (!trimmed) return false;

  if (mode === 'type_en') {
    return entry.word.toLowerCase().startsWith(trimmed.toLowerCase());
  }

  if (mode === 'recall_en') {
    return entry.word.toLowerCase() === trimmed.trim().toLowerCase();
  }

  return matchesAnswer(trimmed, entry, mode);
}

export function hasUsableMeanings(entries: WordEntry[]): boolean {
  return entries.some((entry) => entry.meaning.trim().length > 0);
}
