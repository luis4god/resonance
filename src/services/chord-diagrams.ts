import { parseChordPro, resolveOrderedSections, getNoteIndex, transposeChord } from "./chordpro.ts";

export type DiagramInstrument = "guitar" | "bass" | "keyboard" | "drums";

export function roleNameToDiagramInstrument(roleName?: string | null): DiagramInstrument {
  switch (roleName) {
    case "Bassist":
      return "bass";
    case "Keyboardist":
      return "keyboard";
    case "Drummer":
      return "drums";
    case "Guitar":
    case "Lead Guitar":
    default:
      return "guitar";
  }
}

interface ParsedChord {
  symbol: string;
  rootIdx: number;
  bassIdx: number;
  quality: "major" | "minor" | "7" | "maj7" | "m7" | "sus4" | "sus2" | "add9" | "dim" | "aug" | "5";
}

const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function parseChordSymbol(symbol: string): ParsedChord | null {
  const clean = symbol.trim();
  const [mainPart, bassPart] = clean.split("/");
  const match = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!match) return null;

  const [, rootStr, rawSuffix] = match;
  const rootIdx = getNoteIndex(rootStr);
  if (rootIdx === -1) return null;

  let bassIdx = rootIdx;
  if (bassPart) {
    const bIdx = getNoteIndex(bassPart.trim());
    if (bIdx !== -1) bassIdx = bIdx;
  }

  const s = rawSuffix.trim().toLowerCase();
  let quality: ParsedChord["quality"] = "major";
  if (s === "" || s === "maj") quality = "major";
  else if (s === "5") quality = "5";
  else if (s.startsWith("maj7") || s.startsWith("Δ")) quality = "maj7";
  else if (s.startsWith("m7") || s.startsWith("min7")) quality = "m7";
  else if (s.startsWith("m") && !s.startsWith("maj")) quality = "minor";
  else if (s.includes("sus4") || s === "sus") quality = "sus4";
  else if (s.includes("sus2")) quality = "sus2";
  else if (s.includes("add9") || s === "2" || s === "9") quality = "add9";
  else if (s.includes("dim") || s.includes("°")) quality = "dim";
  else if (s.includes("aug") || s.includes("+")) quality = "aug";
  else if (s.includes("7")) quality = "7";

  return { symbol: clean, rootIdx, bassIdx, quality };
}

/**
 * Extracts unique transposed chord symbols in order of first appearance.
 */
