import db from "../db/connection.ts";

export interface Song {
  id: number;
  title: string;
  artist: string | null;
  song_key: string | null;
  tempo: number | null;
  chordpro_content: string;
  tags: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export function getAllSongs(): Song[] {
  return db.query("SELECT * FROM songs ORDER BY title ASC").all() as Song[];
}

export function getSongById(id: number): Song | null {
  return db.query("SELECT * FROM songs WHERE id = ?").get(id) as Song | null;
}

export function createSong(data: {
  title: string;
  artist?: string;
  songKey?: string;
  tempo?: number;
  chordproContent: string;
  tags?: string;
  createdBy?: number;
}): number {
  const result = db.prepare(`
    INSERT INTO songs (title, artist, song_key, tempo, chordpro_content, tags, created_by)
    VALUES ($title, $artist, $songKey, $tempo, $chordproContent, $tags, $createdBy)
  `).run({
    $title: data.title,
    $artist: data.artist || null,
    $songKey: data.songKey || null,
    $tempo: data.tempo || null,
    $chordproContent: data.chordproContent,
    $tags: data.tags || null,
    $createdBy: data.createdBy || null
  });
  return result.lastInsertRowid as number;
}

export function updateSong(id: number, data: {
  title?: string;
  artist?: string;
  songKey?: string;
  tempo?: number;
  chordproContent?: string;
  tags?: string;
}): void {
  const sets: string[] = ["updated_at = datetime('now')"];
  const params: Record<string, any> = { $id: id };

  if (data.title !== undefined) {
    sets.push("title = $title");
    params["$title"] = data.title;
  }
  if (data.artist !== undefined) {
    sets.push("artist = $artist");
    params["$artist"] = data.artist || null;
  }
  if (data.songKey !== undefined) {
    sets.push("song_key = $songKey");
    params["$songKey"] = data.songKey || null;
  }
  if (data.tempo !== undefined) {
    sets.push("tempo = $tempo");
    params["$tempo"] = data.tempo || null;
  }
  if (data.chordproContent !== undefined) {
    sets.push("chordpro_content = $chordproContent");
    params["$chordproContent"] = data.chordproContent;
  }
  if (data.tags !== undefined) {
    sets.push("tags = $tags");
    params["$tags"] = data.tags || null;
  }

  if (sets.length === 1) return;

  db.prepare(`
    UPDATE songs
    SET ${sets.join(", ")}
    WHERE id = $id
  `).run(params);
}

export function deleteSong(id: number): void {
  db.prepare("DELETE FROM songs WHERE id = ?").run(id);
}

export function searchSongs(query: string): Song[] {
  const q = `%${query}%`;
  return db.query(`
    SELECT * FROM songs
    WHERE title LIKE $q OR artist LIKE $q OR tags LIKE $q
    ORDER BY title ASC
  `).all({ $q: q }) as Song[];
}
