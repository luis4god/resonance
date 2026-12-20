import db from "../db/connection.ts";
import { setBandSongKey } from "./band-song-key.ts";

export interface Setlist {
  id: number;
  service_id: number;
  created_by: number | null;
  finalized: number;
  created_at: string;
  updated_at: string;
}

export interface SetlistItem {
  id: number;
  setlist_id: number;
  song_id: number;
  position: number;
  notes: string | null;
  song_key_override: string | null;
  arrangement_flow: string | null;
  transition_engine: string | null;
  transition_chords: string | null;
  band_voice_key: string | null;
  title: string;
  artist: string | null;
  song_key: string | null;
  tempo: number | null;
  chordpro_content: string;
}

export interface SetlistSuggestion {
  id: number;
  setlist_id: number;
  song_id: number;
  title: string;
  artist: string | null;
  song_key: string | null;
  suggested_key: string | null;
  suggested_by: number;
  suggested_by_name: string;
  status: "pending" | "accepted" | "rejected";
  note: string | null;
  created_at: string;
}

export function resolveEffectiveKey(item: {
  song_key_override: string | null;
  band_voice_key?: string | null;
  song_key: string | null;
}): {
  effectiveKey: string;
  source: "exception" | "band" | "original";
} {
  if (item.song_key_override) {
    return { effectiveKey: item.song_key_override, source: "exception" };
  }
  if (item.band_voice_key) {
    return { effectiveKey: item.band_voice_key, source: "band" };
  }
  return { effectiveKey: item.song_key || "G", source: "original" };
}

export function getSetlistByServiceId(serviceId: number): Setlist | null {
  return db.query("SELECT * FROM setlists WHERE service_id = ?").get(serviceId) as Setlist | null;
}

export function getOrCreateSetlist(serviceId: number, createdByUserId: number): Setlist {
  const existing = getSetlistByServiceId(serviceId);
  if (existing) return existing;

  db.prepare(`
    INSERT INTO setlists (service_id, created_by)
    VALUES (?, ?)
  `).run(serviceId, createdByUserId);

  return getSetlistByServiceId(serviceId)!;
}

export function getSetlistItems(setlistId: number): SetlistItem[] {
  return db.query(`
    SELECT sli.*,
           s.title,
           s.artist,
           s.song_key,
           s.tempo,
           s.chordpro_content,
           bsk.voice_key as band_voice_key
    FROM setlist_items sli
    JOIN setlists sl ON sli.setlist_id = sl.id
    JOIN services srv ON sl.service_id = srv.id
    JOIN songs s ON sli.song_id = s.id
    LEFT JOIN band_song_keys bsk ON bsk.band_id = srv.band_id AND bsk.song_id = sli.song_id
    WHERE sli.setlist_id = ?
    ORDER BY sli.position ASC
  `).all(setlistId) as SetlistItem[];
}

export function addItemToSetlist(
  setlistId: number,
  songId: number,
  notes?: string,
  keyOverride?: string | null
): void {
  const row = db.query(`
    SELECT COALESCE(MAX(position), 0) as max_pos
    FROM setlist_items
    WHERE setlist_id = ?
  `).get(setlistId) as { max_pos: number };

  const newPosition = row.max_pos + 1;

  db.prepare(`
    INSERT INTO setlist_items (setlist_id, song_id, position, notes, song_key_override)
    VALUES (?, ?, ?, ?, ?)
  `).run(setlistId, songId, newPosition, notes || null, keyOverride || null);
}

/**
 * Updates a setlist item's tone.
 * - scope = 'service': stores a one-time exception on setlist_items.song_key_override.
 * - scope = 'band': saves voice_key to band_song_keys for future services AND clears any 1x override on this item.
 */
export function updateSetlistItemTone(data: {
  itemId: number;
  targetKey: string;
  scope: "service" | "band";
  bandId: number | null;
  updatedBy?: number | null;
}): void {
  const cleanKey = data.targetKey.trim();
  if (!cleanKey) throw new Error("El tono no puede estar vacío.");

  const item = db.query("SELECT id, song_id FROM setlist_items WHERE id = ?").get(data.itemId) as {
    id: number;
    song_id: number;
  } | null;
  if (!item) throw new Error("Canción no encontrada en el repertorio.");

  db.transaction(() => {
    if (data.scope === "band" && data.bandId) {
      setBandSongKey(data.bandId, item.song_id, cleanKey, data.updatedBy);
      db.prepare("UPDATE setlist_items SET song_key_override = NULL WHERE id = ?").run(item.id);
    } else {
      db.prepare("UPDATE setlist_items SET song_key_override = ? WHERE id = ?").run(cleanKey, item.id);
    }
  })();
}