export function extractUniqueChords(chordproContent: string, transpose: number = 0): string[] {
  const parsed = parseChordPro(chordproContent);
  let useFlats = false;
  if (parsed.key) {
    const cleanKey = parsed.key.trim().replace(/m$/, "");
    const origIdx = getNoteIndex(cleanKey);
    if (origIdx !== -1) {
      const targetIdx = (origIdx + transpose + 120) % 12;
      useFlats = [1, 3, 5, 6, 8, 10].includes(targetIdx);
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const section of parsed.sections) {
    for (const line of section.lines) {
      if (line.type === "lyric" && Array.isArray(line.content)) {
        for (const seg of line.content) {
          if (seg.chord && !seg.chord.startsWith("*")) {
            const transposed = transposeChord(seg.chord, transpose, useFlats);
            if (!seen.has(transposed)) {
              seen.add(transposed);
              result.push(transposed);
            }
          }
        }
      }
    }
  }
  return result;
}

// ============================================================================
// 1. GUITAR 6-STRING SVG DIAGRAM
// ============================================================================

interface GuitarVoicing {
  // 6 strings from low E (index 0) to high e (index 5): -1 = muted (X), 0 = open (O), >0 = fret
  frets: [number, number, number, number, number, number];
  barre?: { fret: number; from: number; to: number }; // string indices 0..5
}

// Open / common worship shapes keyed by "<rootIdx>:<quality>"
const OPEN_GUITAR_SHAPES: Record<string, GuitarVoicing> = {
  // C (0)
  "0:major": { frets: [-1, 3, 2, 0, 1, 0] },
  "0:maj7":  { frets: [-1, 3, 2, 0, 0, 0] },
  "0:add9":  { frets: [-1, 3, 2, 0, 3, 3] },
  "0:7":     { frets: [-1, 3, 2, 3, 1, 0] },
  "0:sus4":  { frets: [-1, 3, 3, 0, 1, 1] },
  "0:sus2":  { frets: [-1, 3, 0, 0, 1, 3] },
  // D (2)
  "2:major": { frets: [-1, -1, 0, 2, 3, 2] },
  "2:minor": { frets: [-1, -1, 0, 2, 3, 1] },
  "2:7":     { frets: [-1, -1, 0, 2, 1, 2] },
  "2:maj7":  { frets: [-1, -1, 0, 2, 2, 2] },
  "2:m7":    { frets: [-1, -1, 0, 2, 1, 1] },
  "2:sus4":  { frets: [-1, -1, 0, 2, 3, 3] },
  "2:sus2":  { frets: [-1, -1, 0, 2, 3, 0] },
  "2:add9":  { frets: [-1, -1, 0, 2, 3, 0] },
  // E (4)
  "4:major": { frets: [0, 2, 2, 1, 0, 0] },
  "4:minor": { frets: [0, 2, 2, 0, 0, 0] },
  "4:7":     { frets: [0, 2, 0, 1, 0, 0] },
  "4:maj7":  { frets: [0, 2, 1, 1, 0, 0] },
  "4:m7":    { frets: [0, 2, 2, 0, 3, 0] },
  "4:sus4":  { frets: [0, 2, 2, 2, 0, 0] },
  "4:sus2":  { frets: [0, 2, 4, 4, 0, 0] },
  // G (7)
  "7:major": { frets: [3, 2, 0, 0, 3, 3] },
  "7:7":     { frets: [3, 2, 0, 0, 0, 1] },
  "7:maj7":  { frets: [3, 2, 0, 0, 0, 2] },
  "7:sus4":  { frets: [3, 3, 0, 0, 1, 3] },
  "7:add9":  { frets: [3, 2, 0, 2, 3, 3] },
  // A (9)
  "9:major": { frets: [-1, 0, 2, 2, 2, 0] },
  "9:minor": { frets: [-1, 0, 2, 2, 1, 0] },
  "9:7":     { frets: [-1, 0, 2, 0, 2, 0] },
  "9:maj7":  { frets: [-1, 0, 2, 1, 2, 0] },
  "9:m7":    { frets: [-1, 0, 2, 0, 1, 0] },
  "9:sus4":  { frets: [-1, 0, 2, 2, 3, 0] },
  "9:sus2":  { frets: [-1, 0, 2, 2, 0, 0] },
  "9:add9":  { frets: [-1, 0, 2, 2, 0, 0] }
};

function getGuitarVoicing(parsed: ParsedChord): GuitarVoicing {
  const openKey = `${parsed.rootIdx}:${parsed.quality}`;
  if (OPEN_GUITAR_SHAPES[openKey]) return OPEN_GUITAR_SHAPES[openKey];

  // Movable E-shape (root on 6th string, E=4) vs A-shape (root on 5th string, A=9)
  const eFret = (parsed.rootIdx - 4 + 12) % 12 || 12;
  const aFret = (parsed.rootIdx - 9 + 12) % 12 || 12;

  // Prefer lower fret position (easier to play on worship stage)
  const useAShape = aFret <= 5 && aFret < eFret;
  const f = useAShape ? aFret : eFret;

  if (useAShape) {
    switch (parsed.quality) {
      case "minor":
        return { frets: [-1, f, f + 2, f + 2, f + 1, f], barre: { fret: f, from: 1, to: 5 } };
      case "m7":
        return { frets: [-1, f, f + 2, f, f + 1, f], barre: { fret: f, from: 1, to: 5 } };
      case "7":
        return { frets: [-1, f, f + 2, f, f + 2, f], barre: { fret: f, from: 1, to: 5 } };
      case "maj7":
        return { frets: [-1, f, f + 2, f + 1, f + 2, f], barre: { fret: f, from: 1, to: 5 } };
      case "sus4":
        return { frets: [-1, f, f + 2, f + 2, f + 3, f], barre: { fret: f, from: 1, to: 5 } };
      case "sus2":
      case "add9":
        return { frets: [-1, f, f + 2, f + 2, f, f], barre: { fret: f, from: 1, to: 5 } };
      case "5":
        return { frets: [-1, f, f + 2, f + 2, -1, -1] };
      default:
        return { frets: [-1, f, f + 2, f + 2, f + 2, f], barre: { fret: f, from: 1, to: 5 } };
    }
  } else {
    switch (parsed.quality) {
      case "minor":
        return { frets: [f, f + 2, f + 2, f, f, f], barre: { fret: f, from: 0, to: 5 } };
      case "m7":
        return { frets: [f, f + 2, f, f, f, f], barre: { fret: f, from: 0, to: 5 } };
      case "7":
        return { frets: [f, f + 2, f, f + 1, f, f], barre: { fret: f, from: 0, to: 5 } };
      case "maj7":
        return { frets: [f, -1, f + 1, f + 1, f, -1] };
      case "sus4":
        return { frets: [f, f + 2, f + 2, f + 2, f, f], barre: { fret: f, from: 0, to: 5 } };
      case "5":
        return { frets: [f, f + 2, f + 2, -1, -1, -1] };
      default:
        return { frets: [f, f + 2, f + 2, f + 1, f, f], barre: { fret: f, from: 0, to: 5 } };
    }
  }
}

export function renderGuitarChordSVG(chordSymbol: string): string {
  const parsed = parseChordSymbol(chordSymbol);
  if (!parsed) return "";

  const voicing = getGuitarVoicing(parsed);
  const positiveFrets = voicing.frets.filter((fr) => fr > 0);
  const minFret = positiveFrets.length ? Math.min(...positiveFrets) : 1;
  const maxFret = positiveFrets.length ? Math.max(...positiveFrets) : 4;
  const baseFret = maxFret <= 4 ? 1 : minFret;

  const left = 18;
  const top = 22;
  const strGap = 15;
  const fretGap = 18;
  const numFrets = 4;
  const gridW = strGap * 5;
  const gridH = fretGap * numFrets;

  let svg = `<svg class="chord-svg chord-svg-guitar" viewBox="0 0 112 106" role="img" aria-label="Acorde de guitarra ${chordSymbol}">`;

  // Nut or base fret label
  if (baseFret === 1) {
    svg += `<line x1="${left}" y1="${top}" x2="${left + gridW}" y2="${top}" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>`;
  } else {
    svg += `<text x="11" y="${top + fretGap * 0.72}" font-size="9" font-weight="700" text-anchor="end" fill="#f59e0b">${baseFret}fr</text>`;
    svg += `<line x1="${left}" y1="${top}" x2="${left + gridW}" y2="${top}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>`;
  }

  // Fret lines
  for (let i = 1; i <= numFrets; i++) {
    const y = top + i * fretGap;
    svg += `<line x1="${left}" y1="${y}" x2="${left + gridW}" y2="${y}" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>`;
  }

  // String lines
  for (let s = 0; s < 6; s++) {
    const x = left + s * strGap;
    svg += `<line x1="${x}" y1="${top}" x2="${x}" y2="${top + gridH}" stroke="currentColor" stroke-opacity="0.42" stroke-width="${s < 3 ? 1.3 : 1}"/>`;
  }

  // Barre
  if (voicing.barre) {
    const rel = voicing.barre.fret - baseFret + 1;
    if (rel >= 1 && rel <= numFrets) {
      const y = top + (rel - 0.5) * fretGap;
      const x1 = left + voicing.barre.from * strGap;
      const x2 = left + voicing.barre.to * strGap;
      svg += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#f59e0b" stroke-width="9" stroke-linecap="round" opacity="0.9"/>`;
    }
  }

  // Fingers, open (O), muted (X)
  for (let s = 0; s < 6; s++) {
    const fr = voicing.frets[s];
    const x = left + s * strGap;
    if (fr === -1) {
      svg += `<text x="${x}" y="${top - 6}" font-size="10" font-weight="700" text-anchor="middle" fill="currentColor" opacity="0.55">×</text>`;
    } else if (fr === 0) {
      svg += `<circle cx="${x}" cy="${top - 9}" r="3.5" fill="none" stroke="currentColor" stroke-opacity="0.7" stroke-width="1.4"/>`;
    } else {
      const rel = fr - baseFret + 1;
      if (rel >= 1 && rel <= numFrets) {
        const y = top + (rel - 0.5) * fretGap;
        svg += `<circle cx="${x}" cy="${y}" r="5.2" fill="#f59e0b"/>`;
      }
    }
  }

  svg += `</svg>`;
  return svg;
}

// ============================================================================
// 2. BASS 4-STRING SVG NECK (Root / Slash Bass + 5th)
// ============================================================================

// Standard 4-string tuning: E(4), A(9), D(2), G(7)
const BASS_OPEN_NOTES = [4, 9, 2, 7];
const BASS_STRING_LABELS = ["E", "A", "D", "G"];

export function renderBassChordSVG(chordSymbol: string): string {
  const parsed = parseChordSymbol(chordSymbol);
  if (!parsed) return "";

  const anchorNote = parsed.bassIdx; // Respects slash bass note (e.g. F# in D/F#)
  const fifthNote = (parsed.rootIdx + 7) % 12;

  // Find lowest comfortable fret (0..7) on E or A string for the anchor bass note
  const eFret = (anchorNote - BASS_OPEN_NOTES[0] + 12) % 12;
  const aFret = (anchorNote - BASS_OPEN_NOTES[1] + 12) % 12;

  let rootStr = 0;
  let rootFret = eFret;
  if (aFret <= 5 && aFret < eFret) {
    rootStr = 1;
    rootFret = aFret;
  }

  const baseFret = rootFret <= 4 ? 1 : Math.max(1, rootFret - 1);

  // Also locate the 5th on the next higher string if in range
  const fifthStr = Math.min(3, rootStr + 1);
  const fifthFret = (fifthNote - BASS_OPEN_NOTES[fifthStr] + 12) % 12;

  const left = 22;
  const top = 22;
  const strGap = 22;
  const fretGap = 15;
  const numFrets = 5;
  const gridW = strGap * 3;
  const gridH = fretGap * numFrets;

  let svg = `<svg class="chord-svg chord-svg-bass" viewBox="0 0 112 110" role="img" aria-label="Bajo ${chordSymbol}">`;

  if (baseFret === 1) {
    svg += `<line x1="${left}" y1="${top}" x2="${left + gridW}" y2="${top}" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>`;
  } else {
    svg += `<text x="15" y="${top + fretGap * 0.72}" font-size="9" font-weight="700" text-anchor="end" fill="#f59e0b">${baseFret}fr</text>`;
    svg += `<line x1="${left}" y1="${top}" x2="${left + gridW}" y2="${top}" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>`;
  }

  for (let i = 1; i <= numFrets; i++) {
    const y = top + i * fretGap;
    svg += `<line x1="${left}" y1="${y}" x2="${left + gridW}" y2="${y}" stroke="currentColor" stroke-opacity="0.3" stroke-width="1"/>`;
  }

  for (let s = 0; s < 4; s++) {
    const x = left + s * strGap;
    svg += `<line x1="${x}" y1="${top}" x2="${x}" y2="${top + gridH}" stroke="currentColor" stroke-opacity="0.48" stroke-width="${2.2 - s * 0.35}"/>`;
    svg += `<text x="${x}" y="${top + gridH + 12}" font-size="8.5" text-anchor="middle" fill="currentColor" opacity="0.6">${BASS_STRING_LABELS[s]}</text>`;
  }

  // Draw 5th note (sky blue)
  const drawNote = (strIdx: number, fret: number, color: string, label: string) => {
    const x = left + strIdx * strGap;
    if (fret === 0) {
      svg += `<circle cx="${x}" cy="${top - 9}" r="5.5" fill="${color}"/>`;
      svg += `<text x="${x}" y="${top - 6}" font-size="7" font-weight="700" text-anchor="middle" fill="#090d16">${label}</text>`;
    } else {
      const rel = fret - baseFret + 1;
      if (rel >= 1 && rel <= numFrets) {
        const y = top + (rel - 0.5) * fretGap;
        svg += `<circle cx="${x}" cy="${y}" r="6.5" fill="${color}"/>`;
        svg += `<text x="${x}" y="${y + 2.5}" font-size="7" font-weight="700" text-anchor="middle" fill="#090d16">${label}</text>`;
      }
    }
  };

  if (fifthFret >= baseFret - 1 && fifthFret <= baseFret + numFrets - 1) {
    drawNote(fifthStr, fifthFret, "#38bdf8", "5");
  }
  // Draw root / slash bass note on top (amber)
  drawNote(rootStr, rootFret, "#f59e0b", NOTE_NAMES_SHARP[anchorNote]);

  svg += `</svg>`;
  return svg;
}

// ============================================================================
// 3. KEYBOARD / PIANO 2-OCTAVE SVG (Left Hand Bass + Right Hand Voicing)
// ============================================================================

const QUALITY_INTERVALS: Record<ParsedChord["quality"], number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  "7":   [0, 4, 7, 10],
  maj7:  [0, 4, 7, 11],
  m7:    [0, 3, 7, 10],
  sus4:  [0, 5, 7],
  sus2:  [0, 2, 7],
  add9:  [0, 2, 4, 7],
  dim:   [0, 3, 6],
  aug:   [0, 4, 8],
  "5":   [0, 7]
};

