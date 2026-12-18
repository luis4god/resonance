import { upgradeWebSocket } from "hono/bun";
import db from "../db/connection.ts";
import { getServiceWithDetailsById } from "../models/service.ts";
import { getVoiceLeaderOfBand } from "../models/band.ts";
import { getSetlistItems, getSetlistByServiceId } from "../models/setlist.ts";
import { getTransposeOffset, getNoteIndex, getTransposedNote } from "./chordpro.ts";

interface ClientConnection {
  ws: any; // Hono WSContext
  userId: number;
  userName: string;
  role: "musician" | "projection" | "leader";
}

interface RoomState {
  serviceId: number;
  bandId: number | null;
  voiceLeaderId: number | null;
  clients: Set<ClientConnection>;
  currentItemId: number | null;
  currentSectionIndex: number | null;
}

// In-memory active rooms map
const rooms = new Map<number, RoomState>();

// Helper to broadcast JSON to a room
function broadcast(room: RoomState, message: any) {
  const payload = JSON.stringify(message);
  for (const client of room.clients) {
    try {
      client.ws.send(payload);
    } catch (e) {
      console.error("Error sending message to client:", e);
    }
  }
}

// Helper to get active users list in a room (deduplicated by userId + role)
function getConnectedUsersList(room: RoomState) {
  const seen = new Set<string>();
  const users: { id: number; name: string; role: string }[] = [];
  for (const c of room.clients) {
    const key = `${c.userId}:${c.role}`;
    if (seen.has(key)) continue;
    seen.add(key);
    users.push({ id: c.userId, name: c.userName, role: c.role });
  }
  return users;
}

// Persist live session state in the database
function saveSessionState(serviceId: number, currentItemId: number | null) {
  db.run(`
    INSERT INTO live_sessions (service_id, current_setlist_item_id, is_active)
    VALUES ($serviceId, $currentItemId, 1)
    ON CONFLICT(service_id) DO UPDATE SET
      current_setlist_item_id = $currentItemId,
      is_active = 1,
      ended_at = NULL
  `, {
    $serviceId: serviceId,
    $currentItemId: currentItemId
  });
}

