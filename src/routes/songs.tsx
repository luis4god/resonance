import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getAllSongs, getSongById, createSong, updateSong, deleteSong, searchSongs } from "../models/song.ts";
import { renderMusicianHTML, parseChordPro, getNoteIndex, getTransposedNote } from "../services/chordpro.ts";
import { renderInstrumentDiagramsHTML, type DiagramInstrument } from "../services/chord-diagrams.ts";
import {
  getSongInstrumentParts,
  createSongInstrumentPart,
  deleteSongInstrumentPart,
  type InstrumentPartType
} from "../models/song-instrument-part.ts";
import { getAllMusicalRoles } from "../models/user-preference.ts";
import { ALL_MUSICAL_KEYS } from "../models/band-song-key.ts";
import { translateMusicalRole } from "../utils/i18n-es.ts";
import type { User } from "../models/user.ts";

const songs = new Hono();

songs.use("*", requireAuth);

// Helper to render songs list
function renderSongsList(songList: any[]) {
  return (
    <div class="songs-grid" id="songs-list">
      {songList.map((s) => (
        <div class="card hover-lift" id={`song-card-${s.id}`}>
          <div class="card-header flex justify-between align-center">
            <div>
              <h3>{s.title}</h3>
              <span class="text-secondary text-sm">{s.artist || "Tradicional"}</span>
            </div>
            <div class="song-meta-badge">
              {s.song_key && <span class="badge badge-primary">{s.song_key}</span>}
              {s.tempo && <span class="badge badge-outline">{s.tempo} BPM</span>}
            </div>
          </div>
          <div class="card-body">
            <div class="flex flex-wrap gap-1 mb-4">
              {(s.tags || "").split(",").map((tag: string) => {
                const t = tag.trim();
                if (!t) return null;
                return <span class="badge badge-secondary badge-sm">{t}</span>;
              })}
            </div>
            <div class="btn-group">
              <a href={`/songs/${s.id}`} class="btn btn-outline btn-sm">Ver Cifrado</a>
              <a href={`/songs/${s.id}/edit`} class="btn btn-outline btn-sm">Editar</a>
            </div>
          </div>
        </div>
      ))}
      {songList.length === 0 && (
        <div class="col-span-3 text-center py-8 text-secondary">
          No se encontraron canciones que coincidan con tu búsqueda.
        </div>
      )}
    </div>
  );
}

songs.get("/", (c) => {
  const user = c.get("user") as User;
  const songList = getAllSongs();
  return c.html(
    <Layout title="Biblioteca de Canciones" user={user}>
      <div class="flex justify-between align-center flex-wrap gap-3 mb-6">
        <div>
          <h2>Canciones de Alabanza</h2>
          <p class="text-secondary">Catálogo global compartido para todos los equipos de alabanza</p>
        </div>
        <a href="/songs/new" class="btn btn-primary">+ Nueva Canción</a>
      </div>

      {/* Search bar */}
      <div class="search-container mb-6">
        <input
          type="search"
          name="q"
          class="form-control"
          placeholder="Buscar por título, artista o etiquetas..."
          hx-get="/songs/search"
          hx-trigger="keyup changed delay:300ms, search"
          hx-target="#songs-list"
          hx-swap="outerHTML"
        />
      </div>

      {renderSongsList(songList)}
    </Layout>
  );
});

songs.get("/search", (c) => {
  const q = c.req.query("q") || "";
  const results = searchSongs(q);
  return c.html(renderSongsList(results));
});