// Semitone offsets for white keys in one octave: C, D, E, F, G, A, B
const WHITE_KEY_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
// Black keys mapped by white-key index (after C, D, F, G, A)
const BLACK_KEYS: { afterWhite: number; semitone: number }[] = [
  { afterWhite: 0, semitone: 1 },
  { afterWhite: 1, semitone: 3 },
  { afterWhite: 3, semitone: 6 },
  { afterWhite: 4, semitone: 8 },
  { afterWhite: 5, semitone: 10 }
];

export function renderPianoChordSVG(chordSymbol: string): string {
  const parsed = parseChordSymbol(chordSymbol);
  if (!parsed) return "";

  // Left hand: bass/slash note in lower octave (0..11)
  const lhKeys = new Set<number>([parsed.bassIdx]);

  // Right hand: chord tones in upper octave (12..23), keeping voicing compact
  const intervals = QUALITY_INTERVALS[parsed.quality] || [0, 4, 7];
  const rhKeys = new Set<number>();
  for (const iv of intervals) {
    let midi = 12 + ((parsed.rootIdx + iv) % 12);
    // Keep right-hand voicing inside the upper octave (12..23) for neat 2-octave display
    rhKeys.add(midi);
  }

  const whiteW = 11;
  const whiteH = 54;
  const blackW = 7;
  const blackH = 33;
  const totalW = whiteW * 14; // 2 octaves = 14 white keys = 154px

  let svg = `<svg class="chord-svg chord-svg-piano" viewBox="0 0 ${totalW + 2} ${whiteH + 4}" role="img" aria-label="Teclado ${chordSymbol}">`;

  // Draw 14 white keys (octaves 0 and 1)
  for (let oct = 0; oct < 2; oct++) {
    WHITE_KEY_SEMITONES.forEach((semi, idx) => {
      const note = oct * 12 + semi;
      const x = (oct * 7 + idx) * whiteW + 1;
      let fill = "#f8fafc";
      if (lhKeys.has(note)) fill = "#38bdf8"; // Left Hand (blue)
      else if (rhKeys.has(note)) fill = "#f59e0b"; // Right Hand (amber)
      svg += `<rect x="${x}" y="2" width="${whiteW - 0.6}" height="${whiteH}" rx="1.5" fill="${fill}" stroke="#1e293b" stroke-width="0.9"/>`;
    });
  }

  // Draw 10 black keys on top
  for (let oct = 0; oct < 2; oct++) {
    BLACK_KEYS.forEach(({ afterWhite, semitone }) => {
      const note = oct * 12 + semitone;
      const x = (oct * 7 + afterWhite + 1) * whiteW - blackW / 2 + 0.7;
      let fill = "#0f172a";
      if (lhKeys.has(note)) fill = "#0284c7"; // Left Hand (deep sky blue)
      else if (rhKeys.has(note)) fill = "#d97706"; // Right Hand (deep amber)
      svg += `<rect x="${x}" y="2" width="${blackW}" height="${blackH}" rx="1.2" fill="${fill}" stroke="#090d16" stroke-width="0.8"/>`;
    });
  }

  svg += `</svg>`;
  return svg;
}