export const liveWebSocketHandler = upgradeWebSocket((c) => {
  let currentRoom: RoomState | null = null;
  let connectionInfo: ClientConnection | null = null;

  return {
    onOpen() {
      console.log("WebSocket connection opened.");
    },

    onMessage(event, ws) {
      try {
        const message = JSON.parse(event.data.toString());

        switch (message.type) {
          case "join": {
            const { serviceId, userId, userName, role } = message;
            if (!serviceId || !userId) {
              ws.send(JSON.stringify({ type: "error", message: "Datos de conexión inválidos" }));
              return;
            }

            // Fetch service to authenticate and align with band
            const service = getServiceWithDetailsById(serviceId);
            if (!service) {
              ws.send(JSON.stringify({ type: "error", message: "Servicio no encontrado" }));
              return;
            }

            // Determine if this user is the Voice Leader or an Admin (never overwrite projection role)
            const userRow = db.query("SELECT system_role FROM users WHERE id = ?").get(userId) as { system_role: string } | null;
            let actualRole: "musician" | "projection" | "leader" = role === "projection" ? "projection" : "musician";
            let voiceLeaderId: number | null = null;

            if (service.band_id) {
              const vl = getVoiceLeaderOfBand(service.band_id);
              if (vl) {
                voiceLeaderId = vl.id;
              }
            }

            if (actualRole !== "projection") {
              if (userRow?.system_role === "admin" || (voiceLeaderId !== null && voiceLeaderId === Number(userId))) {
                actualRole = "leader";
              }
            }

            // Get or create room
            if (!rooms.has(serviceId)) {
              // Load active session state if database has it
              const session = db.query("SELECT * FROM live_sessions WHERE service_id = ? AND is_active = 1").get(serviceId) as { current_setlist_item_id: number | null } | null;
              
              rooms.set(serviceId, {
                serviceId,
                bandId: service.band_id,
                voiceLeaderId,
                clients: new Set(),
                currentItemId: session ? session.current_setlist_item_id : null,
                currentSectionIndex: null
              });
            }

            currentRoom = rooms.get(serviceId)!;

            // Clean up any stale/closed sockets without disconnecting other active tabs/devices
            for (const cl of currentRoom.clients) {
              if (cl.ws === ws || cl.ws.readyState > 1) {
                currentRoom.clients.delete(cl);
              }
            }

            connectionInfo = {
              ws,
              userId: Number(userId),
              userName: userName || "Unknown User",
              role: actualRole
            };

            currentRoom.clients.add(connectionInfo);

            // Notify client about success and initial room state
            ws.send(JSON.stringify({
              type: "joined",
              role: actualRole,
              currentItemId: currentRoom.currentItemId,
              currentSectionIndex: currentRoom.currentSectionIndex
            }));

            // If a song is already active, send it immediately to this client
            if (currentRoom.currentItemId) {
              const item = db.query(`
                SELECT sli.*, s.title, s.chordpro_content, s.song_key, bsk.voice_key as band_voice_key
                FROM setlist_items sli
                JOIN setlists sl ON sli.setlist_id = sl.id
                JOIN services srv ON sl.service_id = srv.id
                JOIN songs s ON sli.song_id = s.id
                LEFT JOIN band_song_keys bsk ON bsk.band_id = srv.band_id AND bsk.song_id = sli.song_id
                WHERE sli.id = ?
              `).get(currentRoom.currentItemId) as { id: number; song_id: number; title: string; chordpro_content: string; position: number; song_key_override: string | null; arrangement_flow: string | null; band_voice_key: string | null; song_key: string | null } | null;

              if (item) {
                const effectiveKey = item.song_key_override || item.band_voice_key || item.song_key;
                const transposeOffset = getTransposeOffset(item.song_key, effectiveKey);
                ws.send(JSON.stringify({
                  type: "song_changed",
                  setlistItemId: item.id,
                  songId: item.song_id,
                  songTitle: item.title,
                  chordpro: item.chordpro_content,
                  position: item.position,
                  key: effectiveKey,
                  originalKey: item.song_key,
                  transpose: transposeOffset,
                  flow: item.arrangement_flow || null,
                  currentSectionIndex: currentRoom.currentSectionIndex
                }));
              }
            }

            // Broadcast updated member list to room
            broadcast(currentRoom, {
              type: "connected_users",
              users: getConnectedUsersList(currentRoom)
            });

            console.log(`User ${userName} joined room ${serviceId} as ${actualRole}`);
            break;
          }

          case "navigate": {
            if (!currentRoom || !connectionInfo) return;

            // Only Voice Leader (leader) or Admin can change songs
            if (connectionInfo.role !== "leader") {
              ws.send(JSON.stringify({ type: "error", message: "Solo el Voz Líder puede cambiar la canción." }));
              return;
            }

            const { setlistItemId } = message;
            currentRoom.currentItemId = setlistItemId;
            currentRoom.currentSectionIndex = null; // reset section index on navigation

            // Persist state in db
            saveSessionState(currentRoom.serviceId, setlistItemId);

            // Fetch song details
            const item = db.query(`
              SELECT sli.*, s.title, s.chordpro_content, s.song_key, bsk.voice_key as band_voice_key
              FROM setlist_items sli
              JOIN setlists sl ON sli.setlist_id = sl.id
              JOIN services srv ON sl.service_id = srv.id
              JOIN songs s ON sli.song_id = s.id
              LEFT JOIN band_song_keys bsk ON bsk.band_id = srv.band_id AND bsk.song_id = sli.song_id
              WHERE sli.id = ?
            `).get(setlistItemId) as { id: number; song_id: number; title: string; chordpro_content: string; position: number; song_key_override: string | null; arrangement_flow: string | null; band_voice_key: string | null; song_key: string | null } | null;

            if (item) {
              const effectiveKey = item.song_key_override || item.band_voice_key || item.song_key;
              const transposeOffset = getTransposeOffset(item.song_key, effectiveKey);
              broadcast(currentRoom, {
                type: "song_changed",
                setlistItemId: item.id,
                songId: item.song_id,
                songTitle: item.title,
                chordpro: item.chordpro_content,
                position: item.position,
                key: effectiveKey,
                originalKey: item.song_key,
                transpose: transposeOffset,
                flow: item.arrangement_flow || null
              });
            }
            break;
          }

          case "transpose": {
            if (!currentRoom || !connectionInfo) return;

            // Restrict to Voice Leader or Admin
            if (connectionInfo.role !== "leader" && connectionInfo.role !== "admin") {
              if (currentRoom.voiceLeaderId && connectionInfo.userId !== currentRoom.voiceLeaderId) {
                ws.send(JSON.stringify({ type: "error", message: "Solo el Voz Líder puede cambiar el tono." }));
                return;
              }
            }

            const { transpose } = message;
            if (currentRoom.currentItemId) {
              const item = db.query(`
                SELECT sli.*, s.song_key, s.title, s.chordpro_content
                FROM setlist_items sli
                JOIN songs s ON sli.song_id = s.id
                WHERE sli.id = ?
              `).get(currentRoom.currentItemId) as { id: number; song_id: number; song_key: string | null; arrangement_flow: string | null; title: string; chordpro_content: string; position: number } | null;

              if (item && item.song_key) {
                // Calculate target key override text
                const isMinor = item.song_key.endsWith('m');
                const root = isMinor ? item.song_key.slice(0, -1) : item.song_key;
                const originalIdx = getNoteIndex(root);
                
                let targetKeyStr: string | null = null;
                if (originalIdx !== -1) {
                  const targetIdx = (originalIdx + transpose + 120) % 12;
                  const useFlats = [1, 3, 5, 6, 8, 10].includes(targetIdx);
                  const noteName = getTransposedNote(originalIdx, transpose, useFlats);
                  targetKeyStr = noteName + (isMinor ? 'm' : '');
                }

                // Update setlist_items table key override
                db.prepare(`
                  UPDATE setlist_items
                  SET song_key_override = ?
                  WHERE id = ?
                `).run(targetKeyStr, currentRoom.currentItemId);

                // Broadcast transpose update to room
                broadcast(currentRoom, {
                  type: "song_changed",
                  setlistItemId: item.id,
                  songId: item.song_id,
                  songTitle: item.title,
                  chordpro: item.chordpro_content,
                  position: item.position,
                  key: targetKeyStr || item.song_key,
                  originalKey: item.song_key,
                  transpose: transpose,
                  flow: item.arrangement_flow || null
                });
              }
            }
            break;
          }

          case "section_focus": {
            if (!currentRoom || !connectionInfo) return;

            // Restrict section focus to Voice Leader or Admin (role === "leader")
            if (connectionInfo.role !== "leader") {
              return;
            }

            const { sectionIndex } = message;
            currentRoom.currentSectionIndex = sectionIndex;

            broadcast(currentRoom, {
              type: "section_focused",
              sectionIndex: sectionIndex
            });
            break;
          }
        }
      } catch (err) {
        console.error("WebSocket message parsing error:", err);
      }
    },

    onClose() {
      if (currentRoom && connectionInfo) {
        currentRoom.clients.delete(connectionInfo);

        // If room is empty, delete the in-memory room after 30 seconds (keep alive briefly for page refreshes)
        if (currentRoom.clients.size === 0) {
          const serviceId = currentRoom.serviceId;
          setTimeout(() => {
            const rm = rooms.get(serviceId);
            if (rm && rm.clients.size === 0) {
              rooms.delete(serviceId);
              console.log(`Room ${serviceId} deleted due to inactivity.`);
            }
          }, 30000);
        } else {
          // Broadcast updated user list
          broadcast(currentRoom, {
            type: "connected_users",
            users: getConnectedUsersList(currentRoom)
          });
        }
        console.log(`User ${connectionInfo.userName} disconnected.`);
      }
    }
  };
});

// Helper to check if a service is currently in an active live session
export function isServiceLive(serviceId: number): boolean {
  return rooms.has(serviceId);
}

// End a live session
export function endLiveSession(serviceId: number): void {
  const room = rooms.get(serviceId);
  if (room) {
    broadcast(room, { type: "session_ended" });
    for (const client of room.clients) {
      try { client.ws.close(); } catch (e) {}
    }
    rooms.delete(serviceId);
  }

  // Update DB state
  db.run(`
    UPDATE live_sessions
    SET is_active = 0, ended_at = datetime('now')
    WHERE service_id = ?
  `, serviceId);
}