export function updateSetlistItemFlow(itemId: number, flow: string | null): void {
  const clean = flow ? flow.trim() : "";
  db.prepare("UPDATE setlist_items SET arrangement_flow = ? WHERE id = ?").run(
    clean || null,
    itemId
  );
}

export function updateSetlistItemTransition(
  itemId: number,
  engine: string | null,
  chords: string | null
): void {
  const cleanEngine = engine ? engine.trim() : "";
  const cleanChords = chords ? chords.trim() : "";
  db.prepare(
    "UPDATE setlist_items SET transition_engine = ?, transition_chords = ? WHERE id = ?"
  ).run(cleanEngine || null, cleanChords || null, itemId);
}

export function removeItemFromSetlist(itemId: number): void {
  db.transaction(() => {
    const item = db.query("SELECT setlist_id, position FROM setlist_items WHERE id = ?").get(itemId) as {
      setlist_id: number;
      position: number;
    } | null;
    if (!item) return;

    db.prepare("DELETE FROM setlist_items WHERE id = ?").run(itemId);

    db.prepare(`
      UPDATE setlist_items
      SET position = position - 1
      WHERE setlist_id = ? AND position > ?
    `).run(item.setlist_id, item.position);
  })();
}

export function reorderSetlistItems(setlistId: number, itemIds: number[]): void {
  db.transaction(() => {
    const stmt = db.prepare(`
      UPDATE setlist_items
      SET position = $pos
      WHERE id = $id AND setlist_id = $setlistId
    `);

    itemIds.forEach((id, index) => {
      stmt.run({
        $pos: index + 1,
        $id: id,
        $setlistId: setlistId
      });
    });
  })();
}

export function finalizeSetlist(setlistId: number, finalized: boolean): void {
  db.prepare(`
    UPDATE setlists
    SET finalized = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(finalized ? 1 : 0, setlistId);
}

// Suggestions (supports suggesting a new song, a new song with tone, or a tone change for an existing song)
export function addSuggestion(
  setlistId: number,
  songId: number,
  suggestedByUserId: number,
  note?: string,
  suggestedKey?: string | null
): void {
  db.prepare(`
    INSERT INTO setlist_suggestions (setlist_id, song_id, suggested_by, note, suggested_key)
    VALUES (?, ?, ?, ?, ?)
  `).run(setlistId, songId, suggestedByUserId, note || null, suggestedKey?.trim() || null);
}

export function getSuggestions(setlistId: number): SetlistSuggestion[] {
  return db.query(`
    SELECT ss.*, s.title, s.artist, s.song_key, u.display_name as suggested_by_name
    FROM setlist_suggestions ss
    JOIN songs s ON ss.song_id = s.id
    JOIN users u ON ss.suggested_by = u.id
    WHERE ss.setlist_id = ?
    ORDER BY ss.created_at DESC
  `).all(setlistId) as SetlistSuggestion[];
}

export function updateSuggestionStatus(
  suggestionId: number,
  status: "accepted" | "rejected",
  options?: {
    saveToBand?: boolean;
    bandId?: number | null;
    acceptedBy?: number | null;
  }
): void {
  db.transaction(() => {
    db.prepare(`
      UPDATE setlist_suggestions
      SET status = ?
      WHERE id = ?
    `).run(status, suggestionId);

    if (status === "accepted") {
      const sug = db.query(`
        SELECT setlist_id, song_id, note, suggested_key
        FROM setlist_suggestions
        WHERE id = ?
      `).get(suggestionId) as {
        setlist_id: number;
        song_id: number;
        note: string | null;
        suggested_key: string | null;
      } | null;

      if (!sug) return;

      const existingItem = db.query(`
        SELECT id FROM setlist_items
        WHERE setlist_id = ? AND song_id = ?
        LIMIT 1
      `).get(sug.setlist_id, sug.song_id) as { id: number } | null;

      if (existingItem) {
        // Song is already in the setlist -> apply the suggested tone if present
        if (sug.suggested_key) {
          updateSetlistItemTone({
            itemId: existingItem.id,
            targetKey: sug.suggested_key,
            scope: options?.saveToBand && options?.bandId ? "band" : "service",
            bandId: options?.bandId ?? null,
            updatedBy: options?.acceptedBy ?? null
          });
        }
      } else {
        // Song is not yet in the setlist -> add it and apply suggested tone if present
        if (sug.suggested_key && options?.saveToBand && options?.bandId) {
          setBandSongKey(options.bandId, sug.song_id, sug.suggested_key, options.acceptedBy);
          addItemToSetlist(sug.setlist_id, sug.song_id, sug.note || "Canción sugerida", null);
        } else {
          addItemToSetlist(
            sug.setlist_id,
            sug.song_id,
            sug.note || "Canción sugerida",
            sug.suggested_key || null
          );
        }
      }
    }
  })();
}