// ============================================================================
// 4. DRUMS GROOVE BEAT-GRIDS, DYNAMICS ROADMAP & VISUAL PULSE
// ============================================================================

interface DrumGroovePreset {
  id: string;
  name: string;
  dynamicLabel: string;
  intensity: 1 | 2 | 3 | 4; // 1=Suave(p), 2=Medio(mp), 3=Fuerte(mf/f), 4=Clímax(ff)
  steps: string[];          // e.g. ["1","&","2","&","3","&","4","&"]
  crash: number[];          // step indices
  hihat: { step: number; open?: boolean }[];
  snare: { step: number; rim?: boolean }[];
  kick: number[];
  note?: string;            // optional custom drummer cue note
}

function parseDynamicLevel(dyn?: string): { intensity: 1 | 2 | 3 | 4; label: string } | null {
  if (!dyn) return null;
  const d = dyn.trim().toLowerCase();
  if (d === "p" || d === "pp" || d.includes("suave")) return { intensity: 1, label: "p · Suave" };
  if (d === "mp" || d.includes("medio")) return { intensity: 2, label: "mp · Medio" };
  if (d === "mf" || d.includes("creciendo")) return { intensity: 3, label: "mf · Creciendo" };
  if (d === "f" || d.includes("fuerte")) return { intensity: 4, label: "f · Fuerte" };
  if (d === "ff" || d.includes("climax") || d.includes("clímax")) return { intensity: 4, label: "ff · Clímax" };
  return null;
}

