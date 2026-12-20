export interface ChordSegment {
  chord?: string;
  text: string;
}

export interface ChordProLine {
  type: "lyric" | "comment" | "empty";
  content?: ChordSegment[] | string;
  instrument?: string; // e.g. "guitar", "lead", "keyboard", "bass", "drums", "vocals"
  raw: string;
}

export interface SectionDrumDirective {
  grooveName: string;
  dynamic?: string;
  note?: string;
}

export interface ChordProSection {
  type: "verse" | "chorus" | "bridge" | "intro" | "outro" | "tag" | "default";
  label?: string;
  drumCue?: SectionDrumDirective;
  lines: ChordProLine[];
}

export interface ParsedChordPro {
  title: string;
  artist: string;
  key: string;
  tempo: string;
  time: string;
  flow: string[];
  drumGrooves: Record<string, string>;
  sections: ChordProSection[];
}

// Regex definitions (supports hyphenated conditional directives like {comment-drums: ...})
const CHORD_REGEX = /\[([^\]]+)\]/g;
const DIRECTIVE_REGEX = /^\{([\w-]+)(?::?\s*(.+))?\}$/;

const INSTRUMENT_CUE_META: Record<string, { icon: string; label: string }> = {
  guitar: { icon: "🎸", label: "Guitarra" },
  lead: { icon: "⚡", label: "Guitarra Líder" },
  keyboard: { icon: "🎹", label: "Teclado" },
  keys: { icon: "🎹", label: "Teclado" },
  bass: { icon: "🎸", label: "Bajo" },
  drums: { icon: "🥁", label: "Batería" },
  vocals: { icon: "🎤", label: "Voces" }
};

function normalizeCueInstrument(raw: string): string {
  const k = raw.trim().toLowerCase();
  if (k === "keys" || k === "piano" || k === "teclado") return "keyboard";
  if (k === "guitarra") return "guitar";
  if (k === "bajo") return "bass";
  if (k === "bateria" || k === "batería") return "drums";
  if (k === "voz" || k === "voces" || k === "choir" || k === "coro") return "vocals";
  return k;
}

