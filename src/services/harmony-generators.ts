import db from "../db/connection.ts";
import {
  parseChordPro,
  resolveOrderedSections,
  getNoteIndex,
  getTransposedNote,
  transposeChord,
  getTransposeOffset
} from "./chordpro.ts";
import { resolveEffectiveKey, type SetlistItem } from "../models/setlist.ts";

export interface Triad {
  rootIdx: number; // 0..11 (C=0)
  quality: "M" | "m";
}

export interface SongBoundary {
  songId: number;
  title: string;
  effectiveKey: string;
  keyRootIdx: number;
  keyIsMinor: boolean;
  firstChord: string;
  lastChord: string;
  firstTriad: Triad;
  lastTriad: Triad;
  tempo: number | null;
}

export interface TonnetzStep {
  from: string;
  to: string;
  op: "P" | "L" | "R";
  commonNotes: string[];
}

export interface HarmonyEngineResult {
  id: "tonnetz" | "circle" | "gospel" | "modal" | "negative" | "markov";
  name: string;
  icon: string;
  tagline: string;
  chords: string[]; // Full sequence: [lastChordA, ...bridgeChords, firstChordB]
  bridgeChords: string[]; // Only the inserted transition chords
  explanation: string;
  tonnetzSteps?: TonnetzStep[];
  tonnetzSvg?: string;
}

export interface SongTransitionAnalysis {
  from: SongBoundary;
  to: SongBoundary;
  compatibility: "smooth" | "step" | "distant";
  compatibilityLabel: string;
  compatibilityDetail: string;
  fifthsDistance: number;
  tempoCue: string | null;
  engines: HarmonyEngineResult[];
}

const NOTES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const FLAT_KEY_INDICES = new Set([1, 3, 5, 6, 8, 10]); // Db, Eb, F, Gb, Ab, Bb

// Circle of Fifths position for each chromatic pitch class (C=0, G=1, D=2, ..., F=11)
const FIFTHS_POS: Record<number, number> = {
  0: 0, // C
  7: 1, // G
  2: 2, // D
  9: 3, // A
  4: 4, // E
  11: 5, // B
  6: 6, // F#/Gb
  1: 7, // Db/C#
  8: 8, // Ab
  3: 9, // Eb
  10: 10, // Bb
  5: 11 // F
};

function prefersFlats(keyStr: string): boolean {
  const clean = keyStr.trim();
  if (clean.includes("b")) return true;
  if (clean.includes("#")) return false;
  const isMinor = /m$/.test(clean);
  const root = getNoteIndex(clean.replace(/m$/, ""));
  if (root === -1) return false;
  const majorRel = isMinor ? (root + 3) % 12 : root;
  return FLAT_KEY_INDICES.has(majorRel);
}

export function noteName(idx: number, useFlats: boolean): string {
  const norm = ((idx % 12) + 12) % 12;
  return useFlats ? NOTES_FLAT[norm] : NOTES_SHARP[norm];
}

export function formatTriad(triad: Triad, useFlats: boolean): string {
  return noteName(triad.rootIdx, useFlats) + (triad.quality === "m" ? "m" : "");
}