/**
 * Parses an Option B custom groove definition:
 * {x_drum_groove: coro 4/4 CR:X....... HH:o.x.o.x. SN:..o...o. KK:o..oo...}
 */
export function parseCustomDrumGroove(
  name: string,
  body: string,
  dynamicOverride?: string,
  note?: string
): DrumGroovePreset | null {
  const tokens = body.trim().split(/\s+/);
  let isCompound68 = false;
  const tracks: Record<string, string> = {};

  for (const tok of tokens) {
    if (tok === "6/8" || tok === "12/8") {
      isCompound68 = true;
    } else if (/^[A-Za-z0-9]+:/.test(tok)) {
      const idx = tok.indexOf(":");
      const key = tok.slice(0, idx).toUpperCase();
      const pattern = tok.slice(idx + 1).replace(/\|/g, "");
      if (pattern.length > 0) {
        tracks[key] = pattern;
      }
    }
  }

  const maxLen = Math.max(0, ...Object.values(tracks).map((p) => p.length));
  if (maxLen === 0) return null;

  let steps: string[];
  if (isCompound68 || maxLen === 6) {
    steps = ["1", "2", "3", "4", "5", "6"].slice(0, maxLen);
  } else if (maxLen === 16) {
    steps = ["1", "e", "&", "a", "2", "e", "&", "a", "3", "e", "&", "a", "4", "e", "&", "a"];
  } else if (maxLen === 8) {
    steps = ["1", "&", "2", "&", "3", "&", "4", "&"];
  } else {
    steps = Array.from({ length: maxLen }, (_, i) => String(i + 1));
  }

  const crash: number[] = [];
  const hihat: { step: number; open?: boolean }[] = [];
  const snare: { step: number; rim?: boolean }[] = [];
  const kick: number[] = [];

  const crPat = tracks["CR"] || "";
  for (let i = 0; i < crPat.length; i++) {
    if (crPat[i] !== "." && crPat[i] !== "-") crash.push(i);
  }

  const hhPat = tracks["HH"] || tracks["RD"] || "";
  for (let i = 0; i < hhPat.length; i++) {
    const ch = hhPat[i];
    if (ch !== "." && ch !== "-") {
      hihat.push({ step: i, open: ch === "o" || ch === "O" });
    }
  }

  const snPat = tracks["SN"] || "";
  for (let i = 0; i < snPat.length; i++) {
    const ch = snPat[i];
    if (ch !== "." && ch !== "-") {
      snare.push({ step: i, rim: ch === "r" || ch === "R" || ch === "g" });
    }
  }

  const kkPat = tracks["KK"] || tracks["BD"] || "";
  for (let i = 0; i < kkPat.length; i++) {
    if (kkPat[i] !== "." && kkPat[i] !== "-") kick.push(i);
  }

  const dyn = parseDynamicLevel(dynamicOverride);
  const displayName = name.charAt(0).toUpperCase() + name.slice(1);

  return {
    id: `custom-${name}-${dynamicOverride || "std"}-${note ? "n" : "0"}`,
    name: `${displayName} (Custom)`,
    dynamicLabel: dyn ? dyn.label : "Custom",
    intensity: dyn ? dyn.intensity : 3,
    steps,
    crash,
    hihat,
    snare,
    kick,
    note
  };
}

