import db from "../db/connection.ts";

export interface BandSongKey {
  band_id: number;
  song_id: number;
  voice_key: string;
  updated_by: number | null;
  updated_at: string;
}

export const ALL_MUSICAL_KEYS = [
  "C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B",
  "Cm", "C#m", "Dm", "D#m", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"
] as const;

export function getBandSongKey(bandId: number, songId: number): string | null {
  const row = db.query(`
    SELECT voice_key FROM band_song_keys WHERE band_id = ? AND song_id = ?
  `).get(bandId, songId) as { voice_key: string } | null;
  return row ? row.voice_key : null;
}

export function getBandSongKeysMap(bandId: number): Map<number, string> {
  const rows = db.query(`
    SELECT song_id, voice_key FROM band_song_keys WHERE band_id = ?
  `).all(bandId) as { song_id: number; voice_key: string }[];
  return new Map(rows.map((r) => [r.song_id, r.voice_key]));
}

export function setBandSongKey(
  bandId: number,
  songId: number,
  voiceKey: string,
  updatedBy?: number | null
): void {
  db.prepare(`
    INSERT INTO band_song_keys (band_id, song_id, voice_key, updated_by, updated_at)
    VALUES ($bandId, $songId, $voiceKey, $updatedBy, datetime('now'))
    ON CONFLICT(band_id, song_id) DO UPDATE SET
      voice_key = excluded.voice_key,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `).run({
    $bandId: bandId,
    $songId: songId,
    $voiceKey: voiceKey.trim(),
    $updatedBy: updatedBy ?? null
  });
}

export function deleteBandSongKey(bandId: number, songId: number): void {
  db.prepare("DELETE FROM band_song_keys WHERE band_id = ? AND song_id = ?").run(bandId, songId);
}