export function parseChordToTriad(chordStr: string, fallbackRootIdx = 0, fallbackMinor = false): Triad {
  const main = chordStr.trim().split("/")[0].trim();
  const match = main.match(/^([A-G][#b]?)(.*)$/);
  if (!match) {
    return { rootIdx: fallbackRootIdx, quality: fallbackMinor ? "m" : "M" };
  }
  const rootIdx = getNoteIndex(match[1]);
  if (rootIdx === -1) {
    return { rootIdx: fallbackRootIdx, quality: fallbackMinor ? "m" : "M" };
  }
  const suffix = match[2] || "";
  // Minor if starts with 'm' (not 'maj'), or 'min', or '-', or 'dim'
  const isMinor = /^(m(?!aj)|min|-|dim|°)/i.test(suffix);
  return { rootIdx, quality: isMinor ? "m" : "M" };
}

function triadNotes(t: Triad): number[] {
  const third = t.quality === "M" ? (t.rootIdx + 4) % 12 : (t.rootIdx + 3) % 12;
  const fifth = (t.rootIdx + 7) % 12;
  return [t.rootIdx, third, fifth];
}

function triadKey(t: Triad): string {
  return `${t.rootIdx}:${t.quality}`;
}

/**
 * Extracts boundary chords (first & last chord in playing order) transposed to the service's effective key.
 */
export function extractSongBoundary(item: SetlistItem): SongBoundary {
  const { effectiveKey } = resolveEffectiveKey(item);
  const parsed = parseChordPro(item.chordpro_content || "");
  const orderedSections = resolveOrderedSections(parsed, item.arrangement_flow);
  const sourceKey = parsed.key || item.song_key || effectiveKey;
  const transpose = getTransposeOffset(sourceKey, effectiveKey);
  const useFlats = prefersFlats(effectiveKey);

  const keyIsMinor = /m$/.test(effectiveKey.trim());
  const rawKeyRoot = getNoteIndex(effectiveKey.trim().replace(/m$/, ""));
  const keyRootIdx = rawKeyRoot !== -1 ? rawKeyRoot : 0;

  const chordsInOrder: string[] = [];
  for (const sec of orderedSections) {
    for (const line of sec.lines) {
      if (line.type === "lyric" && Array.isArray(line.content)) {
        for (const seg of line.content) {
          if (seg.chord && !seg.chord.startsWith("*")) {
            const clean = seg.chord.trim();
            if (/^[A-G]/.test(clean)) {
              chordsInOrder.push(transposeChord(clean, transpose, useFlats));
            }
          }
        }
      }
    }
  }

  const firstChord = chordsInOrder.length > 0 ? chordsInOrder[0] : effectiveKey;
  const lastChord = chordsInOrder.length > 0 ? chordsInOrder[chordsInOrder.length - 1] : effectiveKey;
  const parsedTempo = item.tempo || (parsed.tempo ? parseInt(parsed.tempo, 10) : null);

  return {
    songId: item.song_id,
    title: item.title,
    effectiveKey,
    keyRootIdx,
    keyIsMinor,
    firstChord,
    lastChord,
    firstTriad: parseChordToTriad(firstChord, keyRootIdx, keyIsMinor),
    lastTriad: parseChordToTriad(lastChord, keyRootIdx, keyIsMinor),
    tempo: parsedTempo && !Number.isNaN(parsedTempo) ? parsedTempo : null
  };
}

// ============================================================================
// ENGINE 1: TONNETZ (Neo-Riemannian P, L, R shortest path + SVG visualization)
// ============================================================================
function applyPLR(t: Triad, op: "P" | "L" | "R"): Triad {
  if (op === "P") {
    return { rootIdx: t.rootIdx, quality: t.quality === "M" ? "m" : "M" };
  }
  if (op === "L") {
    return t.quality === "M"
      ? { rootIdx: (t.rootIdx + 4) % 12, quality: "m" }
      : { rootIdx: (t.rootIdx + 8) % 12, quality: "M" };
  }
  // R
  return t.quality === "M"
    ? { rootIdx: (t.rootIdx + 9) % 12, quality: "m" }
    : { rootIdx: (t.rootIdx + 3) % 12, quality: "M" };
}

function renderTonnetzSvg(
  startLabel: string,
  steps: TonnetzStep[],
  triadSequence: Triad[],
  useFlats: boolean
): string {
  const count = triadSequence.length;
  const w = Math.max(220, count * 88 + 24);
  const h = 86;
  const parts: string[] = [];

  parts.push(
    `<svg viewBox="0 0 ${w} ${h}" class="tonnetz-svg" role="img" aria-label="Diagrama Tonnetz de transición">`
  );

  for (let i = 0; i < count; i++) {
    const t = triadSequence[i];
    const cx = 50 + i * 84;
    const isMajor = t.quality === "M";
    const isEnd = i === 0 || i === count - 1;
    // Major = upward triangle, Minor = downward triangle
    const pts = isMajor
      ? `${cx},14 ${cx - 28},64 ${cx + 28},64`
      : `${cx - 28},20 ${cx + 28},20 ${cx},70`;
    const fill = isEnd ? "rgba(245, 158, 11, 0.18)" : "rgba(14, 165, 233, 0.18)";
    const stroke = isEnd ? "var(--accent-primary)" : "var(--info)";
    const label = i === 0 ? startLabel : steps[i - 1]?.to || formatTriad(t, useFlats);
    const notes = triadNotes(t).map((n) => noteName(n, useFlats));

    // Connector arrow + P/L/R badge to next triangle
    if (i < count - 1 && steps[i]) {
      const nx = 50 + (i + 1) * 84;
      const mx = (cx + nx) / 2;
      parts.push(
        `<line x1="${cx + 26}" y1="42" x2="${nx - 26}" y2="42" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="3 2" />`
      );
      parts.push(
        `<rect x="${mx - 11}" y="29" width="22" height="18" rx="5" fill="var(--bg-input)" stroke="var(--border-color)" stroke-width="1" />`
      );
      parts.push(
        `<text x="${mx}" y="42" text-anchor="middle" fill="var(--accent-primary)" font-size="11" font-weight="700">${steps[i].op}</text>`
      );
    }

    parts.push(`<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.8" />`);
    parts.push(
      `<text x="${cx}" y="${isMajor ? 50 : 42}" text-anchor="middle" fill="var(--text-primary)" font-size="12" font-weight="700">${label}</text>`
    );
    parts.push(
      `<text x="${cx}" y="82" text-anchor="middle" fill="var(--text-secondary)" font-size="9">${notes.join("-")}</text>`
    );
  }

  parts.push(`</svg>`);
  return parts.join("");
}

function generateTonnetz(from: SongBoundary, to: SongBoundary, useFlats: boolean): HarmonyEngineResult {
  const start = from.lastTriad;
  const target = to.firstTriad;

  if (triadKey(start) === triadKey(target)) {
    const rel = applyPLR(start, "R");
    const relName = formatTriad(rel, useFlats);
    const chords = [from.lastChord, relName, to.firstChord];
    const step1Common = triadNotes(start)
      .filter((n) => triadNotes(rel).includes(n))
      .map((n) => noteName(n, useFlats));
    const steps: TonnetzStep[] = [
      { from: from.lastChord, to: relName, op: "R", commonNotes: step1Common },
      { from: relName, to: to.firstChord, op: "R", commonNotes: step1Common }
    ];
    return {
      id: "tonnetz",
      name: "Tonnetz (P·L·R)",
      icon: "🔺",
      tagline: "Conducción suave por notas en común",
      chords,
      bridgeChords: [relName],
      explanation: `Ambas canciones comparten el mismo acorde de borde (${from.lastChord}). Puedes enlazar directo o respirar un compás en su relativo ${relName} (R) manteniendo ${step1Common.join(" y ")}.`,
      tonnetzSteps: steps,
      tonnetzSvg: renderTonnetzSvg(from.lastChord, steps, [start, rel, target], useFlats)
    };
  }

  // BFS on 24-triad Neo-Riemannian graph
  const visited = new Set<string>([triadKey(start)]);
  const queue: Array<{ triad: Triad; path: Array<{ triad: Triad; op: "P" | "L" | "R" }> }> = [
    { triad: start, path: [] }
  ];

  let bestPath: Array<{ triad: Triad; op: "P" | "L" | "R" }> = [];
  const ops: Array<"P" | "L" | "R"> = ["R", "L", "P"];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.path.length >= 5) continue;

    for (const op of ops) {
      const next = applyPLR(curr.triad, op);
      const k = triadKey(next);
      const nextPath = [...curr.path, { triad: next, op }];
      if (k === triadKey(target)) {
        bestPath = nextPath;
        queue.length = 0;
        break;
      }
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ triad: next, path: nextPath });
      }
    }
  }

  const steps: TonnetzStep[] = [];
  const triadSequence: Triad[] = [start];
  let prevTriad = start;
  let prevLabel = from.lastChord;

  bestPath.forEach((p, idx) => {
    const isLast = idx === bestPath.length - 1;
    const toLabel = isLast ? to.firstChord : formatTriad(p.triad, useFlats);
    const common = triadNotes(prevTriad)
      .filter((n) => triadNotes(p.triad).includes(n))
      .map((n) => noteName(n, useFlats));
    steps.push({ from: prevLabel, to: toLabel, op: p.op, commonNotes: common });
    triadSequence.push(p.triad);
    prevTriad = p.triad;
    prevLabel = toLabel;
  });

  const bridgeChords = steps.slice(0, -1).map((s) => s.to);
  const chords = [from.lastChord, ...bridgeChords, to.firstChord];
  const opsChain = steps.map((s) => s.op).join(" → ");
  const detail = steps
    .map((s) => `${s.from}→${s.to} (${s.op}, comunes: ${s.commonNotes.join(",")})`)
    .join(" · ");

  return {
    id: "tonnetz",
    name: "Tonnetz (P·L·R)",
    icon: "🔺",
    tagline: `Camino mínimo (${steps.length} ${steps.length === 1 ? "paso" : "pasos"}: ${opsChain})`,
    chords,
    bridgeChords,
    explanation: `Transformaciones Neo-Riemannianas: ${detail}.`,
    tonnetzSteps: steps,
    tonnetzSvg: renderTonnetzSvg(from.lastChord, steps, triadSequence, useFlats)
  };
}