function getDrumGrooveForSection(label: string, sectionType: string, isCompound68: boolean): DrumGroovePreset {
  const norm = `${label} ${sectionType}`.toLowerCase();

  if (isCompound68) {
    const steps68 = ["1", "2", "3", "4", "5", "6"];
    if (norm.includes("intro") || norm.includes("outro") || norm.includes("final")) {
      return {
        id: "intro68",
        name: "Pulso Suave 6/8",
        dynamicLabel: "p · Suave",
        intensity: 1,
        steps: steps68,
        crash: [0],
        hihat: [{ step: 0 }, { step: 3 }],
        snare: [],
        kick: [0]
      };
    }
    if (norm.includes("coro") || norm.includes("chorus") || norm.includes("puente") || norm.includes("bridge")) {
      return {
        id: "chorus68",
        name: "Groove 6/8 Abierto",
        dynamicLabel: norm.includes("puente") || norm.includes("bridge") ? "ff · Clímax" : "f · Fuerte",
        intensity: 4,
        steps: steps68,
        crash: [0],
        hihat: steps68.map((_, i) => ({ step: i, open: i === 0 || i === 3 })),
        snare: [{ step: 3 }],
        kick: [0, 2, 5]
      };
    }
    return {
      id: "verse68",
      name: "Rimshot 6/8",
      dynamicLabel: "mp · Medio",
      intensity: 2,
      steps: steps68,
      crash: [],
      hihat: steps68.map((_, i) => ({ step: i })),
      snare: [{ step: 3, rim: true }],
      kick: [0]
    };
  }

  // Standard 4/4 worship grooves (8 eighth-note steps: 1 & 2 & 3 & 4 &)
  const steps44 = ["1", "&", "2", "&", "3", "&", "4", "&"];

  if (norm.includes("intro") || norm.includes("outro") || norm.includes("final")) {
    return {
      id: "intro",
      name: "Pulso / Swell",
      dynamicLabel: "p · Suave",
      intensity: 1,
      steps: steps44,
      crash: [0],
      hihat: [{ step: 0 }, { step: 2 }, { step: 4 }, { step: 6 }],
      snare: [],
      kick: [0, 4]
    };
  }

  if (norm.includes("pre")) {
    return {
      id: "prechorus",
      name: "Build-Up / Toms",
      dynamicLabel: "mf · Creciendo",
      intensity: 3,
      steps: steps44,
      crash: [],
      hihat: [{ step: 0 }, { step: 2 }, { step: 4 }, { step: 6 }],
      snare: [{ step: 2 }, { step: 6 }, { step: 7 }],
      kick: [0, 2, 4, 6]
    };
  }

  if (norm.includes("puente") || norm.includes("bridge")) {
    return {
      id: "bridge",
      name: "Crescendo / Clímax",
      dynamicLabel: "ff · Clímax",
      intensity: 4,
      steps: steps44,
      crash: [0, 4],
      hihat: steps44.map((_, i) => ({ step: i, open: true })),
      snare: [{ step: 2 }, { step: 6 }, { step: 7 }],
      kick: [0, 2, 4, 6]
    };
  }

  if (norm.includes("coro") || norm.includes("chorus")) {
    return {
      id: "chorus",
      name: "Groove Abierto",
      dynamicLabel: "f · Fuerte",
      intensity: 4,
      steps: steps44,
      crash: [0],
      hihat: steps44.map((_, i) => ({ step: i, open: i % 2 === 0 })),
      snare: [{ step: 2 }, { step: 6 }],
      kick: [0, 3, 4]
    };
  }

  // Default Verso groove
  return {
    id: "verse",
    name: "Base / Rimshot",
    dynamicLabel: "mp · Medio",
    intensity: 2,
    steps: steps44,
    crash: [],
    hihat: steps44.map((_, i) => ({ step: i })),
    snare: [{ step: 2, rim: true }, { step: 6, rim: true }],
    kick: [0, 4]
  };
}

