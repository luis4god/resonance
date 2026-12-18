import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getAllSongs, getSongById, createSong, updateSong, searchSongs } from "../models/song.ts";
import { renderMusicianHTML, getNoteIndex, getTransposedNote } from "../services/chordpro.ts";
import { renderInstrumentDiagramsHTML, type DiagramInstrument } from "../services/chord-diagrams.ts";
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
  if (!content) return c.html("<div></div>");
  const html = renderMusicianHTML(content, transpose, { nashville, instrument, showAllCues });
  return c.html(html);
});

// Instrument Chord Diagrams endpoint for Live Mode
songs.post("/diagrams", async (c) => {
  const body = await c.req.parseBody();
  const content = (body.chordproContent as string) || "";
  const transpose = Number(body.transpose || 0);
  const rawInst = (body.instrument as string) || "guitar";
  const instrument: DiagramInstrument =
    rawInst === "bass" || rawInst === "keyboard" || rawInst === "drums" ? rawInst : "guitar";

  if (!content.trim()) return c.html("");
  const html = renderInstrumentDiagramsHTML(content, transpose, instrument);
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

// View Song Details
songs.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const song = getSongById(id);
  if (!song) return c.redirect("/songs");

  const user = c.get("user") as User;
  const renderedHTML = renderMusicianHTML(song.chordpro_content);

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

        <div class="card p-6">
          <div class="song-sheet" id="song-sheet-display">
            {/* Inject parsed ChordPro HTML */}
            <div dangerouslySetInnerHTML={{ __html: renderedHTML }} />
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

export default songs;