// ============================================================================
// ENGINE 2: CÍRCULO DE QUINTAS (Cadencia por 4tas/5tas hacia el inicio de B)
// ============================================================================
function generateCircleOfFifths(from: SongBoundary, to: SongBoundary, useFlats: boolean): HarmonyEngineResult {
  const targetRoot = to.firstTriad.rootIdx;
  const domRoot = (targetRoot + 7) % 12; // V of firstChordB
  const superRoot = (targetRoot + 2) % 12; // ii of firstChordB

  const domChord = noteName(domRoot, useFlats) + "7";
  const iiChord = noteName(superRoot, useFlats) + (to.firstTriad.quality === "m" ? "m7b5" : "m7");

  const bridgeChords: string[] = [];
  if (from.lastTriad.rootIdx !== superRoot && from.lastTriad.rootIdx !== domRoot) {
    bridgeChords.push(iiChord);
  }
  if (from.lastTriad.rootIdx !== domRoot) {
    bridgeChords.push(domChord);
  } else {
    // Already on V of target, add sus4 tension
    bridgeChords.push(noteName(domRoot, useFlats) + "7sus4");
  }

  const chords = [from.lastChord, ...bridgeChords, to.firstChord];
  return {
    id: "circle",
    name: "Círculo de Quintas",
    icon: "⭕",
    tagline: "Resolución clásica por cuartas ascendentes",
    chords,
    bridgeChords,
    explanation: `Prepara la llegada a ${to.firstChord} usando su cadencia dominante en el Círculo de Quintas (${bridgeChords.join(" → ")} → ${to.firstChord}).`
  };
}