// Create Song Form
songs.get("/new", (c) => {
  const user = c.get("user") as User;
  const defaultChordPro = `{title: Título de la Canción}
{artist: Nombre del Artista}
{key: G}
{tempo: 78}

{start_of_verse: Estrofa 1}
[G]Escribe tu [C]letra en ChordPro [G]aquí
Y observa cómo se [D]ve
{end_of_verse}
`;

  return c.html(
    <Layout title="Nueva Canción" user={user}>
      <div class="mb-4">
        <a href="/songs" class="btn btn-outline btn-sm">← Volver a Canciones</a>
      </div>

      <div class="two-col-grid">
        {/* Editor card */}
        <div class="card col-span-2 md:col-span-1">
          <div class="card-header">
            <h2>Editor de Canciones (ChordPro)</h2>
          </div>
          <div class="card-body">
            <form action="/songs" method="post" class="form">
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="title">Título de la Canción</label>
                  <input type="text" id="title" name="title" required class="form-control" placeholder="ej. Cuan Grande Es Dios" />
                </div>
                <div class="form-group">
                  <label for="artist">Artista</label>
                  <input type="text" id="artist" name="artist" class="form-control" placeholder="ej. Hillsong" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="songKey">Tono</label>
                  <input type="text" id="songKey" name="songKey" class="form-control" placeholder="ej. G" />
                </div>
                <div class="form-group">
                  <label for="tempo">Tempo (BPM)</label>
                  <input type="number" id="tempo" name="tempo" class="form-control" placeholder="ej. 78" />
                </div>
              </div>
              <div class="form-group">
                <label for="tags">Etiquetas (separadas por coma)</label>
                <input type="text" id="tags" name="tags" class="form-control" placeholder="Alabanza, Adoración, Gracia" />
              </div>
              <div class="form-group">
                <label for="chordproContent">Contenido ChordPro</label>
                <div class="chordpro-quick-inserts mb-2" aria-label="Insertar directivas rápidas">
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-guitar: }">+ 🎸 Guitarra</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-lead: }">+ ⚡ Líder</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-keyboard: }">+ 🎹 Teclado</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-bass: }">+ 🎸 Bajo</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-drums: }">+ 🥁 Batería</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-vocals: }">+ 🎤 Voces</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{x_drum_groove: coro 4/4 CR:X....... HH:o.x.o.x. SN:..o...o. KK:o..oo...}">+ Groove Batería</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{x_drums: coro | f | }">+ Usar Groove</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{flow: Intro, Verso 1, Coro, Verso 2, Coro, Puente, Coro}">+ Secuencia (flow)</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="[*STOP]">+ [*STOP]</button>
                </div>
                <textarea
                  id="chordproContent"
                  name="chordproContent"
                  required
                  rows={15}
                  class="form-control font-mono text-sm"
                  hx-post="/songs/preview"
                  hx-trigger="keyup changed delay:400ms"
                  hx-target="#chordpro-preview"
                >{defaultChordPro}</textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Guardar Canción en la Biblioteca</button>
            </form>
          </div>
        </div>

        {/* Preview Column */}
        <div class="col-span-2 md:col-span-1">
          <div class="card h-full">
            <div class="card-header">
              <h2>Vista Previa en Vivo</h2>
            </div>
            <div class="card-body bg-slate-900 border-radius-sm p-4 overflow-y-auto" id="chordpro-preview" style="max-height: 600px;">
              <div class="text-secondary text-center py-12">Escribe en el editor para ver la vista previa en vivo.</div>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
});

songs.post("/", async (c) => {
  const user = c.get("user") as User;
  const body = await c.req.parseBody();

  const title = body.title as string;
  const artist = body.artist as string;
  const songKey = body.songKey as string;
  const tempo = body.tempo ? Number(body.tempo) : undefined;
  const tags = body.tags as string;
  const chordproContent = body.chordproContent as string;

  try {
    createSong({
      title,
      artist,
      songKey,
      tempo,
      tags,
      chordproContent,
      createdBy: user.id
    });
    return c.redirect("/songs");
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 400);
  }
});

// Preview handler for HTMX
songs.post("/preview", async (c) => {
  const body = await c.req.parseBody();
  const content = body.chordproContent as string;
  const transpose = Number(body.transpose || 0);
  const nashville = body.nashville === "1" || body.nashville === "true";
  const instrument = (body.instrument as string) || undefined;
  const showAllCues = body.showAllCues === "1" || body.showAllCues === "true" || !instrument;
  const flow = (body.flow as string) || null;
  if (!content) return c.html("<div></div>");
  const html = renderMusicianHTML(content, transpose, { nashville, instrument, showAllCues, flow });
  return c.html(html);
});

// Instrument Chord Diagrams endpoint for Live Mode
songs.post("/diagrams", async (c) => {
  const body = await c.req.parseBody();
  const content = (body.chordproContent as string) || "";
  const transpose = Number(body.transpose || 0);
  const rawInst = (body.instrument as string) || "guitar";
  const flow = (body.flow as string) || null;
  const instrument: DiagramInstrument =
    rawInst === "bass" || rawInst === "keyboard" || rawInst === "drums" ? rawInst : "guitar";

  if (!content.trim()) return c.html("");
  const html = renderInstrumentDiagramsHTML(content, transpose, instrument, { flow });
  return c.html(html);
});

// Song Specific Preview for transposition
songs.post("/:id/preview", async (c) => {
  const id = Number(c.req.param("id"));
  const song = getSongById(id);
  if (!song) return c.text("Canción no encontrada", 404);

  const body = await c.req.parseBody();
  const transpose = Number(body.transpose || 0);
  const nashville = body.nashville === "1" || body.nashville === "true";
  const html = renderMusicianHTML(song.chordpro_content, transpose, { nashville });
  return c.html(html);
});

