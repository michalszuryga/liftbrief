import { BodyArea, LIFTBRIEF_NOTE_PREFIX } from "./types";

/**
 * Words that mean "something hurt". Whole words only: matching substrings turned
 * "reached 8 reps" (ache) and "keep core tight" into injury warnings.
 * English first, plus the few words Spanish- and Polish-speaking lifters use.
 */
const PAIN =
  /(?<!\p{L})(pain(ful|s)?|hurts?|hurting|ach(e|es|ed|ing|y)|tweak(ed|y)?|strain(ed)?|sore|injur(y|ed)|discomfort|pinch(ed|es|ing)?|impingement|twinge|flare[- ]?up|dolor|molestias?|lesi[oó]n|b[oó]l(u|e|em|ach)?|boli|bol[aą]|bola[lł][aoy]?|pobolewa\p{L}*|bolesn\p{L}*|k[lł]uje|k[lł]ucie|naci[aą]gn\p{L}*|kontuzj\p{L}*)(?!\p{L})/iu;

/** "felt tight" is a warning, "stay tight" is a cue. */
const FELT_OFF =
  /(?<!\p{L})(felt|feels|feeling|was|is|a bit|slightly|little)\s+((a|bit|little|slightly|very|really|too)\s+)*(tight|off|weird|unstable|clicky)(?!\p{L})/iu;

const NEGATED =
  /(?<!\p{L})(no|zero|without|not|sin|bez|nie|don'?t|didn'?t|doesn'?t)\s+((any|more|longer|feel(ing)?|a)\s+)*(pain(ful)?|hurts?|discomfort|ach(e|es|ing|y)|sore|dolor|molestias?|b[oó]lu|boli|bola[lł][aoy]?|tight|off)(?!\p{L})|(?<!\p{L})(no|zero|without|sin|bez)\s+(\p{L}+\s+){1,2}(pains?|discomfort|dolor|b[oó]lu)(?!\p{L})|(pain|ache)[- ]?free/giu;

export function mentionsPain(note: string): boolean {
  const text = note.replace(NEGATED, " ");
  return PAIN.test(text) || FELT_OFF.test(text);
}

/** Muscle soreness and tightness are normal; they should not hold back other lifts. */
const ONLY_SORE = /(?<!\p{L})(sore|tight|ach(e|es|ed|ing|y))(?!\p{L})/giu;

const AREAS: Array<[BodyArea, RegExp]> = [
  ["knee", /(?<!\p{L})(knees?|kneecaps?|patell\p{L}*|kolan\p{L}*|rzep(k|c)\p{L}*|rodillas?|r[oó]tula)(?!\p{L})/iu],
  ["shoulder", /(?<!\p{L})(shoulders?|delts?|rotators?|bark(u|i|iem|ach|ów)?|hombros?)(?!\p{L})/iu],
  ["elbow", /(?<!\p{L})(elbows?|[lł]ok(ie|c)\p{L}*|codos?)(?!\p{L})/iu],
  ["wrist", /(?<!\p{L})(wrists?|nadgarst\p{L}*|mu[nñ]ecas?)(?!\p{L})/iu],
  ["lower back", /(?<!\p{L})(low(er)? back|lumbar|spine|l[eę]d[zź]wi\p{L}*|krzy[zż](u|a|em)?|kr[eę]gos[lł]up\p{L}*|espalda baja|zona lumbar)(?!\p{L})/iu],
  ["neck", /(?<!\p{L})(neck|szyj\p{L}*|szyi|kark(u|iem)?|cuello)(?!\p{L})/iu],
  ["hip", /(?<!\p{L})(hips?|groins?|biod(e?r)\p{L}*|pachwin\p{L}*|caderas?|ingle)(?!\p{L})/iu],
  ["chest", /(?<!\p{L})(chest|pecs?|pectoral\p{L}*|klat(k|c)\p{L}*|klat[aąyę]|pecho)(?!\p{L})/iu],
  ["ankle", /(?<!\p{L})(ankles?|achilles|kostk\p{L}*|kostce|[sś]ci[eę]gn\p{L}* achillesa|tobillos?)(?!\p{L})/iu],
  ["upper back", /(?<!\p{L})(upper back|traps?|plec(y|ach|ami)|[lł]opatk\p{L}*|espalda)(?!\p{L})/iu],
];

/** Where it hurts, when the note says so. Null for plain soreness. */
export function painArea(note: string): BodyArea | null {
  if (!mentionsPain(note.replace(ONLY_SORE, " "))) return null;
  return AREAS.find(([, words]) => words.test(note))?.[0] ?? null;
}

/** The lifter points at a muscle: "between the chest and the armpit". */
const MUSCLE =
  /(?<!\p{L})(muscles?|muscular|armpits?|pecs?|pectoral\p{L}*|pach(a|y|ą|ę|ami|ach)|pasze|mi[eę][sś]([nń]|ie[nń])\p{L}*|m[uú]sculos?|axilas?)(?!\p{L})/iu;

/** Signs that go beyond a muscle, wherever the lifter thinks it sits. */
const RED_FLAG =
  /(?<!\p{L})(breath\p{L}*|dizz\p{L}*|faint\p{L}*|pressure|palpitation\p{L}*|heart|radiat\p{L}*|spread\p{L}*|duszno\p{L}*|oddech\p{L}*|oddych\p{L}*|zawrot\p{L}*|ucisk\p{L}*|serc\p{L}*|promieniuj\p{L}*|mareo\p{L}*|respirar|coraz[oó]n|presi[oó]n)(?!\p{L})/iu;

/** Chest pain that the note does not explain as a muscle: worth a doctor. */
export function mentionsChestPain(note: string): boolean {
  return (
    mentionsPain(note) &&
    (!MUSCLE.test(note) || RED_FLAG.test(note)) &&
    /(?<!\p{L})(chest pains?|(pain|pains|hurts?) (in|on|across) (my |the )?chest|klat(ce|k[aięą]) piersiow\p{L}*|dolor (de|en el) pecho)(?!\p{L})/iu.test(note)
  );
}

const OTHER_GYM =
  /(?<!\p{L})((different|another|other|new|travel|hotel|away|friend'?s) (gym|machine|cable|stack|equipment)|(inn(a|ej|ą|y|ym|e)|now(a|ej|ą|y|ym)|obc(a|ej)) (typ(ie)? )?(si[lł]owni\p{L}*|maszyn\p{L}*|wyci[aą]g\p{L}*|sprz[eę]t\p{L}*)|si[lł]owni\p{L}* wyjazdow\p{L}*|wyjazdow\p{L}* si[lł]owni\p{L}*|(na )?wyje[zź]dzie|(w )?delegacj\p{L}*|otr[oa] (gimnasio|m[aá]quina))(?!\p{L})/iu;

/** The numbers came from equipment that may be loaded or built differently. */
export function mentionsOtherGym(note: string): boolean {
  return OTHER_GYM.test(note);
}

/** "Warm-up: bike 5 min" belongs to the whole workout, not to exercise one. */
export function isWarmupNote(note: string): boolean {
  return /^\W*(warm[- ]?up|rozgrzewk\p{L}*|calentamiento)(?!\p{L})/iu.test(note);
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