function renderDrumBeatGridSVG(groove: DrumGroovePreset): string {
  const numSteps = groove.steps.length;
  const left = 36;
  const top = 22;
  const colW = numSteps === 6 ? 34 : 28;
  const rowH = 22;
  const rows = [
    { key: "CR", label: "CR" },
    { key: "HH", label: "HH" },
    { key: "SN", label: "SN" },
    { key: "KK", label: "KK" }
  ];
  const width = left + numSteps * colW + 10;
  const height = top + rows.length * rowH + 8;

  let svg = `<svg class="drum-grid-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Patrón de batería ${groove.name}">`;

  // Beat header labels (1 & 2 & 3 & 4 &)
  groove.steps.forEach((stepLabel, sIdx) => {
    const cx = left + sIdx * colW + colW / 2;
    const isDownbeat = stepLabel !== "&";
    svg += `<text x="${cx}" y="13" font-size="10" font-weight="${isDownbeat ? "700" : "500"}" text-anchor="middle" fill="currentColor" opacity="${isDownbeat ? "0.9" : "0.45"}">${stepLabel}</text>`;
    // Vertical grid line
    svg += `<line x1="${left + sIdx * colW}" y1="${top}" x2="${left + sIdx * colW}" y2="${top + rows.length * rowH}" stroke="currentColor" stroke-opacity="${isDownbeat ? "0.22" : "0.1"}" stroke-width="1"/>`;
  });
  svg += `<line x1="${left + numSteps * colW}" y1="${top}" x2="${left + numSteps * colW}" y2="${top + rows.length * rowH}" stroke="currentColor" stroke-opacity="0.22" stroke-width="1"/>`;

  // Horizontal rows + track labels
  rows.forEach((r, rIdx) => {
    const y = top + rIdx * rowH;
    const cy = y + rowH / 2;
    svg += `<line x1="${left}" y1="${y}" x2="${left + numSteps * colW}" y2="${y}" stroke="currentColor" stroke-opacity="0.16" stroke-width="1"/>`;
    svg += `<text x="${left - 8}" y="${cy + 3.5}" font-size="9.5" font-weight="700" text-anchor="end" fill="currentColor" opacity="0.72">${r.label}</text>`;
  });
  svg += `<line x1="${left}" y1="${top + rows.length * rowH}" x2="${left + numSteps * colW}" y2="${top + rows.length * rowH}" stroke="currentColor" stroke-opacity="0.16" stroke-width="1"/>`;

  // Crash hits (gold diamond)
  groove.crash.forEach((sIdx) => {
    const cx = left + sIdx * colW + colW / 2;
    const cy = top + rowH * 0.5;
    svg += `<polygon points="${cx},${cy - 6} ${cx + 6},${cy} ${cx},${cy + 6} ${cx - 6},${cy}" fill="#fbbf24"/>`;
  });

  // Hi-Hat / Ride hits (amber X or open ring)
  groove.hihat.forEach(({ step, open }) => {
    const cx = left + step * colW + colW / 2;
    const cy = top + rowH * 1.5;
    if (open) {
      svg += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="none" stroke="#f59e0b" stroke-width="2"/>`;
    } else {
      svg += `<line x1="${cx - 4}" y1="${cy - 4}" x2="${cx + 4}" y2="${cy + 4}" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`;
      svg += `<line x1="${cx + 4}" y1="${cy - 4}" x2="${cx - 4}" y2="${cy + 4}" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`;
    }
  });

  // Snare / Rim hits (sky blue filled = snare, ring = rimshot)
  groove.snare.forEach(({ step, rim }) => {
    const cx = left + step * colW + colW / 2;
    const cy = top + rowH * 2.5;
    if (rim) {
      svg += `<circle cx="${cx}" cy="${cy}" r="5" fill="none" stroke="#38bdf8" stroke-width="2"/>`;
    } else {
      svg += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#38bdf8"/>`;
    }
  });

  // Kick hits (warm amber solid circle)
  groove.kick.forEach((sIdx) => {
    const cx = left + sIdx * colW + colW / 2;
    const cy = top + rowH * 3.5;
    svg += `<circle cx="${cx}" cy="${cy}" r="6" fill="#f59e0b"/>`;
  });

  svg += `</svg>`;
  return svg;
}

