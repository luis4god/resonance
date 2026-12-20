import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getAllServices, getServiceWithDetailsById, overrideBand, overrideSoundTeam, revertBandOverride, revertSoundTeamOverride, updateServiceStatus } from "../models/service.ts";
import { getAllBands, getVoiceLeaderOfBand } from "../models/band.ts";
import { getAllSoundTeams } from "../models/sound-team.ts";
import { getAllSongs } from "../models/song.ts";
import { getOrCreateSetlist, getSetlistItems, addItemToSetlist, removeItemFromSetlist, reorderSetlistItems, finalizeSetlist, addSuggestion, getSuggestions, updateSuggestionStatus, resolveEffectiveKey, updateSetlistItemTone, updateSetlistItemFlow, updateSetlistItemTransition } from "../models/setlist.ts";
import { parseChordPro } from "../services/chordpro.ts";
import { analyzeSetlistTransition } from "../services/harmony-generators.ts";
import { ALL_MUSICAL_KEYS, getBandSongKeysMap } from "../models/band-song-key.ts";
import { scheduleServiceWithRotation, reassignSoundTeamAndRescheduleFollowing } from "../services/rotation.ts";
import {
  getAllRecurringSchedules,
  getRecurringScheduleById,
  createRecurringSchedule,
  updateRecurringSchedule,
  setRecurringScheduleActive,
  deleteRecurringSchedule,
  type RecurrenceFrequency
} from "../models/recurring-schedule.ts";
import {
  DAY_NAMES,
  formatRecurrenceRule,
  generateServicesForSchedule,
  generateServicesForAllActiveSchedules,
  syncUpcomingServicesForSchedule
} from "../services/recurrence.ts";
import {
  getAllBandSchedules,
  createBandSchedule,
  setBandScheduleActive,
  deleteBandSchedule,
  formatBandScheduleTarget,
  type BandScheduleRuleType
} from "../models/band-schedule.ts";
import {
  autoAssignBandsToUnassignedServices,
  reassignBandAndRescheduleFollowing,
  getSameDayConflictsByServiceId,
  getSameDayMusicianConflicts
} from "../services/band-rotation.ts";
import type { User } from "../models/user.ts";
import { translateServiceStatus, translateSuggestionStatus } from "../utils/i18n-es.ts";

const services = new Hono();

services.use("*", requireAuth);