// ============================================================================
// ENGINE 3: GOSPEL / DOMINANTES SECUNDARIOS & SUSTITUCIÓN TRITONAL
// ============================================================================
function generateGospel(from: SongBoundary, to: SongBoundary, useFlats: boolean): HarmonyEngineResult {
  const targetRoot = to.firstTriad.rootIdx;
  const domRoot = (targetRoot + 7) % 12;
  const tritoneSubRoot = (targetRoot + 1) % 12; // bII7 (prefer flats)
  const leadingDimRoot = (targetRoot + 11) % 12; // vii°7 of target

  const dimChord = noteName(leadingDimRoot, useFlats) + "dim7";
  const tritoneChord = noteName(tritoneSubRoot, true) + "7";
  const dom9Chord = noteName(domRoot, useFlats) + "9";

  // Pick a chromatic bass-walk bridge
  let bridgeChords: string[];
  let desc: string;

  const interval = (targetRoot - from.lastTriad.rootIdx + 12) % 12;
  if (interval === 11) {
    // Already a half-step above target (e.g. C -> B): turn into tritone sub dominant!
    bridgeChords = [tritoneChord];
    desc = `¡${from.lastChord} ya está medio tono arriba de ${to.firstChord}! Conviértelo en ${tritoneChord} (sustituto tritonal) y resuelve directo.`;
  } else if (interval === 2) {
    // Chromatic walk down: e.g. D → Db7 → C
    bridgeChords = [tritoneChord];
    desc = `Sustitución tritonal cromática (${tritoneChord}): el bajo desciende por semitono directo hacia ${to.firstChord}.`;
  } else if (interval === 10) {
    // Walk up via passing diminished: e.g. Bb → Bdim7 → C
    bridgeChords = [dimChord];
    desc = `Acorde disminuido de paso (${dimChord}): el bajo sube cromáticamente medio tono hacia ${to.firstChord}.`;
  } else {
    // Classic Gospel V9 -> bII7 -> Target
    bridgeChords = [dom9Chord, tritoneChord];
    desc = `Dominante extendido (${dom9Chord}) seguido de sustituto tritonal (${tritoneChord}) para una resolución Gospel suave hacia ${to.firstChord}.`;
  }

  return {
    id: "gospel",
    name: "Gospel / Dominantes",
    icon: "🎹",
    tagline: "Acordes de paso cromáticos y sustitución tritonal",
    chords: [from.lastChord, ...bridgeChords, to.firstChord],
    bridgeChords,
    explanation: desc
  };
}