export function parseChordPro(content: string): ParsedChordPro {
  const result: ParsedChordPro = {
    title: "",
    artist: "",
    key: "",
    tempo: "",
    time: "",
    flow: [],
    drumGrooves: {},
    sections: []
  };

  const lines = content.split(/\r?\n/);
  let currentSection: ChordProSection = { type: "default", lines: [] };

  for (let line of lines) {
    line = line.trimEnd();

    // Skip comment-only source lines starting with #
    if (line.trimStart().startsWith("#")) {
      continue;
    }

    // Check for directives
    const directiveMatch = line.trim().match(DIRECTIVE_REGEX);
    if (directiveMatch) {
      const name = directiveMatch[1].toLowerCase();
      const val = directiveMatch[2] ? directiveMatch[2].trim() : "";

      // Conditional instrument comment: {comment-guitar: ...} / {c-drums: ...}
      const condCommentMatch = name.match(/^(?:comment|c)-([\w-]+)$/);
      if (condCommentMatch) {
        currentSection.lines.push({
          type: "comment",
          content: val,
          instrument: normalizeCueInstrument(condCommentMatch[1]),
          raw: line
        });
        continue;
      }

      switch (name) {
        case "title":
        case "t":
          result.title = val;
          break;
        case "artist":
        case "a":
          result.artist = val;
          break;
        case "key":
        case "k":
          result.key = val;
          break;
        case "tempo":
          result.tempo = val;
          break;
        case "time":
        case "compas":
          result.time = val;
          break;
        case "flow":
        case "arrangement":
        case "secuencia":
          result.flow = val
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          break;
        case "x_drum_groove": {
          // Format: {x_drum_groove: <name> [4/4|6/8] CR:... HH:... SN:... KK:...}
          const spaceIdx = val.search(/\s/);
          if (spaceIdx > 0) {
            const grooveName = val.slice(0, spaceIdx).trim().toLowerCase();
            const grooveBody = val.slice(spaceIdx + 1).trim();
            if (grooveName && grooveBody) {
              result.drumGrooves[grooveName] = grooveBody;
            }
          }
          break;
        }
        case "x_drums": {
          // Format: {x_drums: <grooveName> [| dynamic] [| note]}
          const parts = val.split("|").map((p) => p.trim()).filter((p) => p.length > 0);
          if (parts.length > 0) {
            currentSection.drumCue = {
              grooveName: parts[0].toLowerCase(),
              dynamic: parts[1] || undefined,
              note: parts[2] || undefined
            };
          }
          break;
        }
        case "start_of_verse":
        case "sov":
          if (currentSection.lines.length > 0 || currentSection.drumCue) {
            result.sections.push(currentSection);
          }
          currentSection = { type: "verse", label: val || "Verse", lines: [] };
          break;
        case "end_of_verse":
        case "eov":
          result.sections.push(currentSection);
          currentSection = { type: "default", lines: [] };
          break;
        case "start_of_chorus":
        case "soc":
          if (currentSection.lines.length > 0 || currentSection.drumCue) {
            result.sections.push(currentSection);
          }
          currentSection = { type: "chorus", label: val || "Chorus", lines: [] };
          break;
        case "end_of_chorus":
        case "eoc":
          result.sections.push(currentSection);
          currentSection = { type: "default", lines: [] };
          break;
        case "start_of_bridge":
        case "sob":
          if (currentSection.lines.length > 0 || currentSection.drumCue) {
            result.sections.push(currentSection);
          }
          currentSection = { type: "bridge", label: val || "Bridge", lines: [] };
          break;
        case "end_of_bridge":
        case "eob":
          result.sections.push(currentSection);
          currentSection = { type: "default", lines: [] };
          break;
        case "comment":
        case "c":
          currentSection.lines.push({
            type: "comment",
            content: val,
            raw: line
          });
          break;
      }
      continue;
    }

    // Empty line
    if (line.trim() === "") {
      currentSection.lines.push({
        type: "empty",
        raw: ""
      });
      continue;
    }

    // Parse lyric line with chords
    const segments: ChordSegment[] = [];
    let lastIndex = 0;
    let match;

    // Reset regex index
    CHORD_REGEX.lastIndex = 0;

    while ((match = CHORD_REGEX.exec(line)) !== null) {
      const chord = match[1];
      const matchIndex = match.index;

      // Extract preceding text
      const text = line.substring(lastIndex, matchIndex);
      if (text !== "" || lastIndex === 0) {
        // If it's the very first segment and empty, only add if there's no chord
        // Otherwise, add the preceding text
        segments.push({
          chord: segments.length === 0 && text === "" ? undefined : undefined,
          text: text
        });
      }

      // Add segment with chord (and the text after it will be added in next iteration/post-loop)
      segments.push({
        chord: chord,
        text: ""
      });

      lastIndex = CHORD_REGEX.lastIndex;
    }

    // Add trailing text
    if (lastIndex < line.length) {
      const remainingText = line.substring(lastIndex);
      if (segments.length > 0 && segments[segments.length - 1].chord && segments[segments.length - 1].text === "") {
        segments[segments.length - 1].text = remainingText;
      } else {
        segments.push({ text: remainingText });
      }
    } else if (segments.length > 0 && segments[segments.length - 1].chord && segments[segments.length - 1].text === "") {
      // If line ends immediately after a chord, add a trailing space/empty text
      segments[segments.length - 1].text = " ";
    }

    // If no chords found at all
    if (segments.length === 0) {
      segments.push({ text: line });
    }

    currentSection.lines.push({
      type: "lyric",
      content: segments,
      raw: line
    });
  }

  // Push final section if not empty
  if (currentSection.lines.length > 0) {
    result.sections.push(currentSection);
  }

  return result;
}

const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALE_FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export function getNoteIndex(note: string): number {
  const cleanNote = note.trim();
  const idx = SCALE.indexOf(cleanNote);
  if (idx !== -1) return idx;
  const idxFlat = SCALE_FLATS.indexOf(cleanNote);
  if (idxFlat !== -1) return idxFlat;
  
  if (cleanNote === 'B#') return 0;
  if (cleanNote === 'Cb') return 11;
  if (cleanNote === 'E#') return 5;
  if (cleanNote === 'Fb') return 4;
  return -1;
}