// Helper to render setlist items list
function renderSetlistItemsTable(
  serviceId: number,
  _setlistId: number,
  items: any[],
  isVoiceLeader: boolean,
  isEditable: boolean,
  bandId: number | null
) {
  return (
    <div id="setlist-items-container">
      {items.length === 0 ? (
        <p class="text-secondary text-center py-4">Aún no hay canciones en el repertorio.</p>
      ) : (
        <div class="table-wrapper">
          <table
            class="table"
            style="--label-2: 'Canción'; --label-3: 'Artista'; --label-4: 'Tono'; --label-5: 'Aclaraciones'; --label-6: 'Secuencia'; --label-7: 'Acciones';"
          >
            <thead>
              <tr>
                <th>Pos</th>
                <th>Canción</th>
                <th>Artista</th>
                <th>Tono</th>
                <th>Aclaraciones</th>
                <th>Secuencia</th>
                {isVoiceLeader && isEditable && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const { effectiveKey, source } = resolveEffectiveKey(item);
                const parsedItem = parseChordPro(item.chordpro_content || "");
                const defaultFlowStr = parsedItem.flow.join(", ");
                const availableSections = Array.from(
                  new Set(parsedItem.sections.map((s) => s.label).filter((l): l is string => Boolean(l)))
                );
                const nextItem = index < items.length - 1 ? items[index + 1] : null;
                const transition = nextItem ? analyzeSetlistTransition(item, nextItem) : null;
                const selectedEngine = transition && item.transition_engine && item.transition_engine !== "none"
                  ? transition.engines.find((e) => e.id === item.transition_engine) || null
                  : null;
                const isNoBridge = !selectedEngine;
                const initialSlideIdx = transition && selectedEngine
                  ? transition.engines.findIndex((e) => e.id === selectedEngine.id) + 1
                  : 0;
                const colSpanCount = isVoiceLeader && isEditable ? 7 : 6;
                return (
                <>
                <tr>
                  <th scope="row">{index + 1}</th>
                  <td>
                    <a href={`/songs/${item.song_id}`} class="font-semibold text-primary">
                      {item.title}
                    </a>
                  </td>
                  <td>{item.artist || "Tradicional"}</td>
                  <td>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="badge badge-primary">{effectiveKey}</span>
                      {source === "band" && (
                        <span class="badge badge-info badge-sm">Tono Banda</span>
                      )}
                      {source === "exception" && (
                        <span class="badge badge-warning badge-sm">Excepción 1x</span>
                      )}
                      {item.song_key && effectiveKey !== item.song_key && (
                        <span class="text-xs text-secondary">Orig: {item.song_key}</span>
                      )}
                    </div>
                    {isEditable && isVoiceLeader && (
                      <details class="inline-swap-details">
                        <summary class="inline-swap-trigger">Cambiar tono</summary>
                        <form
                          action={`/services/${serviceId}/setlist/items/${item.id}/tone`}
                          method="post"
                          class="inline-swap-form"
                        >
                          <select name="targetKey" required class="form-control inline-swap-select">
                            {ALL_MUSICAL_KEYS.map((k) => (
                              <option value={k} selected={k === effectiveKey}>{k}</option>
                            ))}
                          </select>
                          <div class="flex flex-wrap gap-1">
                            <button type="submit" name="scope" value="service" class="btn btn-warning btn-sm">
                              Excepción 1x
                            </button>
                            {bandId && (
                              <button type="submit" name="scope" value="band" class="btn btn-primary btn-sm">
                                Guardar en Banda
                              </button>
                            )}
                          </div>
                        </form>
                      </details>
                    )}
                    {isEditable && !isVoiceLeader && (
                      <details class="inline-swap-details">
                        <summary class="inline-swap-trigger">Sugerir tono</summary>
                        <form
                          action={`/services/${serviceId}/setlist/suggest`}
                          method="post"
                          class="inline-swap-form"
                        >
                          <input type="hidden" name="songId" value={item.song_id} />
                          <select name="suggestedKey" required class="form-control inline-swap-select">
                            {ALL_MUSICAL_KEYS.map((k) => (
                              <option value={k} selected={k === effectiveKey}>{k}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            name="note"
                            class="form-control inline-swap-select"
                            placeholder="Motivo (opcional)"
                          />
                          <button type="submit" class="btn btn-primary btn-sm">
                            Sugerir Tono
                          </button>
                        </form>
                      </details>
                    )}
                  </td>
                  <td>
                    {item.notes ? (
                      <span class="text-sm text-secondary">{item.notes}</span>
                    ) : (
                      <span class="text-xs text-muted">—</span>
                    )}
                  </td>
                  <td>
                    <div class="flex flex-column gap-1">
                      {item.arrangement_flow ? (
                        <span class="badge badge-info badge-sm w-fit" title="Secuencia personalizada para este servicio">
                          1x: {item.arrangement_flow}
                        </span>
                      ) : defaultFlowStr ? (
                        <span class="text-xs text-secondary">{defaultFlowStr}</span>
                      ) : (
                        <span class="text-xs text-muted">—</span>
                      )}
                      {isEditable && isVoiceLeader && (
                        <details class="inline-swap-details">
                          <summary class="inline-swap-trigger">Editar secuencia</summary>
                          <form
                            action={`/services/${serviceId}/setlist/items/${item.id}/flow`}
                            method="post"
                            class="inline-swap-form"
                          >
                            {availableSections.length > 0 && (
                              <span class="text-xs text-secondary">
                                Secciones: {availableSections.join(", ")}
                              </span>
                            )}
                            <input
                              type="text"
                              name="flow"
                              value={item.arrangement_flow || defaultFlowStr}
                              class="form-control inline-swap-select"
                              placeholder="ej. Intro, Verso 1, Coro, Puente, Coro"
                            />
                            <div class="flex flex-wrap gap-1">
                              <button type="submit" class="btn btn-primary btn-sm">
                                Guardar Secuencia
                              </button>
                              {item.arrangement_flow && (
                                <button type="submit" name="reset" value="1" class="btn btn-outline btn-sm">
                                  Restablecer
                                </button>
                              )}
                            </div>
                          </form>
                        </details>
                      )}
                    </div>
                  </td>
                  {isVoiceLeader && isEditable && (
                    <td>
                      <div class="btn-group">
                        {index > 0 && (
                          <button
                            class="btn btn-outline btn-sm py-1 px-2"
                            hx-post={`/services/${serviceId}/setlist/reorder`}
                            hx-vals={JSON.stringify({
                              direction: "up",
                              itemId: item.id
                            })}
                            hx-target="#setlist-items-container"
                            hx-swap="outerHTML"
                            aria-label="Subir posición"
                          >
                            ▲
                          </button>
                        )}
                        {index < items.length - 1 && (
                          <button
                            class="btn btn-outline btn-sm py-1 px-2"
                            hx-post={`/services/${serviceId}/setlist/reorder`}
                            hx-vals={JSON.stringify({
                              direction: "down",
                              itemId: item.id
                            })}
                            hx-target="#setlist-items-container"
                            hx-swap="outerHTML"
                            aria-label="Bajar posición"
                          >
                            ▼
                          </button>
                        )}
                        <button
                          class="btn btn-danger btn-sm"
                          hx-delete={`/services/${serviceId}/setlist/items/${item.id}`}
                          hx-target="#setlist-items-container"
                          hx-swap="outerHTML"
                        >
                          Quitar
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
                {transition && (
                  <tr class="harmony-transition-row">
                    <td colSpan={colSpanCount} class="harmony-transition-cell">
                      <details class="harmony-details">
                        <summary class="harmony-summary">
                          <span class={`harmony-compat harmony-compat-${transition.compatibility}`} title={transition.compatibilityDetail}>
                            {transition.compatibility === "smooth" ? "🟢" : transition.compatibility === "step" ? "🟡" : "🔴"}{" "}
                            {transition.compatibilityLabel}
                          </span>
                          <span class="harmony-edge-info">
                            <span class="text-xs text-secondary">Enlace:</span>{" "}
                            <strong>{transition.from.lastChord}</strong>
                            <span class="text-secondary"> → </span>
                            <strong>{transition.to.firstChord}</strong>
                            <span class="text-xs text-secondary">
                              {" "}({transition.from.effectiveKey} → {transition.to.effectiveKey})
                            </span>
                          </span>
                          {selectedEngine ? (
                            <span class="harmony-chosen-pill" title={`Puente guardado para Sala En Vivo (${selectedEngine.name})`}>
                              ✓ {selectedEngine.icon} {selectedEngine.chords.join(" → ")}
                            </span>
                          ) : (
                            <span class="harmony-none-pill" title="Por defecto: corte limpio o pausa hablada antes de la siguiente canción">
                              ⏸ Sin puente
                            </span>
                          )}
                          <span class="harmony-toggle-label">🎹 Puentes ▾</span>
                        </summary>

                        <div class="harmony-drawer">
                          <div class="harmony-drawer-meta">
                            <span>
                              Fin de <strong>{transition.from.title}</strong> ({transition.from.lastChord}) → Inicio de{" "}
                              <strong>{transition.to.title}</strong> ({transition.to.firstChord})
                            </span>
                            {transition.tempoCue && (
                              <span class="harmony-tempo-cue">⏱ {transition.tempoCue}</span>
                            )}
                          </div>

                          <div class="harmony-carousel" data-initial-index={initialSlideIdx}>
                            <div class="harmony-carousel-nav">
                              <button
                                type="button"
                                class="btn btn-outline btn-sm harmony-carousel-prev"
                                aria-label="Generador anterior"
                              >
                                ◀
                              </button>
                              <div class="harmony-carousel-tabs" role="tablist" aria-label="Generadores de armonía">
                                <button
                                  type="button"
                                  role="tab"
                                  class={`harmony-carousel-tab${initialSlideIdx === 0 ? " is-active" : ""}${isNoBridge ? " is-chosen" : ""}`}
                                  data-slide-index={0}
                                  aria-selected={initialSlideIdx === 0 ? "true" : "false"}
                                >
                                  ⏸ Sin puente{isNoBridge ? " ✓" : ""}
                                </button>
                                {transition.engines.map((eng, eIdx) => {
                                  const slideIdx = eIdx + 1;
                                  const isChosen = selectedEngine?.id === eng.id;
                                  const shortName =
                                    eng.id === "tonnetz" ? "Tonnetz"
                                    : eng.id === "circle" ? "5tas"
                                    : eng.id === "gospel" ? "Gospel"
                                    : eng.id === "modal" ? "Modal"
                                    : eng.id === "negative" ? "Negativa"
                                    : "Markov";
                                  return (
                                    <button
                                      type="button"
                                      role="tab"
                                      class={`harmony-carousel-tab${slideIdx === initialSlideIdx ? " is-active" : ""}${isChosen ? " is-chosen" : ""}`}
                                      data-slide-index={slideIdx}
                                      aria-selected={slideIdx === initialSlideIdx ? "true" : "false"}
                                    >
                                      {eng.icon} {shortName}{isChosen ? " ✓" : ""}
                                    </button>
                                  );
                                })}
                              </div>
                              <span class="harmony-carousel-counter">
                                {initialSlideIdx + 1} / {transition.engines.length + 1}
                              </span>
                              <button
                                type="button"
                                class="btn btn-outline btn-sm harmony-carousel-next"
                                aria-label="Siguiente generador"
                              >
                                ▶
                              </button>
                            </div>

                            <div class="harmony-carousel-track">
                            <div class={`harmony-engine-card harmony-engine-none${isNoBridge ? " is-selected" : ""}`}>
                              <div class="harmony-engine-header">
                                <div>
                                  <div class="harmony-engine-title">
                                    <span>⏸</span> Sin puente
                                  </div>
                                  <div class="harmony-engine-tagline">Por defecto · Corte limpio, pausa hablada u oración</div>
                                </div>
                              </div>
                              <p class="harmony-engine-desc">
                                Termina <strong>{transition.from.title}</strong> por completo sin enlazar acordes antes de iniciar{" "}
                                <strong>{transition.to.title}</strong>. Si deseas un enlace musical, desliza o elige uno de los 6 generadores.
                              </p>
                              <div class="harmony-engine-actions">
                                {isNoBridge ? (
                                  <span class="harmony-chosen-badge">✓ Sin puente (Activo por defecto)</span>
                                ) : isVoiceLeader && isEditable ? (
                                  <form
                                    action={`/services/${serviceId}/setlist/items/${item.id}/transition`}
                                    method="post"
                                  >
                                    <input type="hidden" name="clear" value="1" />
                                    <button type="submit" class="btn btn-outline btn-sm">
                                      Elegir Sin puente
                                    </button>
                                  </form>
                                ) : null}
                              </div>
                            </div>

                            {transition.engines.map((eng) => {
                              const isChosen = selectedEngine?.id === eng.id;
                              return (
                              <div class={`harmony-engine-card harmony-engine-${eng.id}${isChosen ? " is-selected" : ""}`}>
                                <div class="harmony-engine-header">
                                  <div>
                                    <div class="harmony-engine-title">
                                      <span>{eng.icon}</span> {eng.name}
                                    </div>
                                    <div class="harmony-engine-tagline">{eng.tagline}</div>
                                  </div>
                                  <button
                                    type="button"
                                    class="btn btn-outline btn-sm harmony-play-btn"
                                    data-play-chords={JSON.stringify(eng.chords)}
                                    title="Escuchar progresión de transición"
                                  >
                                    ▶ Escuchar
                                  </button>
                                </div>

                                <div class="harmony-chord-strip">
                                  {eng.chords.map((ch, cIdx) => {
                                    const isStart = cIdx === 0;
                                    const isEnd = cIdx === eng.chords.length - 1;
                                    const pillClass = isStart
                                      ? "harmony-chord-pill is-start"
                                      : isEnd
                                      ? "harmony-chord-pill is-end"
                                      : "harmony-chord-pill is-bridge";
                                    return (
                                      <>
                                        <span class={pillClass} title={isStart ? "Último acorde canción anterior" : isEnd ? "Primer acorde siguiente canción" : "Acorde puente generado"}>
                                          {ch}
                                        </span>
                                        {cIdx < eng.chords.length - 1 && (
                                          <span class="harmony-arrow">→</span>
                                        )}
                                      </>
                                    );
                                  })}
                                </div>

                                {eng.tonnetzSvg && (
                                  <div
                                    class="harmony-tonnetz-wrap"
                                    dangerouslySetInnerHTML={{ __html: eng.tonnetzSvg }}
                                  />
                                )}

                                <p class="harmony-engine-desc">{eng.explanation}</p>

                                <div class="harmony-engine-actions">
                                  {isChosen ? (
                                    <>
                                      <span class="harmony-chosen-badge">✓ Puente elegido (En Vivo)</span>
                                      {isVoiceLeader && isEditable && (
                                        <form
                                          action={`/services/${serviceId}/setlist/items/${item.id}/transition`}
                                          method="post"
                                        >
                                          <input type="hidden" name="clear" value="1" />
                                          <button type="submit" class="btn btn-outline btn-sm">
                                            Quitar
                                          </button>
                                        </form>
                                      )}
                                    </>
                                  ) : isVoiceLeader && isEditable ? (
                                    <form
                                      action={`/services/${serviceId}/setlist/items/${item.id}/transition`}
                                      method="post"
                                    >
                                      <input type="hidden" name="engine" value={eng.id} />
                                      <input type="hidden" name="chords" value={eng.chords.join(" → ")} />
                                      <button type="submit" class="btn btn-primary btn-sm">
                                        Elegir este Puente
                                      </button>
                                    </form>
                                  ) : null}
                                </div>
                              </div>
                              );
                            })}
                            </div>
                          </div>
                        </div>
                      </details>
                    </td>
                  </tr>
                )}
                </>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// 1. Services List, Recurring Rules & Scheduling Forms
services.get("/", (c) => {
  const user = c.get("user") as User;
  const isAdmin = user.system_role === "admin";
  const allServs = getAllServices();
  const recurringRules = getAllRecurringSchedules();
  const bandRules = getAllBandSchedules();
  const bandsList = getAllBands();
  const soundTeamsList = getAllSoundTeams();
  const conflictsByService = getSameDayConflictsByServiceId();
  const openBandSlotsCount = allServs.filter((s) => s.band_id === null && s.status === "scheduled").length;

  const generatedParam = c.req.query("generated");
  const generatedCount = generatedParam !== undefined ? Number(generatedParam) : null;
  const assignedParam = c.req.query("assigned");
  const assignedCount = assignedParam !== undefined ? Number(assignedParam) : null;
  const rescheduledParam = c.req.query("rescheduled");
  const rescheduledCount = rescheduledParam !== undefined ? Number(rescheduledParam) : null;
  const rescheduledTarget = c.req.query("target") === "sound" ? "Equipo de Sonido" : "Banda";
  const conflictsParam = Number(c.req.query("conflicts") || 0);
  const updatedRule = c.req.query("updated") === "1";
  const syncedParam = c.req.query("synced");
  const syncedCount = syncedParam !== undefined ? Number(syncedParam) : null;

  const todayDate = new Date();
  const defaultStartDate = todayDate.toISOString().split("T")[0];
  const threeMonthsLater = new Date(Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth() + 3, todayDate.getUTCDate()));
  const defaultEndDate = threeMonthsLater.toISOString().split("T")[0];

  return c.html(
    <Layout title="Servicios y Programación" user={user}>
      {updatedRule && (
        <div class="alert alert-info mb-4" role="status">
          Horario recurrente actualizado.{syncedCount !== null && syncedCount > 0 ? ` Se sincronizó título y horario en ${syncedCount} próximo${syncedCount === 1 ? "" : "s"} servicio${syncedCount === 1 ? "" : "s"}.` : ""}
        </div>
      )}

      {generatedCount !== null && !Number.isNaN(generatedCount) && (
        <div class="alert alert-info mb-4" role="status">
          {generatedCount > 0
            ? `Se generaron ${generatedCount} próximo${generatedCount === 1 ? "" : "s"} servicio${generatedCount === 1 ? "" : "s"} recurrente${generatedCount === 1 ? "" : "s"} con rotación automática de Equipo de Sonido.`
            : "Todos los próximos servicios recurrentes para ese período ya estaban programados."}
        </div>
      )}

      {assignedCount !== null && !Number.isNaN(assignedCount) && (
        <div class="alert alert-info mb-4" role="status">
          {assignedCount > 0
            ? `Se asignaron bandas automáticamente a ${assignedCount} espacio${assignedCount === 1 ? "" : "s"} abierto${assignedCount === 1 ? "" : "s"}.${conflictsParam > 0 ? ` (${conflictsParam} con músico compartido el mismo día — revisa las advertencias abajo.)` : ""}`
            : "No había servicios programados sin banda asignada (o no hay bandas activas en rotación)."}
        </div>
      )}

      {rescheduledCount !== null && !Number.isNaN(rescheduledCount) && (
        <div class="alert alert-info mb-4" role="status">
          Se actualizó {rescheduledTarget} y se reprogramó la rotación para {rescheduledCount} servicio{rescheduledCount === 1 ? "" : "s"} siguiente{rescheduledCount === 1 ? "" : "s"}.
          {conflictsParam > 0 ? ` (${conflictsParam} con músico compartido el mismo día.)` : ""}
        </div>
      )}

      <div class="two-col-grid">
        {/* Left Column: Recurring Rules + Band Rules + Service Calendar */}
        <div class="col-span-2 md:col-span-1">
          {/* Recurring Service Rules Card */}
          <div class="card">
            <div class="card-header flex justify-between align-center flex-wrap gap-2">
              <h2>Horarios Recurrentes</h2>
              {isAdmin && recurringRules.some((r) => r.is_active === 1) && (
                <form action="/services/recurring/generate-all" method="post">
                  <button type="submit" class="btn btn-outline-primary btn-sm">
                    Generar Todos los Activos
                  </button>
                </form>
              )}
            </div>
            <div class="card-body">
              {recurringRules.length === 0 ? (
                <p class="text-secondary text-sm text-center py-4">
                  Aún no hay horarios recurrentes. {isAdmin ? "Crea uno para programar servicios semanales o mensuales automáticamente." : ""}
                </p>
              ) : (
                <div class="table-wrapper">
                  <table
                    class="table"
                    style="--label-2: 'Frecuencia'; --label-3: 'Estado'; --label-4: 'Acciones';"
                  >
                    <thead>
                      <tr>
                        <th>Regla de Servicio</th>
                        <th>Horario</th>
                        <th>Estado</th>
                        {isAdmin && <th>Acciones</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {recurringRules.map((rule) => (
                        <tr>
                          <th scope="row">
                            <div class="flex flex-column">
                              <span class="font-semibold text-primary">{rule.title}</span>
                              {rule.notes && <span class="text-secondary text-xs">{rule.notes}</span>}
                            </div>
                          </th>
                          <td>
                            <div class="flex flex-column">
                              <span class="text-sm">{formatRecurrenceRule(rule)}</span>
                              {(rule.start_date || rule.end_date) && (
                                <span class="text-secondary text-xs">
                                  {rule.start_date || "..."} → {rule.end_date || "..."}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span class={`badge ${rule.is_active === 1 ? "badge-success" : "badge-secondary"}`}>
                              {rule.is_active === 1 ? "ACTIVO" : "PAUSADO"}
                            </span>
                          </td>
                          {isAdmin && (
                            <td>
                              <div class="btn-group">
                                <a href={`/services/recurring/${rule.id}/edit`} class="btn btn-outline btn-sm">
                                  Editar
                                </a>
                                {rule.is_active === 1 && (
                                  <form action={`/services/recurring/${rule.id}/generate`} method="post">
                                    <button type="submit" class="btn btn-outline-primary btn-sm">
                                      Generar
                                    </button>
                                  </form>
                                )}
                                <form action={`/services/recurring/${rule.id}/toggle`} method="post">
                                  <input type="hidden" name="isActive" value={rule.is_active === 1 ? "0" : "1"} />
                                  <button type="submit" class="btn btn-outline btn-sm">
                                    {rule.is_active === 1 ? "Pausar" : "Reanudar"}
                                  </button>
                                </form>
                                <form action={`/services/recurring/${rule.id}/delete`} method="post">
                                  <button type="submit" class="btn btn-danger btn-sm">
                                    Eliminar
                                  </button>
                                </form>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Band Schedule Rules & Auto-Rotation Card */}
          <div class="card">
            <div class="card-header flex justify-between align-center flex-wrap gap-2">
              <h2>Reglas de Horario y Rotación de Bandas</h2>
              {isAdmin && openBandSlotsCount > 0 && (
                <form action="/services/bands/auto-assign" method="post">
                  <button type="submit" class="btn btn-primary btn-sm">
                    Auto-Asignar Bandas ({openBandSlotsCount} libres)
                  </button>
                </form>
              )}
            </div>
            <div class="card-body">
              {bandRules.length === 0 ? (
                <p class="text-secondary text-sm text-center py-4">
                  Sin reglas personalizadas aún. Auto-Asignar rotará equitativamente entre todas las bandas activas en rotación.
                </p>
              ) : (
                <div class="table-wrapper">
                  <table
                    class="table"
                    style="--label-2: 'Modo'; --label-3: 'Espacio Objetivo'; --label-4: 'Estado'; --label-5: 'Acciones';"
                  >
                    <thead>
                      <tr>
                        <th>Banda</th>
                        <th>Modo</th>
                        <th>Espacio Objetivo</th>
                        <th>Estado</th>
                        {isAdmin && <th>Acciones</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {bandRules.map((rule) => (
                        <tr>
                          <th scope="row">
                            <span class="font-semibold text-primary">{rule.band_name}</span>
                          </th>
                          <td>
                            <span class={`badge ${rule.rule_type === "pinned" ? "badge-primary" : "badge-info"}`}>
                              {rule.rule_type === "pinned" ? "Espacio Fijo" : "Grupo de Rotación"}
                            </span>
                          </td>
                          <td>
                            <span class="text-sm">{formatBandScheduleTarget(rule)}</span>
                          </td>
                          <td>
                            <span class={`badge ${rule.is_active === 1 ? "badge-success" : "badge-secondary"}`}>
                              {rule.is_active === 1 ? "ACTIVA" : "PAUSADA"}
                            </span>
                          </td>
                          {isAdmin && (
                            <td>
                              <div class="btn-group">
                                <form action={`/services/band-schedules/${rule.id}/toggle`} method="post">
                                  <input type="hidden" name="isActive" value={rule.is_active === 1 ? "0" : "1"} />
                                  <button type="submit" class="btn btn-outline btn-sm">
                                    {rule.is_active === 1 ? "Pausar" : "Reanudar"}
                                  </button>
                                </form>
                                <form action={`/services/band-schedules/${rule.id}/delete`} method="post">
                                  <button type="submit" class="btn btn-danger btn-sm">
                                    Eliminar
                                  </button>
                                </form>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Service Schedule Card */}
          <div class="card">
            <div class="card-header flex justify-between align-center flex-wrap gap-2">
              <h2>Calendario de Servicios</h2>
              {isAdmin && openBandSlotsCount > 0 && (
                <form action="/services/bands/auto-assign" method="post">
                  <button type="submit" class="btn btn-outline-primary btn-sm">
                    Auto-Asignar Bandas ({openBandSlotsCount})
                  </button>
                </form>
              )}
            </div>
            <div class="card-body">
              <div class="table-wrapper">
                <table
                  class="table"
                  style="--label-2: 'Banda'; --label-3: 'Equipo de Sonido'; --label-4: 'Estado';"
                >
                  <thead>
                    <tr>
                      <th>Servicio</th>
                      <th>Banda</th>
                      <th>Equipo de Sonido</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allServs.map((s) => {
                      const conflicts = conflictsByService.get(s.id) || [];
                      return (
                        <tr>
                          <th scope="row">
                            <div class="flex flex-column">
                              <div class="flex items-center flex-wrap gap-1">
                                <a href={`/services/${s.id}`} class="font-semibold text-primary">
                                  {s.title}
                                </a>
                                {s.recurring_schedule_id && (
                                  <span class="badge badge-outline badge-sm">Recurrente</span>
                                )}
                              </div>
                              <span class="text-secondary text-sm">
                                {s.service_date} @ {s.service_time}
                              </span>
                            </div>
                          </th>
                          <td>
                            <div class="flex flex-column gap-1">
                              <span>{s.band_name || <span class="text-secondary">Espacio libre</span>}</span>
                              {s.band_override === 1 && (
                                <span class="badge badge-warning badge-sm w-fit">Excepción 1x</span>
                              )}
                              {conflicts.length > 0 && (
                                <span class="badge badge-danger badge-sm w-fit" title={`Músico(s) compartido(s) el ${s.service_date}: ${conflicts.join(", ")}`}>
                                  ⚠️ Compartido: {conflicts.join(", ")}
                                </span>
                              )}
                              {isAdmin && (
                                <details class="inline-swap-details">
                                  <summary class="inline-swap-trigger">Cambiar banda</summary>
                                  <form action={`/services/${s.id}/override-band`} method="post" class="inline-swap-form">
                                    <input type="hidden" name="redirectTo" value="/services" />
                                    <select name="bandId" required class="form-control inline-swap-select" aria-label={`Seleccionar banda para ${s.title}`}>
                                      <option value="">-- Elegir Banda --</option>
                                      {bandsList.map((b) => (
                                        <option value={b.id} selected={b.id === s.band_id}>{b.name}</option>
                                      ))}
                                    </select>
                                    <div class="flex flex-wrap gap-1">
                                      <button type="submit" name="mode" value="exception" class="btn btn-warning btn-sm">
                                        Excepción 1x
                                      </button>
                                      <button type="submit" name="mode" value="reschedule_following" class="btn btn-primary btn-sm">
                                        Reprogramar Futuros
                                      </button>
                                      {s.band_override === 1 && (
                                        <a href={`/services/${s.id}/revert-band?redirectTo=/services`} class="btn btn-outline btn-sm">
                                          Revertir
                                        </a>
                                      )}
                                    </div>
                                  </form>
                                </details>
                              )}
                            </div>
                          </td>
                          <td>
                            <div class="flex flex-column gap-1">
                              <span>{s.sound_team_name || <span class="text-secondary">Ninguno</span>}</span>
                              {s.sound_team_override === 1 && (
                                <span class="badge badge-warning badge-sm w-fit">Excepción 1x</span>
                              )}
                              {isAdmin && (
                                <details class="inline-swap-details">
                                  <summary class="inline-swap-trigger">Cambiar sonido</summary>
                                  <form action={`/services/${s.id}/override-sound`} method="post" class="inline-swap-form">
                                    <input type="hidden" name="redirectTo" value="/services" />
                                    <select name="soundTeamId" required class="form-control inline-swap-select" aria-label={`Seleccionar equipo de sonido para ${s.title}`}>
                                      <option value="">-- Elegir Equipo de Sonido --</option>
                                      {soundTeamsList.map((st) => (
                                        <option value={st.id} selected={st.id === s.sound_team_id}>{st.name}</option>
                                      ))}
                                    </select>
                                    <div class="flex flex-wrap gap-1">
                                      <button type="submit" name="mode" value="exception" class="btn btn-warning btn-sm">
                                        Excepción 1x
                                      </button>
                                      <button type="submit" name="mode" value="reschedule_following" class="btn btn-primary btn-sm">
                                        Reprogramar Futuros
                                      </button>
                                      {s.sound_team_override === 1 && (
                                        <a href={`/services/${s.id}/revert-sound?redirectTo=/services`} class="btn btn-outline btn-sm">
                                          Revertir
                                        </a>
                                      )}
                                    </div>
                                  </form>
                                </details>
                              )}
                            </div>
                          </td>
                          <td>
                            <div class="flex flex-column gap-1">
                              <span class={`badge badge-${s.status === 'live' ? 'success' : s.status === 'completed' ? 'secondary' : 'info'} w-fit`}>
                                {translateServiceStatus(s.status)}
                              </span>
                              {s.status === "scheduled" && (
                                <a href={`/services/${s.id}/live`} class="btn btn-outline btn-sm w-fit">
                                  🎸 Ensayar
                                </a>
                              )}
                              {s.status === "live" && (
                                <a href={`/services/${s.id}/live`} class="btn btn-success btn-sm w-fit">
                                  Unirse en Vivo
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {allServs.length === 0 && (
                      <tr>
                        <td colspan="4" class="text-center text-secondary py-4">No hay servicios programados.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Scheduling Forms (Admin only) */}
        {isAdmin ? (
          <div class="grid gap-4 h-fit">
            {/* Recurring Schedule Form */}
            <div class="card h-fit mb-0">
              <div class="card-header">
                <h2>Agregar Servicio Recurrente</h2>
              </div>
              <div class="card-body">
                <form action="/services/recurring" method="post" class="form recurring-form">
                  <div class="form-group">
                    <label for="recTitle">Título del Servicio</label>
                    <input
                      type="text"
                      id="recTitle"
                      name="title"
                      required
                      class="form-control"
                      placeholder="ej. Reunión General"
                    />
                  </div>
                  <div class="form-group">
                    <label for="recFrequency">Patrón de Recurrencia</label>
                    <select id="recFrequency" name="frequency" required class="form-control">
                      <option value="weekly">Todas las semanas</option>
                      <option value="monthly_nth_weekday">Semana específica del mes (ej. 1er Domingo)</option>
                    </select>
                  </div>
                  <div class="form-group recurring-week-field">
                    <label for="recWeekOfMonth">Semana del Mes</label>
                    <select id="recWeekOfMonth" name="weekOfMonth" class="form-control">
                      <option value="1">1ra semana</option>
                      <option value="2">2da semana</option>
                      <option value="3">3ra semana</option>
                      <option value="4">4ta semana</option>
                      <option value="-1">Última semana</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="recDayOfWeek">Día de la Semana</label>
                    <select id="recDayOfWeek" name="dayOfWeek" required class="form-control">
                      {DAY_NAMES.map((day, idx) => (
                        <option value={idx}>{day}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="recTime">Hora de Inicio</label>
                    <input type="time" id="recTime" name="serviceTime" value="18:00" required class="form-control" />
                  </div>
                  <div class="grid grid-cols-2 gap-4">
                    <div class="form-group">
                      <label for="recStartDate">Fecha de Inicio</label>
                      <input type="date" id="recStartDate" name="startDate" value={defaultStartDate} required class="form-control" />
                    </div>
                    <div class="form-group">
                      <label for="recEndDate">Fecha de Fin</label>
                      <input type="date" id="recEndDate" name="endDate" value={defaultEndDate} required class="form-control" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="checkbox-label flex items-center gap-2 text-sm">
                      <input type="checkbox" name="generateNow" value="1" checked />
                      Generar servicios en este rango ahora
                    </label>
                  </div>
                  <div class="form-group">
                    <label for="recNotes">Notas / Tema</label>
                    <input type="text" id="recNotes" name="notes" class="form-control" placeholder="ej. Cena del Señor" />
                  </div>
                  <button type="submit" class="btn btn-primary btn-block">Crear Horario Recurrente</button>
                </form>
              </div>
            </div>

            {/* Band Schedule Rule Form */}
            <div class="card h-fit mb-0">
              <div class="card-header">
                <h2>Agregar Regla de Banda</h2>
              </div>
              <div class="card-body">
                <form action="/services/band-schedules" method="post" class="form band-rule-form">
                  <div class="form-group">
                    <label for="bsBandId">Banda</label>
                    <select id="bsBandId" name="bandId" required class="form-control">
                      <option value="">-- Seleccionar Banda --</option>
                      {bandsList.map((b) => (
                        <option value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="bsRuleType">Modo de Asignación</label>
                    <select id="bsRuleType" name="ruleType" required class="form-control">
                      <option value="pinned">Fijar a espacio (Prioridad)</option>
                      <option value="rotation_pool">Rotar dentro de este grupo</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="bsTargetKind">Coincidir Espacio Por</label>
                    <select id="bsTargetKind" name="targetKind" required class="form-control">
                      <option value="day_pattern">Día de la Semana / Semana del Mes</option>
                      <option value="recurring_service">Servicio Recurrente Específico</option>
                    </select>
                  </div>
                  <div class="band-rule-day-fields">
                    <div class="form-group">
                      <label for="bsDayOfWeek">Día de la Semana</label>
                      <select id="bsDayOfWeek" name="dayOfWeek" class="form-control">
                        {DAY_NAMES.map((day, idx) => (
                          <option value={idx}>{day}</option>
                        ))}
                      </select>
                    </div>
                    <div class="form-group">
                      <label for="bsWeekOfMonth">Semana del Mes</label>
                      <select id="bsWeekOfMonth" name="weekOfMonth" class="form-control">
                        <option value="">Todas las semanas</option>
                        <option value="1">1ra semana</option>
                        <option value="2">2da semana</option>
                        <option value="3">3ra semana</option>
                        <option value="4">4ta semana</option>
                        <option value="-1">Última semana</option>
                      </select>
                    </div>
                  </div>
                  <div class="form-group band-rule-recurring-field">
                    <label for="bsRecurringId">Servicio Recurrente</label>
                    <select id="bsRecurringId" name="recurringScheduleId" class="form-control">
                      <option value="">-- Elegir Servicio Recurrente --</option>
                      {recurringRules.map((r) => (
                        <option value={r.id}>
                          {r.title} ({formatRecurrenceRule(r)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button type="submit" class="btn btn-outline-primary btn-block">Guardar Regla de Banda</button>
                </form>
              </div>
            </div>

            {/* One-off Scheduling Form */}
            <div class="card h-fit mb-0">
              <div class="card-header">
                <h2>Programar Servicio Único</h2>
              </div>
              <div class="card-body">
                <form action="/services" method="post" class="form">
                  <div class="form-group">
                    <label for="title">Título del Servicio</label>
                    <input type="text" id="title" name="title" value="Servicio Dominical" required class="form-control" />
                  </div>
                  <div class="grid grid-cols-2 gap-4">
                    <div class="form-group">
                      <label for="serviceDate">Fecha</label>
                      <input type="date" id="serviceDate" name="serviceDate" required class="form-control" />
                    </div>
                    <div class="form-group">
                      <label for="serviceTime">Hora de Inicio</label>
                      <input type="time" id="serviceTime" name="serviceTime" value="09:00" required class="form-control" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label for="bandId">Asignar Banda (opcional)</label>
                    <select id="bandId" name="bandId" class="form-control">
                      <option value="">-- Dejar libre para Auto-Asignar --</option>
                      {bandsList.map((b) => (
                        <option value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="notes">Notas / Tema</label>
                    <textarea id="notes" name="notes" rows={3} class="form-control" placeholder="ej. Noche Especial de Alabanza"></textarea>
                  </div>
                  <button type="submit" class="btn btn-outline-primary btn-block">Programar con Rotación Automática</button>
                </form>
              </div>
            </div>
          </div>
        ) : (
          <div class="card bg-muted text-secondary p-4 h-fit">
            <p class="text-sm">Solo los administradores pueden programar servicios, configurar reglas recurrentes y ejecutar el asignador de rotación.</p>
          </div>
        )}
      </div>
    </Layout>
  );
});

// Recurring schedule routes (Admin only)
services.post("/recurring", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const title = (body.title as string || "").trim();
  const frequency = body.frequency as RecurrenceFrequency;
  const dayOfWeek = Number(body.dayOfWeek);
  const weekOfMonth = frequency === "monthly_nth_weekday" ? Number(body.weekOfMonth || 1) : null;
  const serviceTime = (body.serviceTime as string) || "18:00";
  const startDate = ((body.startDate as string) || "").trim();
  const endDate = ((body.endDate as string) || "").trim();
  const notes = (body.notes as string) || undefined;
  const generateNow = body.generateNow === "1";

  if (!startDate || !endDate) {
    return c.text("La Fecha de Inicio y la Fecha de Fin son obligatorias.", 400);
  }
  if (endDate < startDate) {
    return c.text("La Fecha de Fin debe ser igual o posterior a la Fecha de Inicio.", 400);
  }

  try {
    const scheduleId = createRecurringSchedule({
      title,
      frequency,
      dayOfWeek,
      weekOfMonth,
      serviceTime,
      startDate,
      endDate,
      notes
    });

    let createdCount = 0;
    if (generateNow) {
      const createdIds = generateServicesForSchedule(scheduleId);
      createdCount = createdIds.length;
    }

    return c.redirect(`/services?generated=${createdCount}`);
  } catch (error: any) {
    return c.text(`Error al crear horario recurrente: ${error.message}`, 400);
  }
});

services.post("/recurring/generate-all", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  try {
    const createdCount = generateServicesForAllActiveSchedules();
    return c.redirect(`/services?generated=${createdCount}`);
  } catch (error: any) {
    return c.text(`Error al generar servicios: ${error.message}`, 400);
  }
});

services.post("/recurring/:ruleId/generate", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));

  try {
    const createdIds = generateServicesForSchedule(ruleId);
    return c.redirect(`/services?generated=${createdIds.length}`);
  } catch (error: any) {
    return c.text(`Error al generar servicios: ${error.message}`, 400);
  }
});

services.get("/recurring/:ruleId/edit", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.redirect("/services");

  const ruleId = Number(c.req.param("ruleId"));
  const rule = getRecurringScheduleById(ruleId);
  if (!rule) return c.redirect("/services");

  return c.html(
    <Layout title={`Editar Recurrente: ${rule.title}`} user={user}>
      <div class="mb-4">
        <a href="/services" class="btn btn-outline btn-sm">← Volver a Servicios</a>
      </div>

      <div class="max-w-3xl mx-auto">
        <div class="card">
          <div class="card-header">
            <h2>Editar Horario Recurrente</h2>
          </div>
          <div class="card-body">
            <form action={`/services/recurring/${rule.id}/edit`} method="post" class="form recurring-form">
              <div class="form-group">
                <label for="editRecTitle">Título del Servicio</label>
                <input
                  type="text"
                  id="editRecTitle"
                  name="title"
                  value={rule.title}
                  required
                  class="form-control"
                />
              </div>
              <div class="form-group">
                <label for="editRecFrequency">Patrón de Recurrencia</label>
                <select id="editRecFrequency" name="frequency" required class="form-control">
                  <option value="weekly" selected={rule.frequency === "weekly"}>Todas las semanas</option>
                  <option value="monthly_nth_weekday" selected={rule.frequency === "monthly_nth_weekday"}>
                    Semana específica del mes (ej. 1er Domingo)
                  </option>
                </select>
              </div>
              <div class="form-group recurring-week-field">
                <label for="editRecWeekOfMonth">Semana del Mes</label>
                <select id="editRecWeekOfMonth" name="weekOfMonth" class="form-control">
                  <option value="1" selected={rule.week_of_month === 1}>1ra semana</option>
                  <option value="2" selected={rule.week_of_month === 2}>2da semana</option>
                  <option value="3" selected={rule.week_of_month === 3}>3ra semana</option>
                  <option value="4" selected={rule.week_of_month === 4}>4ta semana</option>
                  <option value="-1" selected={rule.week_of_month === -1}>Última semana</option>
                </select>
              </div>
              <div class="form-group">
                <label for="editRecDayOfWeek">Día de la Semana</label>
                <select id="editRecDayOfWeek" name="dayOfWeek" required class="form-control">
                  {DAY_NAMES.map((day, idx) => (
                    <option value={idx} selected={rule.day_of_week === idx}>{day}</option>
                  ))}
                </select>
              </div>
              <div class="form-group">
                <label for="editRecTime">Hora de Inicio</label>
                <input
                  type="time"
                  id="editRecTime"
                  name="serviceTime"
                  value={rule.service_time}
                  required
                  class="form-control"
                />
              </div>
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="editRecStartDate">Fecha de Inicio</label>
                  <input
                    type="date"
                    id="editRecStartDate"
                    name="startDate"
                    value={rule.start_date || ""}
                    required
                    class="form-control"
                  />
                </div>
                <div class="form-group">
                  <label for="editRecEndDate">Fecha de Fin</label>
                  <input
                    type="date"
                    id="editRecEndDate"
                    name="endDate"
                    value={rule.end_date || ""}
                    required
                    class="form-control"
                  />
                </div>
              </div>
              <div class="form-group">
                <label for="editRecNotes">Notas / Tema</label>
                <input
                  type="text"
                  id="editRecNotes"
                  name="notes"
                  value={rule.notes || ""}
                  class="form-control"
                  placeholder="ej. Cena del Señor"
                />
              </div>
              <div class="form-group">
                <label class="checkbox-label flex items-center gap-2 text-sm">
                  <input type="checkbox" name="syncUpcoming" value="1" checked />
                  Aplicar el título, hora de inicio y notas actualizados a los próximos servicios programados de esta regla
                </label>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="submit" class="btn btn-primary">Guardar Cambios</button>
                <a href="/services" class="btn btn-outline">Cancelar</a>
              </div>
            </form>
          </div>
        </div>
      </div>
    </Layout>
  );
});

services.post("/recurring/:ruleId/edit", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));
  const body = await c.req.parseBody();
  const title = ((body.title as string) || "").trim();
  const frequency = body.frequency as RecurrenceFrequency;
  const dayOfWeek = Number(body.dayOfWeek);
  const weekOfMonth = frequency === "monthly_nth_weekday" ? Number(body.weekOfMonth || 1) : null;
  const serviceTime = (body.serviceTime as string) || "18:00";
  const startDate = ((body.startDate as string) || "").trim();
  const endDate = ((body.endDate as string) || "").trim();
  const notes = (body.notes as string) || undefined;
  const syncUpcoming = body.syncUpcoming === "1";

  if (!startDate || !endDate) {
    return c.text("La Fecha de Inicio y la Fecha de Fin son obligatorias.", 400);
  }
  if (endDate < startDate) {
    return c.text("La Fecha de Fin debe ser igual o posterior a la Fecha de Inicio.", 400);
  }

  try {
    updateRecurringSchedule(ruleId, {
      title,
      frequency,
      dayOfWeek,
      weekOfMonth,
      serviceTime,
      startDate,
      endDate,
      notes
    });

    let syncedCount = 0;
    if (syncUpcoming) {
      syncedCount = syncUpcomingServicesForSchedule(ruleId);
    }

    return c.redirect(`/services?updated=1&synced=${syncedCount}`);
  } catch (error: any) {
    return c.text(`Error al actualizar: ${error.message}`, 400);
  }
});

services.post("/recurring/:ruleId/toggle", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));
  const body = await c.req.parseBody();
  const isActive = Number(body.isActive) === 1;

  setRecurringScheduleActive(ruleId, isActive);
  return c.redirect("/services");
});

services.post("/recurring/:ruleId/delete", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));
  deleteRecurringSchedule(ruleId);
  return c.redirect("/services");
});

// Band Schedule Rules & Auto-Assign routes (Admin only)
services.post("/bands/auto-assign", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  try {
    const { assignedCount, conflictCount } = autoAssignBandsToUnassignedServices();
    return c.redirect(`/services?assigned=${assignedCount}&conflicts=${conflictCount}`);
  } catch (error: any) {
    return c.text(`Error en asignación automática de bandas: ${error.message}`, 400);
  }
});

services.post("/band-schedules", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const bandId = Number(body.bandId);
  const ruleType = body.ruleType as BandScheduleRuleType;
  const targetKind = body.targetKind as string;

  try {
    if (targetKind === "recurring_service") {
      const recurringScheduleId = Number(body.recurringScheduleId);
      if (!recurringScheduleId) {
        return c.text("Por favor elige un servicio recurrente.", 400);
      }
      createBandSchedule({
        bandId,
        ruleType,
        recurringScheduleId
      });
    } else {
      const dayOfWeek = Number(body.dayOfWeek);
      const weekOfMonthRaw = body.weekOfMonth as string;
      const weekOfMonth = weekOfMonthRaw ? Number(weekOfMonthRaw) : null;
      createBandSchedule({
        bandId,
        ruleType,
        dayOfWeek,
        weekOfMonth
      });
    }
    return c.redirect("/services");
  } catch (error: any) {
    return c.text(`Error al crear regla de banda: ${error.message}`, 400);
  }
});

services.post("/band-schedules/:ruleId/toggle", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));
  const body = await c.req.parseBody();
  const isActive = Number(body.isActive) === 1;

  setBandScheduleActive(ruleId, isActive);
  return c.redirect("/services");
});

services.post("/band-schedules/:ruleId/delete", (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const ruleId = Number(c.req.param("ruleId"));
  deleteBandSchedule(ruleId);
  return c.redirect("/services");
});

services.post("/", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const title = body.title as string;
  const serviceDate = body.serviceDate as string;
  const serviceTime = body.serviceTime as string;
  const bandId = body.bandId ? Number(body.bandId) : undefined;
  const notes = body.notes as string;

  try {
    scheduleServiceWithRotation({
      title,
      serviceDate,
      serviceTime,
      bandId,
      notes
    });
    return c.redirect("/services");
  } catch (error: any) {
    return c.text(`Error al programar servicio: ${error.message}`, 400);
  }
});

// 2. Service Detail with Swapping Override Panel
services.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const service = getServiceWithDetailsById(id);
  if (!service) return c.redirect("/services");

  const user = c.get("user") as User;
  const isAdmin = user.system_role === "admin";
  const bandsList = getAllBands();
  const soundTeamsList = getAllSoundTeams();
  const sameDayConflicts = getSameDayMusicianConflicts(id);
  const rescheduledParam = c.req.query("rescheduled");
  const rescheduledCount = rescheduledParam !== undefined ? Number(rescheduledParam) : null;
  const rescheduledTarget = c.req.query("target") === "sound" ? "Equipo de Sonido" : "Banda";
  const conflictsParam = Number(c.req.query("conflicts") || 0);

  return c.html(
    <Layout title={service.title} user={user}>
      <div class="mb-4">
        <a href="/services" class="btn btn-outline btn-sm">← Volver a Servicios</a>
      </div>

      {rescheduledCount !== null && !Number.isNaN(rescheduledCount) && (
        <div class="alert alert-info mb-4" role="status">
          Se actualizó {rescheduledTarget} de este servicio y se reprogramaron {rescheduledCount} servicio{rescheduledCount === 1 ? "" : "s"} siguiente{rescheduledCount === 1 ? "" : "s"}.
          {conflictsParam > 0 ? ` (${conflictsParam} con músico compartido el mismo día.)` : ""}
        </div>
      )}

      <div class="two-col-grid">
        {/* Details Card */}
        <div class="card col-span-2 md:col-span-1">
          <div class="card-header">
            <h2>Detalles de Asignación</h2>
          </div>
          <div class="card-body">
            <dl class="description-list">
              <dt>Fecha / Hora de Inicio</dt>
              <dd>{service.service_date} @ {service.service_time}</dd>

              <dt>Banda de Alabanza Asignada</dt>
              <dd>
                <div class="flex items-center flex-wrap gap-2">
                  <span>{service.band_name || "Sin asignar"}</span>
                  {service.band_override === 1 && (
                    <span class="badge badge-warning text-xs">Excepción 1x (antes: {service.original_band_name})</span>
                  )}
                  {sameDayConflicts.length > 0 && (
                    <span class="badge badge-danger text-xs">
                      ⚠️ Músico compartido en la misma fecha: {sameDayConflicts.join(", ")}
                    </span>
                  )}
                </div>
              </dd>

              <dt>Equipo de Sonido Asignado</dt>
              <dd>
                <div class="flex items-center flex-wrap gap-2">
                  <span>{service.sound_team_name || "Sin asignar"}</span>
                  {service.sound_team_override === 1 && (
                    <span class="badge badge-warning text-xs">Excepción 1x (antes: {service.original_sound_team_name})</span>
                  )}
                </div>
              </dd>

              <dt>Notas / Tema</dt>
              <dd>{service.notes || "Ninguna"}</dd>

              <dt>Estado del Servicio</dt>
              <dd>
                <div class="flex items-center gap-2">
                  <span class={`badge badge-${service.status === 'live' ? 'success' : service.status === 'completed' ? 'secondary' : 'info'}`}>
                    {translateServiceStatus(service.status)}
                  </span>
                  {service.status === "live" && <span class="text-success animate-pulse">● Sesión Activa</span>}
                </div>
              </dd>
            </dl>

            <div class="flex flex-wrap gap-2 mt-6">
              <a href={`/services/${id}/setlist`} class="btn btn-primary">Ver / Armar Repertorio</a>

              {/* Rehearsal / Live Room Links */}
              {service.status === "scheduled" && (
                <>
                  <a href={`/services/${id}/live`} class="btn btn-outline-primary">🎸 Ensayar (Sala Sincronizada)</a>
                  <a href={`/services/${id}/projection`} target="_blank" class="btn btn-outline">Proyectar</a>
                  <form action={`/services/${id}/status`} method="post">
                    <input type="hidden" name="status" value="live" />
                    <button type="submit" class="btn btn-success">Iniciar en Vivo</button>
                  </form>
                </>
              )}

              {/* Live Session Controls */}
              {service.status === "live" && (
                <>
                  <a href={`/services/${id}/live`} class="btn btn-success">Unirse a Sala EN VIVO</a>
                  <a href={`/services/${id}/projection`} target="_blank" class="btn btn-outline">Proyectar</a>
                  <form action={`/services/${id}/status`} method="post">
                    <input type="hidden" name="status" value="completed" />
                    <button type="submit" class="btn btn-outline-danger">Finalizar Sesión en Vivo</button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Override Panel (Admin only) */}
        {isAdmin && (
          <div class="card h-fit">
            <div class="card-header">
              <h2>Controles de Reasignación</h2>
            </div>
            <div class="card-body">
              {/* Band Assignment / One-Time Exception / Reschedule Following */}
              <form action={`/services/${id}/override-band`} method="post" class="form mb-6 border-b pb-6">
                <div class="form-group">
                  <label for="swapBand">{service.band_id ? "Cambiar Banda Asignada" : "Asignar Banda de Alabanza"}</label>
                  <select id="swapBand" name="bandId" required class="form-control">
                    <option value="">-- Elegir Banda --</option>
                    {bandsList.map((b) => (
                      <option value={b.id} selected={b.id === service.band_id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <p class="text-xs text-secondary mb-2">
                  {service.band_id
                    ? "Elige una excepción única (mantiene intactos los futuros servicios) o reprograma la rotación para los servicios siguientes."
                    : "Asigna una banda a este espacio, o asígnala y reprograma la rotación de los siguientes servicios."}
                </p>
                <div class="flex flex-wrap gap-2">
                  <button type="submit" name="mode" value="exception" class="btn btn-warning btn-sm">
                    {service.band_id ? "Excepción Única (Solo Este Servicio)" : "Asignar Solo Este Servicio"}
                  </button>
                  <button type="submit" name="mode" value="reschedule_following" class="btn btn-primary btn-sm">
                    Cambiar y Reprogramar Siguientes
                  </button>
                  {service.band_override === 1 && (
                    <a href={`/services/${id}/revert-band`} class="btn btn-outline btn-sm">Revertir Excepción</a>
                  )}
                </div>
              </form>

              {/* Sound Team One-Time Exception / Reschedule Following */}
              <form action={`/services/${id}/override-sound`} method="post" class="form">
                <div class="form-group">
                  <label for="swapSound">Cambiar Equipo de Sonido</label>
                  <select id="swapSound" name="soundTeamId" required class="form-control">
                    <option value="">-- Elegir Equipo de Sonido --</option>
                    {soundTeamsList.map((st) => (
                      <option value={st.id} selected={st.id === service.sound_team_id}>{st.name}</option>
                    ))}
                  </select>
                </div>
                <p class="text-xs text-secondary mb-2">
                  Elige una excepción única (preserva la rotación a largo plazo) o reprograma la rotación del Equipo de Sonido para los servicios siguientes.
                </p>
                <div class="flex flex-wrap gap-2">
                  <button type="submit" name="mode" value="exception" class="btn btn-warning btn-sm">
                    Excepción Única (Solo Este Servicio)
                  </button>
                  <button type="submit" name="mode" value="reschedule_following" class="btn btn-primary btn-sm">
                    Cambiar y Reprogramar Siguientes
                  </button>
                  {service.sound_team_override === 1 && (
                    <a href={`/services/${id}/revert-sound`} class="btn btn-outline btn-sm">Revertir Excepción</a>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
});

// Override endpoints
function resolveSafeRedirect(raw: string | undefined, fallback: string): string {
  if (raw && raw.startsWith("/services") && !raw.startsWith("//")) {
    return raw;
  }
  return fallback;
}

services.post("/:id/override-band", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const bandId = Number(body.bandId);
  const mode = (body.mode as string) || "exception";
  const baseRedirect = resolveSafeRedirect(body.redirectTo as string | undefined, `/services/${id}`);

  try {
    if (mode === "reschedule_following") {
      const { rescheduledCount, conflictCount } = reassignBandAndRescheduleFollowing(id, bandId);
      return c.redirect(`${baseRedirect}?rescheduled=${rescheduledCount}&target=band&conflicts=${conflictCount}`);
    }

    overrideBand(id, bandId);
    return c.redirect(baseRedirect);
  } catch (error: any) {
    return c.text(`Error al reasignar: ${error.message}`, 400);
  }
});

services.get("/:id/revert-band", (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const baseRedirect = resolveSafeRedirect(c.req.query("redirectTo"), `/services/${id}`);

  try {
    revertBandOverride(id);
    return c.redirect(baseRedirect);
  } catch (error: any) {
    return c.text(`Error al revertir: ${error.message}`, 400);
  }
});

services.post("/:id/override-sound", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const soundTeamId = Number(body.soundTeamId);
  const mode = (body.mode as string) || "exception";
  const baseRedirect = resolveSafeRedirect(body.redirectTo as string | undefined, `/services/${id}`);

  try {
    if (mode === "reschedule_following") {
      const { rescheduledCount } = reassignSoundTeamAndRescheduleFollowing(id, soundTeamId);
      return c.redirect(`${baseRedirect}?rescheduled=${rescheduledCount}&target=sound`);
    }

    overrideSoundTeam(id, soundTeamId);
    return c.redirect(baseRedirect);
  } catch (error: any) {
    return c.text(`Error al reasignar: ${error.message}`, 400);
  }
});

services.get("/:id/revert-sound", (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const baseRedirect = resolveSafeRedirect(c.req.query("redirectTo"), `/services/${id}`);

  try {
    revertSoundTeamOverride(id);
    return c.redirect(baseRedirect);
  } catch (error: any) {
    return c.text(`Error al revertir: ${error.message}`, 400);
  }
});

services.post("/:id/status", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody();
  const status = body.status as "scheduled" | "live" | "completed" | "cancelled";

  try {
    updateServiceStatus(id, status);

    // If ending session, end WS room too
    if (status === "completed" || status === "cancelled") {
      const { endLiveSession } = await import("../services/live-sync.ts");
      endLiveSession(id);
    }

    return c.redirect(`/services/${id}`);
  } catch (error: any) {
    return c.text(`Error al actualizar estado: ${error.message}`, 400);
  }
});

// 3. Setlist Builder View
services.get("/:id/setlist", (c) => {
  const id = Number(c.req.param("id"));
  const service = getServiceWithDetailsById(id);
  if (!service) return c.redirect("/services");

  const user = c.get("user") as User;
  const setlist = getOrCreateSetlist(id, user.id);
  const items = getSetlistItems(setlist.id);
  const suggestions = getSuggestions(setlist.id);
  const songsList = getAllSongs();

  // Authorize voice leader controls:
  let isVoiceLeader = false;
  if (user.system_role === "admin") {
    isVoiceLeader = true;
  } else if (service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) {
      isVoiceLeader = true;
    }
  }

  const isFinalized = setlist.finalized === 1;
  const isServiceClosed = service.status === "completed" || service.status === "cancelled";
  const isEditable = !isFinalized && !isServiceClosed;
  const bandKeysMap = service.band_id ? getBandSongKeysMap(service.band_id) : new Map<number, string>();

  return c.html(
    <Layout title={`Repertorio: ${service.title}`} user={user}>
      <div class="mb-4 flex justify-between align-center flex-wrap gap-2">
        <a href={`/services/${id}`} class="btn btn-outline btn-sm">← Volver al Servicio</a>
        <div class="btn-group">
          {service.status === "live" && (
            <a href={`/services/${id}/live`} class="btn btn-success btn-sm">Unirse a Sala EN VIVO</a>
          )}
          {service.status === "scheduled" && (
            <a href={`/services/${id}/live`} class="btn btn-outline-primary btn-sm">🎸 Ensayar (Sala Sincronizada)</a>
          )}
          {isVoiceLeader && !isServiceClosed && !isFinalized && items.length > 0 && (
            <form action={`/services/${id}/setlist/finalize`} method="post">
              <input type="hidden" name="finalized" value="1" />
              <button type="submit" class="btn btn-primary btn-sm">Finalizar Repertorio</button>
            </form>
          )}
          {isVoiceLeader && !isServiceClosed && isFinalized && (
            <form action={`/services/${id}/setlist/finalize`} method="post">
              <input type="hidden" name="finalized" value="0" />
              <button type="submit" class="btn btn-outline btn-sm">Desbloquear Edición</button>
            </form>
          )}
        </div>
      </div>

      {isServiceClosed ? (
        <div class="alert alert-info mb-6">
          🔒 Este servicio está cerrado ({translateServiceStatus(service.status)}). El repertorio y los tonos son de solo lectura.
        </div>
      ) : isFinalized ? (
        <div class="alert alert-info mb-6">
          🔒 Este repertorio está finalizado y bloqueado. Los tonos y canciones son de solo lectura hasta que el Voz Líder desbloquee la edición.
        </div>
      ) : null}

      <div class="two-col-grid">
        {/* Left panel: Current Setlist list */}
        <div class="card col-span-2 md:col-span-1">
          <div class="card-header">
            <h2>Lista de Canciones</h2>
          </div>
          <div class="card-body">
            {renderSetlistItemsTable(id, setlist.id, items, isVoiceLeader, isEditable, service.band_id)}

            {/* Add song block */}
            {isVoiceLeader && isEditable && (
              <form
                action={`/services/${id}/setlist/items`}
                method="post"
                class="form mt-6 pt-6 border-t border-slate-700"
              >
                <h3>Agregar Canción al Repertorio</h3>
                <div class="form-group mt-2">
                  <label for="songSearchInput">Buscar y Seleccionar Canción</label>
                  <input
                    type="search"
                    id="songSearchInput"
                    class="form-control song-filter-input"
                    placeholder="Filtrar por título o tono (ej. gracia, Em)..."
                    data-filter-select="songSelect"
                    data-filter-count="songSelectCount"
                    autocomplete="off"
                  />
                  <div id="songSelectCount" class="song-filter-count text-xs text-secondary">
                    {songsList.length} canciones disponibles
                  </div>
                  <select id="songSelect" name="songId" required class="form-control mt-2">
                    <option value="">-- Elegir Canción --</option>
                    {songsList.map((song) => {
                      const bandKey = bandKeysMap.get(song.id);
                      const keyLabel = bandKey
                        ? `Banda: ${bandKey} · Orig: ${song.song_key || "—"}`
                        : song.song_key || "Sin tono";
                      return (
                        <option value={song.id}>
                          {song.title} ({keyLabel})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div class="form-group">
                  <label for="notesInput">Aclaraciones de Arreglo</label>
                  <input type="text" id="notesInput" name="notes" class="form-control" placeholder="ej. Inicio acústico, subir intensidad en el coro" />
                </div>
                <button type="submit" class="btn btn-outline-primary btn-block">Agregar al Repertorio</button>
              </form>
            )}
          </div>
        </div>

        {/* Right panel: Suggestions and Member requests */}
        <div class="col-span-2 md:col-span-1 grid gap-6">
          {/* Suggestion Submission */}
          {isEditable && (
            <div class="card h-fit">
              <div class="card-header">
                <h2>Sugerir una Canción o Tono</h2>
              </div>
              <div class="card-body">
                <form action={`/services/${id}/setlist/suggest`} method="post" class="form">
                  <div class="form-group">
                    <label for="sugSongSearchInput">Buscar y Seleccionar Canción</label>
                    <input
                      type="search"
                      id="sugSongSearchInput"
                      class="form-control song-filter-input"
                      placeholder="Filtrar por título o tono..."
                      data-filter-select="sugSongSelect"
                      data-filter-count="sugSongSelectCount"
                      autocomplete="off"
                    />
                    <div id="sugSongSelectCount" class="song-filter-count text-xs text-secondary">
                      {songsList.length} canciones disponibles
                    </div>
                    <select id="sugSongSelect" name="songId" required class="form-control mt-2">
                      <option value="">-- Elegir Canción --</option>
                      {songsList.map((song) => {
                        const bandKey = bandKeysMap.get(song.id);
                        const keyLabel = bandKey
                          ? `Banda: ${bandKey} · Orig: ${song.song_key || "—"}`
                          : song.song_key || "Sin tono";
                        return (
                          <option value={song.id}>
                            {song.title} ({keyLabel})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="sugKey">Tono Sugerido (opcional)</label>
                    <select id="sugKey" name="suggestedKey" class="form-control">
                      <option value="">-- Tono habitual / original --</option>
                      {ALL_MUSICAL_KEYS.map((k) => (
                        <option value={k}>{k}</option>
                      ))}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="sugNote">Mensaje / Nota de Sugerencia</label>
                    <input type="text" id="sugNote" name="note" class="form-control" placeholder="ej. Queda más cómodo para la voz en este tono" />
                  </div>
                  <button type="submit" class="btn btn-outline btn-block">Enviar Sugerencia</button>
                </form>
              </div>
            </div>
          )}

          {/* Suggestions Review Panel */}
          <div class="card h-fit">
            <div class="card-header">
              <h2>Sugerencias de Canciones y Tonos</h2>
            </div>
            <div class="card-body">
              {suggestions.length === 0 ? (
                <p class="text-secondary text-center py-4">Aún no se han enviado sugerencias.</p>
              ) : (
                <div class="suggestions-list grid gap-3">
                  {suggestions.map((s) => (
                    <div class="suggestion-card p-3 border border-slate-700 border-radius-sm">
                      <div class="flex justify-between items-center gap-2 flex-wrap">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="font-semibold text-primary">{s.title}</span>
                          {s.suggested_key && (
                            <span class="badge badge-info badge-sm">Tono sugerido: {s.suggested_key}</span>
                          )}
                        </div>
                        <span class={`badge badge-sm badge-${s.status === 'accepted' ? 'success' : s.status === 'rejected' ? 'danger' : 'outline'}`}>
                          {translateSuggestionStatus(s.status)}
                        </span>
                      </div>
                      <p class="text-xs text-secondary mb-2">Por {s.suggested_by_name}</p>
                      {s.note && <p class="text-sm text-secondary italic">"{s.note}"</p>}

                      {isVoiceLeader && s.status === "pending" && isEditable && (
                        <div class="flex flex-wrap gap-2 mt-2 justify-end">
                          {s.suggested_key ? (
                            <>
                              <form action={`/services/${id}/setlist/suggestions/${s.id}/status`} method="post">
                                <input type="hidden" name="status" value="accepted" />
                                <input type="hidden" name="saveToBand" value="0" />
                                <button type="submit" class="btn btn-warning btn-sm">Aceptar (1x)</button>
                              </form>
                              {service.band_id && (
                                <form action={`/services/${id}/setlist/suggestions/${s.id}/status`} method="post">
                                  <input type="hidden" name="status" value="accepted" />
                                  <input type="hidden" name="saveToBand" value="1" />
                                  <button type="submit" class="btn btn-success btn-sm">Aceptar y Guardar en Banda</button>
                                </form>
                              )}
                            </>
                          ) : (
                            <form action={`/services/${id}/setlist/suggestions/${s.id}/status`} method="post">
                              <input type="hidden" name="status" value="accepted" />
                              <button type="submit" class="btn btn-success btn-sm">Aceptar</button>
                            </form>
                          )}
                          <form action={`/services/${id}/setlist/suggestions/${s.id}/status`} method="post">
                            <input type="hidden" name="status" value="rejected" />
                            <button type="submit" class="btn btn-danger btn-sm">Rechazar</button>
                          </form>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
            (function() {
              if (window.__resonanceHarmonyAudioBound) return;
              window.__resonanceHarmonyAudioBound = true;
              const NOTE_MAP = {
                C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
                'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11
              };
              function chordToMidiNotes(chordStr) {
                const main = String(chordStr || '').split('/')[0].trim();
                const m = main.match(/^([A-G][#b]?)(.*)$/);
                if (!m) return [60, 64, 67];
                const root = NOTE_MAP[m[1]];
                if (root === undefined) return [60, 64, 67];
                const suf = m[2] || '';
                const base = 48 + root; // C3..B3
                const intervals = [0];
                if (/dim|°/i.test(suf)) {
                  intervals.push(3, 6);
                  if (/7/.test(suf)) intervals.push(9);
                } else if (/sus4/i.test(suf)) {
                  intervals.push(5, 7);
                } else if (/^(m(?!aj)|min|-)/i.test(suf)) {
                  intervals.push(3, 7);
                  if (/b5/.test(suf)) intervals[2] = 6;
                } else {
                  intervals.push(4, 7);
                }
                if (/maj7/i.test(suf)) intervals.push(11);
                else if (/7/.test(suf) && !/dim/i.test(suf)) intervals.push(10);
                if (/6/.test(suf)) intervals.push(9);
                if (/9/.test(suf)) intervals.push(14);
                return [base - 12, ...intervals.map(i => base + i)];
              }
              let activeCtx = null;
              document.addEventListener('click', function(e) {
                const btn = e.target.closest('.harmony-play-btn');
                if (!btn) return;
                e.preventDefault();
                let chords = [];
                try { chords = JSON.parse(btn.getAttribute('data-play-chords') || '[]'); } catch {}
                if (!chords.length) return;
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                if (activeCtx) { try { activeCtx.close(); } catch {} }
                const ctx = new AudioCtx();
                activeCtx = ctx;
                const origText = btn.textContent;
                btn.textContent = '🔊 Sonando...';
                btn.disabled = true;
                const dur = 0.95;
                chords.forEach((ch, idx) => {
                  const start = ctx.currentTime + idx * dur;
                  const notes = chordToMidiNotes(ch);
                  notes.forEach((midi) => {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = 'triangle';
                    osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
                    gain.gain.setValueAtTime(0.001, start);
                    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.06);
                    gain.gain.exponentialRampToValueAtTime(0.001, start + dur - 0.04);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(start);
                    osc.stop(start + dur);
                  });
                });
                setTimeout(() => {
                  btn.textContent = origText;
                  btn.disabled = false;
                }, chords.length * dur * 1000 + 100);
              });

              // Carousel navigation for Harmony Generators
              function syncCarouselState(carousel, idx) {
                const track = carousel.querySelector('.harmony-carousel-track');
                const tabs = carousel.querySelectorAll('.harmony-carousel-tab');
                const counter = carousel.querySelector('.harmony-carousel-counter');
                const total = tabs.length;
                if (!track || !total) return;
                const clamped = ((idx % total) + total) % total;
                carousel.dataset.currentIndex = String(clamped);
                tabs.forEach((t, i) => {
                  const active = i === clamped;
                  t.classList.toggle('is-active', active);
                  t.setAttribute('aria-selected', active ? 'true' : 'false');
                  if (active) {
                    const tabsBar = carousel.querySelector('.harmony-carousel-tabs');
                    if (tabsBar) {
                      const targetLeft = t.offsetLeft - tabsBar.clientWidth / 2 + t.clientWidth / 2;
                      tabsBar.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
                    }
                  }
                });
                if (counter) counter.textContent = (clamped + 1) + ' / ' + total;
              }

              function goToCarouselSlide(carousel, idx, instant) {
                const track = carousel.querySelector('.harmony-carousel-track');
                const tabs = carousel.querySelectorAll('.harmony-carousel-tab');
                const total = tabs.length;
                if (!track || !total) return;
                const clamped = ((idx % total) + total) % total;
                const slideW = track.clientWidth || 1;
                track.scrollTo({ left: clamped * slideW, behavior: instant ? 'auto' : 'smooth' });
                syncCarouselState(carousel, clamped);
              }

              document.addEventListener('click', function(e) {
                const prevBtn = e.target.closest('.harmony-carousel-prev');
                if (prevBtn) {
                  const carousel = prevBtn.closest('.harmony-carousel');
                  if (!carousel) return;
                  const curr = parseInt(carousel.dataset.currentIndex || carousel.dataset.initialIndex || '0', 10);
                  goToCarouselSlide(carousel, curr - 1, false);
                  return;
                }
                const nextBtn = e.target.closest('.harmony-carousel-next');
                if (nextBtn) {
                  const carousel = nextBtn.closest('.harmony-carousel');
                  if (!carousel) return;
                  const curr = parseInt(carousel.dataset.currentIndex || carousel.dataset.initialIndex || '0', 10);
                  goToCarouselSlide(carousel, curr + 1, false);
                  return;
                }
                const tabBtn = e.target.closest('.harmony-carousel-tab');
                if (tabBtn) {
                  const carousel = tabBtn.closest('.harmony-carousel');
                  if (!carousel) return;
                  const idx = parseInt(tabBtn.getAttribute('data-slide-index') || '0', 10);
                  goToCarouselSlide(carousel, idx, false);
                }
              });

              // Jump to chosen slide when expanding a transition drawer
              document.addEventListener('toggle', function(e) {
                const details = e.target;
                if (!details || !details.classList || !details.classList.contains('harmony-details') || !details.open) return;
                const carousel = details.querySelector('.harmony-carousel');
                if (!carousel) return;
                const initIdx = parseInt(carousel.dataset.currentIndex || carousel.dataset.initialIndex || '0', 10);
                requestAnimationFrame(() => goToCarouselSlide(carousel, initIdx, true));
              }, true);

              // Sync active tab when user swipes horizontally on touch devices
              let scrollTimer = null;
              document.addEventListener('scroll', function(e) {
                const track = e.target;
                if (!track || !track.classList || !track.classList.contains('harmony-carousel-track')) return;
                clearTimeout(scrollTimer);
                scrollTimer = setTimeout(() => {
                  const carousel = track.closest('.harmony-carousel');
                  if (!carousel || !track.clientWidth) return;
                  const idx = Math.round(track.scrollLeft / track.clientWidth);
                  syncCarouselState(carousel, idx);
                }, 80);
              }, true);
            })();
          `
        }}
      />
    </Layout>
  );
});

// Setlist items management endpoints
services.post("/:id/setlist/items", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  const body = await c.req.parseBody();
  const songId = Number(body.songId);
  const notes = body.notes as string;

  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);
  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) return c.text("El repertorio está finalizado", 400);

  addItemToSetlist(setlist.id, songId, notes);
  return c.redirect(`/services/${id}/setlist`);
});

services.post("/:id/setlist/items/:itemId/tone", async (c) => {
  const id = Number(c.req.param("id"));
  const itemId = Number(c.req.param("itemId"));
  const user = c.get("user") as User;
  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);

  let isVoiceLeader = user.system_role === "admin";
  if (!isVoiceLeader && service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }
  if (!isVoiceLeader) return c.text("Solo el Voz Líder o Administrador puede cambiar el tono.", 403);

  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado y los tonos son de solo lectura.", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) {
    return c.text("El repertorio está finalizado y los tonos no se pueden editar.", 400);
  }

  const body = await c.req.parseBody();
  const targetKey = ((body.targetKey as string) || "").trim();
  const scope = body.scope === "band" ? "band" : "service";

  try {
    updateSetlistItemTone({
      itemId,
      targetKey,
      scope,
      bandId: service.band_id,
      updatedBy: user.id
    });
    return c.redirect(`/services/${id}/setlist`);
  } catch (error: any) {
    return c.text(`Error al actualizar el tono: ${error.message}`, 400);
  }
});

services.post("/:id/setlist/items/:itemId/transition", async (c) => {
  const id = Number(c.req.param("id"));
  const itemId = Number(c.req.param("itemId"));
  const user = c.get("user") as User;
  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);

  let isVoiceLeader = user.system_role === "admin";
  if (!isVoiceLeader && service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }
  if (!isVoiceLeader) return c.text("Solo el Voz Líder o Administrador puede elegir el puente.", 403);

  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado y el repertorio es de solo lectura.", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) {
    return c.text("El repertorio está finalizado y no se puede editar.", 400);
  }

  const body = await c.req.parseBody();
  if (body.clear === "1") {
    updateSetlistItemTransition(itemId, null, null);
  } else {
    const engine = ((body.engine as string) || "").trim();
    const chords = ((body.chords as string) || "").trim();
    updateSetlistItemTransition(itemId, engine || null, chords || null);
  }
  return c.redirect(`/services/${id}/setlist`);
});

services.post("/:id/setlist/items/:itemId/flow", async (c) => {
  const id = Number(c.req.param("id"));
  const itemId = Number(c.req.param("itemId"));
  const user = c.get("user") as User;
  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);

  let isVoiceLeader = user.system_role === "admin";
  if (!isVoiceLeader && service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }
  if (!isVoiceLeader) return c.text("Solo el Voz Líder o Administrador puede editar la secuencia.", 403);

  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado.", 400);
  }
  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) {
    return c.text("El repertorio está finalizado.", 400);
  }

  const body = await c.req.parseBody();
  const isReset = body.reset === "1";
  const flow = isReset ? null : ((body.flow as string) || "").trim() || null;

  updateSetlistItemFlow(itemId, flow);
  return c.redirect(`/services/${id}/setlist`);
});

services.delete("/:id/setlist/items/:itemId", async (c) => {
  const id = Number(c.req.param("id"));
  const itemId = Number(c.req.param("itemId"));
  const user = c.get("user") as User;

  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);
  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) return c.text("El repertorio está finalizado", 400);

  removeItemFromSetlist(itemId);

  const items = getSetlistItems(setlist.id);

  // Authorize
  let isVoiceLeader = user.system_role === "admin";
  if (service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }

  return c.html(renderSetlistItemsTable(id, setlist.id, items, isVoiceLeader, true, service.band_id));
});

// Reordering action (using direction swap logic)
services.post("/:id/setlist/reorder", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  const body = await c.req.parseBody();

  const itemId = Number(body.itemId);
  const direction = body.direction as "up" | "down";

  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);
  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) return c.text("El repertorio está finalizado", 400);

  const items = getSetlistItems(setlist.id);
  const index = items.findIndex((i) => i.id === itemId);
  if (index === -1) return c.text("Elemento no encontrado", 404);

  // Perform adjacent swap in the array
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex >= 0 && targetIndex < items.length) {
    const ids = items.map((i) => i.id);
    const temp = ids[index];
    ids[index] = ids[targetIndex];
    ids[targetIndex] = temp;

    reorderSetlistItems(setlist.id, ids);
  }

  const updatedItems = getSetlistItems(setlist.id);
  let isVoiceLeader = user.system_role === "admin";
  if (service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }

  return c.html(renderSetlistItemsTable(id, setlist.id, updatedItems, isVoiceLeader, true, service.band_id));
});

services.post("/:id/setlist/finalize", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  const body = await c.req.parseBody();
  const finalized = Number(body.finalized) === 1;

  const setlist = getOrCreateSetlist(id, user.id);
  finalizeSetlist(setlist.id, finalized);

  return c.redirect(`/services/${id}/setlist`);
});

// Suggestions endpoints
services.post("/:id/setlist/suggest", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);
  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado", 400);
  }

  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) {
    return c.text("El repertorio está finalizado y cerrado a nuevas sugerencias.", 400);
  }

  const body = await c.req.parseBody();
  const songId = Number(body.songId);
  const note = (body.note as string) || undefined;
  const suggestedKey = ((body.suggestedKey as string) || "").trim() || null;

  addSuggestion(setlist.id, songId, user.id, note, suggestedKey);

  return c.redirect(`/services/${id}/setlist`);
});

services.post("/:id/setlist/suggestions/:sugId/status", async (c) => {
  const id = Number(c.req.param("id"));
  const sugId = Number(c.req.param("sugId"));
  const user = c.get("user") as User;
  const service = getServiceWithDetailsById(id);
  if (!service) return c.text("Servicio no encontrado", 404);

  let isVoiceLeader = user.system_role === "admin";
  if (!isVoiceLeader && service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) isVoiceLeader = true;
  }
  if (!isVoiceLeader) return c.text("No autorizado", 403);

  if (service.status === "completed" || service.status === "cancelled") {
    return c.text("El servicio está cerrado", 400);
  }
  const setlist = getOrCreateSetlist(id, user.id);
  if (setlist.finalized) {
    return c.text("El repertorio está finalizado", 400);
  }

  const body = await c.req.parseBody();
  const status = body.status as "accepted" | "rejected";
  const saveToBand = body.saveToBand === "1";

  try {
    updateSuggestionStatus(sugId, status, {
      saveToBand,
      bandId: service.band_id,
      acceptedBy: user.id
    });
    return c.redirect(`/services/${id}/setlist`);
  } catch (error: any) {
    return c.text(`Error en la acción: ${error.message}`, 400);
  }
});

export default services;