// Song instrument parts JSON endpoint for Live Mode
songs.get("/:id/parts.json", (c) => {
  const id = Number(c.req.param("id"));
  const parts = getSongInstrumentParts(id).map((p) => ({
    ...p,
    role_label: translateMusicalRole(p.role_name)
  }));
  return c.json({ parts });
});

songs.post("/:id/parts", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  const body = await c.req.parseBody();

  try {
    createSongInstrumentPart({
      songId: id,
      roleId: Number(body.roleId),
      partLabel: (body.partLabel as string) || "",
      sectionLabel: (body.sectionLabel as string) || null,
      partType: ((body.partType as string) || "voicings") as InstrumentPartType,
      content: (body.content as string) || "",
      referenceKey: (body.referenceKey as string) || null,
      createdBy: user.id
    });
    return c.redirect(`/songs/${id}#instrument-parts`);
  } catch (err: any) {
    return c.text(`Error al guardar parte: ${err.message}`, 400);
  }
});

songs.post("/:id/parts/:partId/delete", (c) => {
  const id = Number(c.req.param("id"));
  const partId = Number(c.req.param("partId"));
  deleteSongInstrumentPart(partId);
  return c.redirect(`/songs/${id}#instrument-parts`);
});

// View Song Details
songs.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const song = getSongById(id);
  if (!song) return c.redirect("/songs");

  const user = c.get("user") as User;
  const renderedHTML = renderMusicianHTML(song.chordpro_content);
  const parts = getSongInstrumentParts(id);
  const roles = getAllMusicalRoles();
  const parsedSong = parseChordPro(song.chordpro_content);
  const sectionLabels = Array.from(
    new Set(parsedSong.sections.map((s) => s.label).filter((l): l is string => Boolean(l)))
  );
  const PART_TYPE_LABELS: Record<string, string> = {
    tab: "Tablatura / Riff",
    voicings: "Voicings / Mano Izq-Der",
    arrangement: "Arreglo / Dinámica"
  };

  const originalKey = song.song_key || "";
  const isMinor = originalKey.endsWith('m');
  const root = isMinor ? originalKey.slice(0, -1) : originalKey;
  const originalIdx = getNoteIndex(root);
  const semitoneOffsets = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];

  return c.html(
    <Layout title={song.title} user={user}>
      <div class="flex justify-between align-center flex-wrap gap-2 mb-6">
        <a href="/songs" class="btn btn-outline btn-sm">← Volver a Canciones</a>
        <div class="btn-group">
          <a href={`/songs/${id}/edit`} class="btn btn-primary btn-sm">Editar Canción</a>
          {user.system_role === "admin" && (
            <form
              action={`/songs/${id}/delete`}
              method="post"
              onsubmit={`return confirm('¿Seguro que deseas eliminar "${song.title.replace(/'/g, "\\'")}" de la biblioteca?');`}
            >
              <button type="submit" class="btn btn-danger btn-sm">Eliminar Canción</button>
            </form>
          )}
        </div>
      </div>

      <div class="max-w-3xl mx-auto">
        <div class="flex items-center flex-wrap gap-3 mb-6 bg-slate-900 p-4 border border-slate-800 border-radius-sm justify-between">
          <div class="flex items-center flex-wrap gap-2">
            <span class="text-secondary font-medium">Transportar Tono:</span>
            <select
              name="transpose"
              class="form-control w-fit"
              hx-post={`/songs/${id}/preview`}
              hx-target="#song-sheet-display"
              hx-swap="innerHTML"
              style="padding: 0.4rem 2rem 0.4rem 0.8rem; height: auto;"
            >
              {semitoneOffsets.map((offset) => {
                let label = "";
                if (originalIdx === -1) {
                  label = `${offset >= 0 ? '+' : ''}${offset} semitonos`;
                } else {
                  const targetIdx = (originalIdx + offset + 120) % 12;
                  const useFlats = [1, 3, 5, 6, 8, 10].includes(targetIdx);
                  const noteName = getTransposedNote(originalIdx, offset, useFlats);
                  const keyName = noteName + (isMinor ? 'm' : '');
                  if (offset === 0) {
                    label = `${keyName} (Tono Original)`;
                  } else {
                    const sign = offset > 0 ? '+' : '';
                    label = `${keyName} (${sign}${offset})`;
                  }
                }
                return (
                  <option value={offset} selected={offset === 0}>
                    {label}
                  </option>
                );
              })}
            </select>
          </div>
          <div class="text-xs text-secondary italic">Transporta los acordes localmente.</div>
        </div>

        <div class="card p-6 mb-6">
          <div class="song-sheet" id="song-sheet-display">
            {/* Inject parsed ChordPro HTML */}
            <div dangerouslySetInnerHTML={{ __html: renderedHTML }} />
          </div>
        </div>

        {/* Level 3: Multi-Function Instrument Parts */}
        <div class="card" id="instrument-parts">
          <div class="card-header flex justify-between align-center flex-wrap gap-2">
            <div>
              <h2>🎸 Partes por Instrumento</h2>
              <p class="text-secondary text-sm">
                Riffs, tablaturas, voicings (Mano Izq/Der) o arreglos específicos sobre esta misma letra.
              </p>
            </div>
            <span class="badge badge-outline">{parts.length} parte{parts.length === 1 ? "" : "s"}</span>
          </div>
          <div class="card-body">
            {parts.length === 0 ? (
              <p class="text-secondary text-sm mb-4">
                Aún no hay partes específicas por instrumento para esta canción.
              </p>
            ) : (
              <div class="grid gap-3 mb-6">
                {parts.map((part) => (
                  <div class="instrument-part-card">
                    <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
                      <div class="flex items-center flex-wrap gap-2">
                        <span class="badge badge-primary badge-sm">{translateMusicalRole(part.role_name)}</span>
                        <strong class="text-primary">{part.part_label}</strong>
                        <span class="badge badge-outline badge-sm">{PART_TYPE_LABELS[part.part_type] || part.part_type}</span>
                        {part.section_label ? (
                          <span class="badge badge-info badge-sm">Sección: {part.section_label}</span>
                        ) : (
                          <span class="badge badge-secondary badge-sm">Toda la canción</span>
                        )}
                        {part.reference_key && (
                          <span class="badge badge-outline badge-sm font-mono">Tono ref: {part.reference_key}</span>
                        )}
                      </div>
                      {(user.system_role === "admin" || part.created_by === user.id) && (
                        <form action={`/songs/${id}/parts/${part.id}/delete`} method="post">
                          <button type="submit" class="btn btn-danger btn-sm">Eliminar</button>
                        </form>
                      )}
                    </div>
                    {part.part_type === "tab" ? (
                      <pre class="part-tab-pre">{part.content}</pre>
                    ) : (
                      <div class="part-text">{part.content}</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <details class="inline-swap-details">
              <summary class="btn btn-outline-primary btn-sm">+ Agregar Parte de Instrumento</summary>
              <form action={`/songs/${id}/parts`} method="post" class="form mt-4 pt-4 border-t">
                <div class="grid grid-cols-2 gap-4">
                  <div class="form-group">
                    <label for="partRoleId">Instrumento / Rol</label>
                    <select id="partRoleId" name="roleId" required class="form-control">
                      <option value="">-- Elegir Instrumento --</option>
                      {roles.map((r) => (
                        <option value={r.id}>{translateMusicalRole(r.name)}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="partType">Tipo de Parte</label>
                    <select id="partType" name="partType" required class="form-control">
                      <option value="voicings">Voicings / Mano Izq-Der</option>
                      <option value="tab">Tablatura / Riff</option>
                      <option value="arrangement">Arreglo / Dinámica</option>
                    </select>
                  </div>
                </div>
                <div class="form-group">
                  <label for="partLabel">Nombre / Función de la Parte</label>
                  <input
                    type="text"
                    id="partLabel"
                    name="partLabel"
                    required
                    class="form-control"
                    placeholder="ej. Guitarra Líder — Riff Intro / Teclado Mano Der — Synth"
                  />
                </div>
                <div class="grid grid-cols-2 gap-4">
                  <div class="form-group">
                    <label for="partSection">Sección (opcional)</label>
                    <select id="partSection" name="sectionLabel" class="form-control">
                      <option value="">-- Toda la canción --</option>
                      {sectionLabels.map((sec) => (
                        <option value={sec}>{sec}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="partRefKey">Tono en el que se escribió</label>
                    <select id="partRefKey" name="referenceKey" class="form-control">
                      <option value="">-- Sin tono fijo --</option>
                      {ALL_MUSICAL_KEYS.map((k) => (
                        <option value={k} selected={k === song.song_key}>{k}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div class="form-group">
                  <label for="partContent">Contenido (Tablatura, Voicings o Notas)</label>
                  <textarea
                    id="partContent"
                    name="content"
                    required
                    rows={5}
                    class="form-control font-mono text-sm"
                    placeholder={"ej. e|--10-12-10-8--|\nB|--------------|\n\no: Mano Izq: octavas en bajo · Mano Der: inversiones cerradas en G2 - D/F# - Em9"}
                  ></textarea>
                </div>
                <button type="submit" class="btn btn-primary btn-block">Guardar Parte de Instrumento</button>
              </form>
            </details>
          </div>
        </div>
      </div>
    </Layout>
  );
});

// Edit Song
songs.get("/:id/edit", (c) => {
  const id = Number(c.req.param("id"));
  const song = getSongById(id);
  if (!song) return c.redirect("/songs");

  const user = c.get("user") as User;
  const renderedHTML = renderMusicianHTML(song.chordpro_content);

  return c.html(
    <Layout title={`Editar: ${song.title}`} user={user}>
      <div class="mb-4">
        <a href={`/songs/${id}`} class="btn btn-outline btn-sm">← Volver a la Canción</a>
      </div>

      <div class="two-col-grid">
        <div class="card col-span-2 md:col-span-1">
          <div class="card-header">
            <h2>Editar Detalles de la Canción</h2>
          </div>
          <div class="card-body">
            <form action={`/songs/${id}`} method="post" class="form">
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="title">Título de la Canción</label>
                  <input type="text" id="title" name="title" value={song.title} required class="form-control" />
                </div>
                <div class="form-group">
                  <label for="artist">Artista</label>
                  <input type="text" id="artist" name="artist" value={song.artist || ""} class="form-control" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="songKey">Tono</label>
                  <input type="text" id="songKey" name="songKey" value={song.song_key || ""} class="form-control" />
                </div>
                <div class="form-group">
                  <label for="tempo">Tempo (BPM)</label>
                  <input type="number" id="tempo" name="tempo" value={song.tempo || ""} class="form-control" />
                </div>
              </div>
              <div class="form-group">
                <label for="tags">Etiquetas</label>
                <input type="text" id="tags" name="tags" value={song.tags || ""} class="form-control" />
              </div>
              <div class="form-group">
                <label for="chordproContent">Contenido ChordPro</label>
                <div class="chordpro-quick-inserts mb-2" aria-label="Insertar directivas rápidas">
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-guitar: }">+ 🎸 Guitarra</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-lead: }">+ ⚡ Líder</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-keyboard: }">+ 🎹 Teclado</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-bass: }">+ 🎸 Bajo</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-drums: }">+ 🥁 Batería</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{comment-vocals: }">+ 🎤 Voces</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{x_drum_groove: coro 4/4 CR:X....... HH:o.x.o.x. SN:..o...o. KK:o..oo...}">+ Groove Batería</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{x_drums: coro | f | }">+ Usar Groove</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="{flow: Intro, Verso 1, Coro, Verso 2, Coro, Puente, Coro}">+ Secuencia (flow)</button>
                  <button type="button" class="quick-insert-chip" data-insert-target="chordproContent" data-insert-snippet="[*STOP]">+ [*STOP]</button>
                </div>
                <textarea
                  id="chordproContent"
                  name="chordproContent"
                  required
                  rows={15}
                  class="form-control font-mono text-sm"
                  hx-post="/songs/preview"
                  hx-trigger="keyup changed delay:400ms"
                  hx-target="#chordpro-preview"
                >{song.chordpro_content}</textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Guardar Cambios</button>
            </form>
          </div>
        </div>

        {/* Preview Column */}
        <div class="col-span-2 md:col-span-1">
          <div class="card h-full">
            <div class="card-header">
              <h2>Vista Previa en Vivo</h2>
            </div>
            <div class="card-body bg-slate-900 border-radius-sm p-4 overflow-y-auto" id="chordpro-preview" style="max-height: 600px;">
              <div dangerouslySetInnerHTML={{ __html: renderedHTML }} />
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
});

songs.post("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody();

  const title = body.title as string;
  const artist = body.artist as string;
  const songKey = body.songKey as string;
  const tempo = body.tempo ? Number(body.tempo) : undefined;
  const tags = body.tags as string;
  const chordproContent = body.chordproContent as string;

  try {
    updateSong(id, {
      title,
      artist,
      songKey,
      tempo,
      tags,
      chordproContent
    });
    return c.redirect(`/songs/${id}`);
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 400);
  }
});

songs.post("/:id/delete", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") {
    return c.text("Solo los administradores pueden eliminar canciones.", 403);
  }
  const id = Number(c.req.param("id"));
  deleteSong(id);
  return c.redirect("/songs");
});

songs.delete("/:id", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") {
    return c.text("Solo los administradores pueden eliminar canciones.", 403);
  }
  const id = Number(c.req.param("id"));
  deleteSong(id);
  return c.text("");
});

export default songs;