export function getTransposedNote(noteIndex: number, semitones: number, useFlats: boolean): string {
  const newIndex = (noteIndex + semitones + 120) % 12;
  return useFlats ? SCALE_FLATS[newIndex] : SCALE[newIndex];
}

export function transposeChord(chord: string, semitones: number, useFlats: boolean = false): string {
  if (semitones === 0) return chord;
  
  if (chord.includes('/')) {
    return chord.split('/').map(c => transposeChord(c, semitones, useFlats)).join('/');
  }

  const match = chord.match(/^([A-G][b#]?)(.*)$/);
  if (!match) return chord;

  const root = match[1];
  const suffix = match[2];

  const idx = getNoteIndex(root);
  if (idx === -1) return chord;

  const transposedRoot = getTransposedNote(idx, semitones, useFlats);
  return transposedRoot + suffix;
}

export function getTransposeOffset(originalKey: string | null, targetKey: string | null): number {
  if (!originalKey || !targetKey) return 0;
  
  const cleanOriginal = originalKey.trim().replace(/m$/, '');
  const cleanTarget = targetKey.trim().replace(/m$/, '');
  
  const origIdx = getNoteIndex(cleanOriginal);
  const targetIdx = getNoteIndex(cleanTarget);
  
  if (origIdx === -1 || targetIdx === -1) return 0;
  
  let diff = targetIdx - origIdx;
  while (diff < -5) diff += 12;
  while (diff > 6) diff -= 12;
  return diff;
}


const NASHVILLE_DEGREES = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"];

export function chordToNashville(chord: string, keyRootIdx: number): string {
  if (keyRootIdx < 0) return chord;
  const parts = chord.split("/");
  const converted = parts.map((part) => {
    const match = part.trim().match(/^([A-G][#b]?)(.*)$/);
    if (!match) return part;
    const [, root, suffix] = match;
    const noteIdx = getNoteIndex(root);
    if (noteIdx === -1) return part;
    const degree = NASHVILLE_DEGREES[(noteIdx - keyRootIdx + 120) % 12];
    return `${degree}${suffix}`;
  });
  return converted.join("/");
}

type WordUnit =
  | { type: "word"; pairs: { chord?: string; text: string }[] }
  | { type: "space" };

/**
 * Groups ChordPro line segments into unbreakable word-units split at whitespace boundaries.
 * Ensures mid-word chords (e.g. A[G]mazing or po[D]der) stay together when wrapping on narrow phones.
 */
function groupSegmentsIntoWords(segments: ChordSegment[]): WordUnit[] {
  const units: WordUnit[] = [];
  let currentWord: { chord?: string; text: string }[] = [];
  let carryChord: string | undefined = undefined;

  const flushCarry = () => {
    if (carryChord) {
      currentWord.push({ chord: carryChord, text: "" });
      carryChord = undefined;
    }
  };

  const flushWord = () => {
    flushCarry();
    if (currentWord.length > 0) {
      units.push({ type: "word", pairs: currentWord });
      currentWord = [];
    }
  };

  for (const seg of segments) {
    const rawText = seg.text || "";
    if (seg.chord) {
      flushCarry();
      carryChord = seg.chord;
    }

    const tokens = rawText.split(/(\s+)/).filter((t) => t.length > 0);
    if (tokens.length === 0) {
      continue;
    }

    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        flushWord();
        units.push({ type: "space" });
      } else {
        currentWord.push({ chord: carryChord, text: token });
        carryChord = undefined;
      }
    }
  }

  flushWord();
  return units;
}

function normalizeSectionToken(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const FLOW_ALIASES: Record<string, string[]> = {
  v1: ["verso 1", "estrofa 1", "verse 1", "verso"],
  v2: ["verso 2", "estrofa 2", "verse 2"],
  v3: ["verso 3", "estrofa 3", "verse 3"],
  v4: ["verso 4", "estrofa 4", "verse 4"],
  c: ["coro", "coro 1", "chorus", "chorus 1"],
  c1: ["coro 1", "coro", "chorus 1", "chorus"],
  c2: ["coro 2", "chorus 2"],
  pc: ["pre-coro", "pre coro", "precoro", "pre-chorus"],
  p: ["puente", "bridge"],
  b: ["puente", "bridge"],
  i: ["intro", "introduccion"],
  o: ["outro", "final"]
};

/**
 * Resolves the linear playing order of sections.
 * When a flow is defined (per-service override or song's {flow: ...}), repeated sections
 * are expanded linearly so musicians read top-to-bottom without jumping back.
 */
export function resolveOrderedSections(
  parsed: ParsedChordPro,
  flowOverride?: string | null
): ChordProSection[] {
  const tokens = flowOverride && flowOverride.trim()
    ? flowOverride.split(",").map((s) => s.trim()).filter(Boolean)
    : parsed.flow;

  if (!tokens || tokens.length === 0) {
    return parsed.sections;
  }

  // Build lookup of first defined section per normalized label
  const byLabel = new Map<string, ChordProSection>();
  for (const sec of parsed.sections) {
    if (!sec.label) continue;
    const key = normalizeSectionToken(sec.label);
    if (!byLabel.has(key)) {
      byLabel.set(key, sec);
    }
  }

  const expanded: ChordProSection[] = [];
  for (const rawToken of tokens) {
    const norm = normalizeSectionToken(rawToken);
    let matched = byLabel.get(norm);

    if (!matched && FLOW_ALIASES[norm]) {
      for (const candidate of FLOW_ALIASES[norm]) {
        if (byLabel.has(candidate)) {
          matched = byLabel.get(candidate);
          break;
        }
      }
    }

    // Fallback: partial startsWith match (e.g. "Coro" matching "Coro 1")
    if (!matched) {
      for (const [k, sec] of byLabel.entries()) {
        if (k.startsWith(norm) || norm.startsWith(k)) {
          matched = sec;
          break;
        }
      }
    }

    if (matched) {
      expanded.push({ ...matched, label: matched.label || rawToken });
    }
  }

  return expanded.length > 0 ? expanded : parsed.sections;
}

export function renderMusicianHTML(
  chordproContent: string,
  transpose: number = 0,
  options?: { nashville?: boolean; instrument?: string; showAllCues?: boolean; flow?: string | null }
): string {
  const parsed = parseChordPro(chordproContent);
  const orderedSections = resolveOrderedSections(parsed, options?.flow);
  const useNashville = Boolean(options?.nashville);
  const activeInstrument = options?.instrument ? normalizeCueInstrument(options.instrument) : undefined;
  const showAllCues = Boolean(options?.showAllCues);
  let html = `<div class="chordpro-musician-view">`;

  // Determine effective key index & flat preference
  let useFlats = false;
  let effectiveKeyIdx = -1;
  if (parsed.key) {
    const cleanKey = parsed.key.trim().replace(/m$/, '');
    const originalKeyIdx = getNoteIndex(cleanKey);
    if (originalKeyIdx !== -1) {
      effectiveKeyIdx = (originalKeyIdx + transpose + 120) % 12;
      const flatIndices = [1, 3, 5, 6, 8, 10]; // Db, Eb, F, Gb, Ab, Bb
      useFlats = flatIndices.includes(effectiveKeyIdx);
    }
  }

  // Render headers if present
  if (parsed.title || parsed.artist || parsed.key || parsed.tempo) {
    html += `<div class="song-header">`;
    if (parsed.title) html += `<h2 class="song-title">${parsed.title}</h2>`;
    if (parsed.artist) html += `<p class="song-artist">por ${parsed.artist}</p>`;
    html += `<div class="song-meta">`;
    if (parsed.key) {
      const isMinor = parsed.key.endsWith('m');
      const rootNote = isMinor ? parsed.key.slice(0, -1) : parsed.key;
      const idx = getNoteIndex(rootNote);
      const transposedKey = idx !== -1
        ? getTransposedNote(idx, transpose, useFlats) + (isMinor ? 'm' : '')
        : parsed.key;
      html += `<span class="meta-tag key-tag" data-original-key="${parsed.key}" data-current-key="${transposedKey}">Tono: ${transposedKey}${useNashville ? " · Nashville" : ""}</span>`;
    }
    if (parsed.tempo) html += `<span class="meta-tag tempo-tag">${parsed.tempo} BPM</span>`;
    html += `</div></div>`;
  }

  // Render sections in linear playing order
  orderedSections.forEach((section, sIndex) => {
    const secClass = `section section-${section.type}`;
    html += `<div class="${secClass}" data-section-index="${sIndex}">`;
    if (section.label) {
      html += `<h3 class="section-label">${section.label}</h3>`;
    }

    html += `<div class="section-body">`;
    section.lines.forEach((line) => {
      if (line.type === "empty") {
        html += `<div class="line line-empty">&nbsp;</div>`;
      } else if (line.type === "comment") {
        if (line.instrument) {
          // Instrument-specific cue: show if matching active instrument or showAllCues
          if (!showAllCues && activeInstrument && line.instrument !== activeInstrument) {
            return;
          }
          const meta = INSTRUMENT_CUE_META[line.instrument] || { icon: "🎵", label: line.instrument };
          html += `<div class="line line-comment line-cue cue-${line.instrument}"><span class="cue-badge">${meta.icon} ${meta.label}</span> <span>${line.content}</span></div>`;
        } else {
          html += `<div class="line line-comment">${line.content}</div>`;
        }
      } else if (line.type === "lyric" && Array.isArray(line.content)) {
        // Check if the line actually has chords or annotations
        const hasChords = line.content.some((seg) => seg.chord !== undefined);

        if (hasChords) {
          const wordUnits = groupSegmentsIntoWords(line.content);
          html += `<div class="line line-lyric-with-chords">`;
          wordUnits.forEach((unit) => {
            if (unit.type === "space") {
              html += `<span class="word-space">&nbsp;</span>`;
            } else {
              html += `<span class="word">`;
              unit.pairs.forEach((seg) => {
                html += `<span class="segment">`;
                if (seg.chord) {
                  if (seg.chord.startsWith("*")) {
                    // Official ChordPro v6 inline annotation (e.g. [*STOP], [*CRASH]) - never transposed
                    const cueLabel = seg.chord.slice(1).trim();
                    html += `<span class="chord chord-annotation">${cueLabel}</span>`;
                  } else {
                    const transposedChord = transposeChord(seg.chord, transpose, useFlats);
                    const displayChord =
                      useNashville && effectiveKeyIdx !== -1
                        ? chordToNashville(transposedChord, effectiveKeyIdx)
                        : transposedChord;
                    html += `<span class="chord">${displayChord}</span>`;
                  }
                } else {
                  html += `<span class="chord empty-chord">&nbsp;</span>`;
                }
                html += `<span class="lyric">${seg.text || "&nbsp;"}</span>`;
                html += `</span>`;
              });
              html += `</span>`;
            }
          });
          html += `</div>`;
        } else {
          // Plain lyric line
          const plainText = line.content.map((seg) => seg.text).join("");
          html += `<div class="line line-lyric-plain">${plainText || "&nbsp;"}</div>`;
        }
      }
    });
    html += `</div></div>`;
  });

  html += `</div>`;
  return html;
}

export function renderProjectionHTML(
  chordproContent: string,
  options?: { flow?: string | null }
): string {
  const parsed = parseChordPro(chordproContent);
  const orderedSections = resolveOrderedSections(parsed, options?.flow);
  let html = `<div class="chordpro-projection-view">`;

  // For projection, we split sections into separate screen slides in exact playing sequence
  orderedSections.forEach((section, sIndex) => {
    const projectedLines: string[] = [];

    section.lines.forEach((line) => {
      if (line.type === "lyric" && Array.isArray(line.content)) {
        // Strip all chords and combine text segments
        const cleanText = line.content.map((seg) => seg.text).join("").trim();
        // Skip instrumental-only lines (e.g. "| | |" or "(x2)" left after stripping chords)
        const withoutMarkers = cleanText.replace(/\(\s*x?\d+x?\s*\)|[|\-–—/\\·•.,:;()\[\]\s]/gi, "");
        if (cleanText && withoutMarkers.length > 0) {
          projectedLines.push(cleanText);
        }
      }
    });

    // Only project sections with actual singable lyrics
    if (projectedLines.length === 0) return;

    html += `<div class="slide" data-slide-index="${sIndex}">`;
    if (section.label) {
      html += `<div class="slide-label">${section.label}</div>`;
    }
    html += `<div class="slide-content">`;

    projectedLines.forEach((cleanText) => {
      html += `<p class="projection-line">${cleanText}</p>`;
    });

    html += `</div></div>`;
  });

  html += `</div>`;
  return html;
}
