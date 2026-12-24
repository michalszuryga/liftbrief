import { LIFTBRIEF_NOTE_PREFIX } from "./types";

/**
 * Words that mean "something hurt". Whole words only: matching substrings turned
 * "reached 8 reps" (ache) and "keep core tight" into injury warnings.
 * English first, plus the few words Spanish- and Polish-speaking lifters use.
 */
const PAIN =
  /(?<!\p{L})(pain(ful|s)?|hurts?|hurting|ach(e|es|ed|ing|y)|tweak(ed|y)?|strain(ed)?|sore|injur(y|ed)|discomfort|pinch(ed|es|ing)?|impingement|twinge|flare[- ]?up|dolor|molestias?|lesi[oó]n|b[oó]l|boli|bolało|kontuzja)(?!\p{L})/iu;

/** "felt tight" is a warning, "stay tight" is a cue. */
const FELT_OFF =
  /(?<!\p{L})(felt|feels|feeling|was|is|a bit|slightly|little)\s+((a|bit|little|slightly|very|really|too)\s+)*(tight|off|weird|unstable|clicky)(?!\p{L})/iu;

const NEGATED =
  /(?<!\p{L})(no|zero|without|not|sin|bez|don'?t|didn'?t|doesn'?t)\s+((any|more|longer|feel(ing)?|a)\s+)*(pain(ful)?|hurts?|discomfort|ach(e|es|ing|y)|sore|dolor|molestias?|b[oó]lu|boli|tight|off)(?!\p{L})|(pain|ache)[- ]?free/giu;

export function mentionsPain(note: string): boolean {
  const text = note.replace(NEGATED, " ");
  return PAIN.test(text) || FELT_OFF.test(text);
}

export function isLiftBriefNote(content: string): boolean {
  return content.trim().startsWith(LIFTBRIEF_NOTE_PREFIX);
}

/** Trim, drop our own notes, drop duplicates (ignoring case). */
export function cleanNotes(notes: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of notes) {
    const text = raw?.trim();
    if (!text || isLiftBriefNote(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

export function shorten(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** A note inside a sentence of ours, which brings its own full stop. */
export function quote(text: string): string {
  return `“${shorten(text).replace(/\.$/, "")}”`;
}
