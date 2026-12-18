import db from "../db/connection.ts";

export type InstrumentPartType = "tab" | "voicings" | "arrangement";

export interface SongInstrumentPart {
  id: number;
  song_id: number;
  role_id: number;
  role_name: string;
  part_label: string;
  section_label: string | null;
  part_type: InstrumentPartType;
  content: string;
  reference_key: string | null;
  created_by: number | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export function getSongInstrumentParts(songId: number): SongInstrumentPart[] {
  return db
    .query(`
      SELECT sip.*,
             r.name AS role_name,
             u.display_name AS created_by_name
      FROM song_instrument_parts sip
      JOIN roles r ON r.id = sip.role_id
      LEFT JOIN users u ON u.id = sip.created_by
      WHERE sip.song_id = ?
      ORDER BY r.id ASC, sip.id ASC
    `)
    .all(songId) as SongInstrumentPart[];
}

export function createSongInstrumentPart(data: {
  songId: number;
  roleId: number;
  partLabel: string;
  sectionLabel?: string | null;
  partType: InstrumentPartType;
  content: string;
  referenceKey?: string | null;
  createdBy?: number | null;
}): number {
  const cleanLabel = data.partLabel.trim();
  const cleanContent = data.content.trim();
  if (!cleanLabel) throw new Error("El nombre de la parte es obligatorio.");
  if (!cleanContent) throw new Error("El contenido de la parte es obligatorio.");

  const res = db
    .prepare(`
      INSERT INTO song_instrument_parts (
        song_id, role_id, part_label, section_label, part_type, content, reference_key, created_by
      ) VALUES (
        $songId, $roleId, $partLabel, $sectionLabel, $partType, $content, $referenceKey, $createdBy
      )
    `)
    .run({
      $songId: data.songId,
      $roleId: data.roleId,
      $partLabel: cleanLabel,
      $sectionLabel: data.sectionLabel?.trim() || null,
      $partType: data.partType,
      $content: cleanContent,
      $referenceKey: data.referenceKey?.trim() || null,
      $createdBy: data.createdBy ?? null
    });

  return Number(res.lastInsertRowid);
}

export function deleteSongInstrumentPart(partId: number): void {
  db.prepare("DELETE FROM song_instrument_parts WHERE id = ?").run(partId);
}