// ============================================================================
// ENGINE 4: INTERCAMBIO MODAL (Préstamo Modal / Backdoor Cadence)
// ============================================================================
function generateModalInterchange(from: SongBoundary, to: SongBoundary, _useFlats: boolean): HarmonyEngineResult {
  const targetRoot = to.firstTriad.rootIdx;
  // Borrowed bVI, bVII, iv chords belong to the flat (minor) side, so prefer flats for clean spelling
  const bVI = noteName((targetRoot + 8) % 12, true);
  const bVII = noteName((targetRoot + 10) % 12, true);
  const ivMinor = noteName((targetRoot + 5) % 12, true) + "m";

  let bridgeChords: string[];
  let desc: string;

  if (from.lastTriad.rootIdx === (targetRoot + 8) % 12 && from.lastTriad.quality === "M") {
    // Last chord of A is ALREADY bVI of B! (e.g. C -> E via D)
    bridgeChords = [bVII];
    desc = `¡${from.lastChord} ya es el bVI de ${to.firstChord}! Con solo agregar ${bVII} (bVII prestado del modo menor) logras una subida épica hacia ${to.firstChord}.`;
  } else if (from.lastTriad.rootIdx === (targetRoot + 5) % 12) {
    // Already on IV of B, flip to minor iv
    bridgeChords = [ivMinor];
    desc = `Convierte el IV en subdominante menor prestado (${ivMinor}) para una entrada íntima y emotiva hacia ${to.firstChord}.`;
  } else {
    bridgeChords = [bVI, bVII];
    desc = `Cadencia épica de intercambio modal (bVI → bVII → I: ${bVI} → ${bVII} → ${to.firstChord}), muy usada en adoración moderna.`;
  }

  return {
    id: "modal",
    name: "Intercambio Modal",
    icon: "✨",
    tagline: "Acordes prestados del modo paralelo (bVI, bVII, iv)",
    chords: [from.lastChord, ...bridgeChords, to.firstChord],
    bridgeChords,
    explanation: desc
  };
}