export function renderDrumsRoadmapHTML(
  chordproContent: string,
  options?: { flow?: string | null }
): string {
  const parsed = parseChordPro(chordproContent);
  const orderedSections = resolveOrderedSections(parsed, options?.flow);
  const timeSig = parsed.time || "4/4";
  const isCompound68 = timeSig.startsWith("6/8");
  const beatsPerBar = timeSig.startsWith("3/") ? 3 : isCompound68 ? 6 : 4;
  const bpm = Number(parsed.tempo) || 0;

  const activeSections = orderedSections
    .map((sec, originalIdx) => ({ sec, originalIdx }))
    .filter(({ sec }) => sec.drumCue || sec.lines.some((l) => l.type === "lyric" || l.type === "comment"));

  const sectionCards = activeSections.map(({ sec, originalIdx }, displayIdx) => {
    const label = sec.label || `Sección ${displayIdx + 1}`;
    const drumCommentNote = sec.lines
      .filter((l) => l.type === "comment" && l.instrument === "drums" && typeof l.content === "string")
      .map((l) => l.content as string)
      .join(" · ");

    let groove: DrumGroovePreset | null = null;
    if (sec.drumCue) {
      const defBody = parsed.drumGrooves[sec.drumCue.grooveName];
      const combinedNote = [sec.drumCue.note, drumCommentNote].filter(Boolean).join(" · ") || undefined;
      if (defBody) {
        groove = parseCustomDrumGroove(sec.drumCue.grooveName, defBody, sec.drumCue.dynamic, combinedNote);
      } else {
        // Fallback if groove name matches a built-in preset name
        const base = getDrumGrooveForSection(sec.drumCue.grooveName, sec.type, isCompound68);
        const dyn = parseDynamicLevel(sec.drumCue.dynamic);
        groove = {
          ...base,
          id: `${base.id}-${originalIdx}`,
          dynamicLabel: dyn ? dyn.label : base.dynamicLabel,
          intensity: dyn ? dyn.intensity : base.intensity,
          note: combinedNote
        };
      }
    }

    if (!groove) {
      const base = getDrumGrooveForSection(label, sec.type, isCompound68);
      groove = drumCommentNote ? { ...base, id: `${base.id}-n${originalIdx}`, note: drumCommentNote } : base;
    }

    const barsHtml = [1, 2, 3, 4]
      .map((lvl) => `<span class="dyn-bar dyn-lvl-${lvl} ${lvl <= groove!.intensity ? "is-lit" : ""}"></span>`)
      .join("");

    return {
      originalIdx,
      label,
      groove,
      pillHtml: `
        <button
          type="button"
          class="drum-section-card ${displayIdx === 0 ? "is-selected" : ""}"
          data-drum-section-index="${originalIdx}"
          data-drum-groove-id="${groove.id}"
          title="${label}: ${groove.name} (${groove.dynamicLabel})"
        >
          <span class="drum-card-top">
            <span class="drum-step-num">${displayIdx + 1}</span>
            <span class="drum-card-label">${label}</span>
          </span>
          <span class="drum-card-bottom">
            <span class="drum-dyn-bars" aria-label="Dinámica ${groove.dynamicLabel}">${barsHtml}</span>
            <span class="drum-card-groove">${groove.name}</span>
          </span>
        </button>
      `
    };
  });

  // Deduplicate groove SVG panels so clicking any section instantly shows its matching SVG grid
  const uniqueGrooves = new Map<string, DrumGroovePreset>();
  for (const item of sectionCards) {
    if (!uniqueGrooves.has(item.groove.id)) {
      uniqueGrooves.set(item.groove.id, item.groove);
    }
  }
  const initialGrooveId = sectionCards[0]?.groove.id || "";

  const groovePanelsHtml = Array.from(uniqueGrooves.values())
    .map(
      (g) => `
      <div class="drum-groove-panel ${g.id === initialGrooveId ? "is-active" : ""}" data-groove-panel="${g.id}">
        <div class="drum-groove-meta">
          <span class="font-semibold text-primary">${g.name}</span>
          <span class="badge badge-outline badge-sm">${g.dynamicLabel}</span>
        </div>
        ${g.note ? `<div class="drum-groove-note text-xs text-warning mb-2">🥁 ${g.note}</div>` : ""}
        ${renderDrumBeatGridSVG(g)}
        <div class="diagram-legend mt-1">
          <span>◆ Crash</span>
          <span>× / ○ Hi-Hat</span>
          <span class="legend-dot legend-lh"></span> Snare / Rim
          <span class="legend-dot legend-rh"></span> Bombo
        </div>
      </div>
    `
    )
    .join("");

  const pulseDotsHtml = Array.from({ length: beatsPerBar }, (_, i) =>
    `<span class="drum-pulse-dot ${i === 0 ? "is-accent" : ""}" data-beat-dot="${i}">${i + 1}</span>`
  ).join("");

  return `
    <div class="drums-roadmap" data-drum-bpm="${bpm}" data-drum-beats="${beatsPerBar}">
      <div class="drums-roadmap-header">
        <div class="drums-roadmap-meta">
          <span class="badge badge-primary">🥁 ${bpm ? `${bpm} BPM` : "Tempo libre"}</span>
          <span class="badge badge-outline">${timeSig}</span>
          <span class="badge badge-outline">${sectionCards.length} secciones</span>
        </div>
        ${
          bpm > 0
            ? `<div class="drum-pulse-bar">
                <button type="button" id="drum-pulse-toggle" class="btn btn-outline btn-sm drum-pulse-btn" aria-pressed="false">
                  ▶ Pulso
                </button>
                <div class="drum-pulse-dots" aria-hidden="true">${pulseDotsHtml}</div>
              </div>`
            : ""
        }
      </div>

      <div class="drums-layout-grid">
        <div class="drums-grooves-col">
          ${groovePanelsHtml || `<p class="text-secondary text-sm">Sin secciones definidas.</p>`}
        </div>
        <div class="drums-roadmap-flow" role="list" aria-label="Mapa de dinámica por sección">
          ${sectionCards.map((c) => c.pillHtml).join("")}
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// 5. MAIN RENDERER FOR /songs/diagrams
// ============================================================================

export function renderInstrumentDiagramsHTML(
  chordproContent: string,
  transpose: number,
  instrument: DiagramInstrument,
  options?: { flow?: string | null }
): string {
  if (instrument === "drums") {
    return renderDrumsRoadmapHTML(chordproContent, { flow: options?.flow });
  }

  const chords = extractUniqueChords(chordproContent, transpose);
  if (chords.length === 0) {
    return `<p class="text-secondary text-sm py-2">Esta canción no tiene acordes para graficar.</p>`;
  }

  const cards = chords
    .map((chord) => {
      let svg = "";
      if (instrument === "guitar") svg = renderGuitarChordSVG(chord);
      else if (instrument === "bass") svg = renderBassChordSVG(chord);
      else if (instrument === "keyboard") svg = renderPianoChordSVG(chord);
      if (!svg) return "";
      return `
        <div class="chord-diagram-card">
          <div class="chord-diagram-title">${chord}</div>
          ${svg}
        </div>
      `;
    })
    .join("");

  const legend =
    instrument === "keyboard"
      ? `<div class="diagram-legend"><span class="legend-dot legend-lh"></span> Mano Izq (Bajo) <span class="legend-dot legend-rh"></span> Mano Der (Acorde)</div>`
      : instrument === "bass"
      ? `<div class="diagram-legend"><span class="legend-dot legend-rh"></span> Nota Base / Bajo <span class="legend-dot legend-lh"></span> 5ta</div>`
      : "";

  return `
    ${legend}
    <div class="chord-diagrams-strip">
      ${cards}
    </div>
  `;
}