// ============================================================================
// ENGINE 5: ARMONÍA NEGATIVA (Ernst Levy / Jacob Collier Mirror Axis)
// ============================================================================
function mirrorPitch(pitch: number, tonic: number): number {
  // Axis sits halfway between tonic (0) and fifth (7) -> sum = 2*tonic + 7
  return ((2 * tonic + 7 - pitch) % 12 + 12) % 12;
}

function mirrorTriad(t: Triad, tonic: number): Triad {
  // Reflecting a Major triad yields a minor triad whose root is mirror(fifth), and vice versa.
  const notes = triadNotes(t).map((n) => mirrorPitch(n, tonic));
  // Sort/identify triad from the 3 reflected pitch classes
  const set = new Set(notes);
  for (const r of notes) {
    if (set.has((r + 4) % 12) && set.has((r + 7) % 12)) {
      return { rootIdx: r, quality: "M" };
    }
    if (set.has((r + 3) % 12) && set.has((r + 7) % 12)) {
      return { rootIdx: r, quality: "m" };
    }
  }
  return { rootIdx: notes[0], quality: t.quality === "M" ? "m" : "M" };
}

function generateNegativeHarmony(from: SongBoundary, to: SongBoundary, useFlats: boolean): HarmonyEngineResult {
  const tonic = to.firstTriad.rootIdx;
  // Standard ii -> V approach in target key
  const iiTriad: Triad = { rootIdx: (tonic + 2) % 12, quality: "m" };
  const vTriad: Triad = { rootIdx: (tonic + 7) % 12, quality: "M" };

  const negII = mirrorTriad(iiTriad, tonic); // bVII Major
  const negV = mirrorTriad(vTriad, tonic); // iv minor (with 6th flavor)

  const negIIName = formatTriad(negII, true);
  const negVName = formatTriad(negV, true) + "6";

  const bridgeChords =
    from.lastTriad.rootIdx === negII.rootIdx ? [negVName] : [negIIName, negVName];

  const axisLow = noteName((tonic + 3) % 12, true);
  const axisHigh = noteName((tonic + 4) % 12, useFlats);

  return {
    id: "negative",
    name: "Armonía Negativa",
    icon: "🪞",
    tagline: "Reflejo espejo sobre el eje tónica–quinta",
    chords: [from.lastChord, ...bridgeChords, to.firstChord],
    bridgeChords,
    explanation: `Espejando la cadencia ii–V–I sobre el eje ${axisLow}/${axisHigh} de ${to.firstChord}, el dominante se convierte en ${negVName} (resolución plagal cálida y moderna).`
  };
}

// ============================================================================
// ENGINE 6: CADENAS DE MARKOV (Entrenado con tu propia biblioteca de Resonance)
// ============================================================================
interface MarkovModel {
  transitions: Map<string, Map<string, number>>;
  songCount: number;
  builtAt: number;
}

let cachedMarkov: MarkovModel | null = null;
const MARKOV_TTL_MS = 5 * 60 * 1000;

function degreeState(triad: Triad, keyRoot: number): string {
  const deg = ((triad.rootIdx - keyRoot) % 12 + 12) % 12;
  return `${deg}:${triad.quality}`;
}

function parseDegreeState(state: string, keyRoot: number, useFlats: boolean): string {
  const [degStr, q] = state.split(":");
  const deg = parseInt(degStr, 10);
  const root = (keyRoot + deg) % 12;
  return noteName(root, useFlats) + (q === "m" ? "m" : "");
}

function getChurchMarkovModel(): MarkovModel {
  if (cachedMarkov && Date.now() - cachedMarkov.builtAt < MARKOV_TTL_MS) {
    return cachedMarkov;
  }

  const transitions = new Map<string, Map<string, number>>();
  const rows = db.query("SELECT song_key, chordpro_content FROM songs WHERE chordpro_content IS NOT NULL").all() as Array<{
    song_key: string | null;
    chordpro_content: string;
  }>;

  let songCount = 0;

  for (const row of rows) {
    const parsed = parseChordPro(row.chordpro_content);
    const keyStr = (parsed.key || row.song_key || "").trim();
    if (!keyStr) continue;
    const keyRoot = getNoteIndex(keyStr.replace(/m$/, ""));
    if (keyRoot === -1) continue;

    const states: string[] = [];
    for (const sec of parsed.sections) {
      for (const line of sec.lines) {
        if (line.type === "lyric" && Array.isArray(line.content)) {
          for (const seg of line.content) {
            if (seg.chord && !seg.chord.startsWith("*") && /^[A-G]/.test(seg.chord.trim())) {
              const t = parseChordToTriad(seg.chord, keyRoot, false);
              const st = degreeState(t, keyRoot);
              if (states[states.length - 1] !== st) {
                states.push(st);
              }
            }
          }
        }
      }
    }

    if (states.length >= 2) {
      songCount++;
      for (let i = 0; i < states.length - 1; i++) {
        const a = states[i];
        const b = states[i + 1];
        let nextMap = transitions.get(a);
        if (!nextMap) {
          nextMap = new Map();
          transitions.set(a, nextMap);
        }
        nextMap.set(b, (nextMap.get(b) || 0) + 1);
      }
    }
  }

  cachedMarkov = { transitions, songCount, builtAt: Date.now() };
  return cachedMarkov;
}

function getTransitionProb(model: MarkovModel, a: string, b: string): number {
  const nextMap = model.transitions.get(a);
  if (!nextMap) return 0;
  let total = 0;
  for (const c of nextMap.values()) total += c;
  if (total === 0) return 0;
  return (nextMap.get(b) || 0) / total;
}

function generateMarkov(from: SongBoundary, to: SongBoundary, useFlats: boolean): HarmonyEngineResult {
  const model = getChurchMarkovModel();
  const keyRoot = to.keyRootIdx;
  const startState = degreeState(from.lastTriad, keyRoot);
  const targetState = degreeState(to.firstTriad, keyRoot);

  // Search best 1-chord bridge X maximizing P(start -> X) * P(X -> target)
  let bestMid: string | null = null;
  let bestScore = 0;

  const fromNexts = model.transitions.get(startState);
  if (fromNexts) {
    for (const [midState] of fromNexts.entries()) {
      if (midState === startState || midState === targetState) continue;
      const p1 = getTransitionProb(model, startState, midState);
      const p2 = getTransitionProb(model, midState, targetState);
      const score = p1 * p2;
      if (score > bestScore) {
        bestScore = score;
        bestMid = midState;
      }
    }
  }

  // Fallback: pick most common predecessor of targetState in the church corpus
  if (!bestMid) {
    let bestPredScore = 0;
    for (const [candState] of model.transitions.entries()) {
      if (candState === startState || candState === targetState) continue;
      const p = getTransitionProb(model, candState, targetState);
      if (p > bestPredScore) {
        bestPredScore = p;
        bestMid = candState;
      }
    }
    bestScore = bestPredScore;
  }

  const bridgeChords = bestMid ? [parseDegreeState(bestMid, keyRoot, useFlats)] : [noteName((keyRoot + 7) % 12, useFlats)];
  const pct = Math.max(1, Math.round(bestScore * 100));

  return {
    id: "markov",
    name: "Markov (Tu Iglesia)",
    icon: "📊",
    tagline: `Aprendido de ${model.songCount} canciones de Resonance`,
    chords: [from.lastChord, ...bridgeChords, to.firstChord],
    bridgeChords,
    explanation: `Según las progresiones reales de tu biblioteca (${model.songCount} canciones), ${bridgeChords[0]} es el enlace más natural hacia ${to.firstChord} (afinidad estadística: ${pct}%).`
  };
}

// ============================================================================
// MAIN ORCHESTRATOR: Analyze transition between two consecutive setlist songs
// ============================================================================
export function analyzeSetlistTransition(itemA: SetlistItem, itemB: SetlistItem): SongTransitionAnalysis {
  const from = extractSongBoundary(itemA);
  const to = extractSongBoundary(itemB);
  const useFlats = prefersFlats(to.effectiveKey);

  // Key distance on Circle of Fifths (normalize minors to their relative major)
  const relMajorA = from.keyIsMinor ? (from.keyRootIdx + 3) % 12 : from.keyRootIdx;
  const relMajorB = to.keyIsMinor ? (to.keyRootIdx + 3) % 12 : to.keyRootIdx;
  const posA = FIFTHS_POS[relMajorA] ?? 0;
  const posB = FIFTHS_POS[relMajorB] ?? 0;
  const rawFifths = Math.abs(posA - posB);
  const fifthsDistance = Math.min(rawFifths, 12 - rawFifths);

  const semitoneDiff = ((to.keyRootIdx - from.keyRootIdx) % 12 + 12) % 12;
  const signedSemitones = semitoneDiff > 6 ? semitoneDiff - 12 : semitoneDiff;

  let compatibility: "smooth" | "step" | "distant";
  let compatibilityLabel: string;
  let compatibilityDetail: string;

  if (from.effectiveKey === to.effectiveKey) {
    compatibility = "smooth";
    compatibilityLabel = "Mismo tono";
    compatibilityDetail = "Transición directa sin cambio de tonalidad";
  } else if (fifthsDistance === 0) {
    compatibility = "smooth";
    compatibilityLabel = "Relativo M/m";
    compatibilityDetail = "Comparten exactamente las mismas notas";
  } else if (fifthsDistance === 1) {
    compatibility = "smooth";
    compatibilityLabel = "Vecino (5ª)";
    compatibilityDetail = "A 1 paso en el Círculo de Quintas (6 notas en común)";
  } else if (Math.abs(signedSemitones) === 1 || Math.abs(signedSemitones) === 2) {
    compatibility = "step";
    compatibilityLabel = `Escalón (${signedSemitones > 0 ? "+" : ""}${signedSemitones} st)`;
    compatibilityDetail =
      signedSemitones > 0
        ? "Subida energética por semitono o tono entero"
        : "Descenso suave por semitono o tono entero";
  } else {
    compatibility = "distant";
    compatibilityLabel = `Salto lejano (${fifthsDistance} pasos)`;
    compatibilityDetail = "Tonos distantes: conviene puente armónico o pad sostenido";
  }

  let tempoCue: string | null = null;
  if (from.tempo && to.tempo) {
    const diff = to.tempo - from.tempo;
    if (Math.abs(diff) >= 22) {
      tempoCue =
        diff < 0
          ? `Baja energía (${from.tempo} → ${to.tempo} BPM): dejar caer en pad/redonda`
          : `Sube energía (${from.tempo} → ${to.tempo} BPM): marcar pulso con batería/guitarra`;
    }
  }

  const engines: HarmonyEngineResult[] = [
    generateTonnetz(from, to, useFlats),
    generateCircleOfFifths(from, to, useFlats),
    generateGospel(from, to, useFlats),
    generateModalInterchange(from, to, useFlats),
    generateNegativeHarmony(from, to, useFlats),
    generateMarkov(from, to, useFlats)
  ];

  return {
    from,
    to,
    compatibility,
    compatibilityLabel,
    compatibilityDetail,
    fifthsDistance,
    tempoCue,
    engines
  };
}
