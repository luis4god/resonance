import { Hono } from "hono";
import db from "../db/connection.ts";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getServiceWithDetailsById } from "../models/service.ts";
import { getVoiceLeaderOfBand } from "../models/band.ts";
import { getOrCreateSetlist, getSetlistItems, resolveEffectiveKey } from "../models/setlist.ts";
import { getUserPreferences } from "../models/user-preference.ts";
import { roleNameToDiagramInstrument } from "../services/chord-diagrams.ts";
import { analyzeSetlistTransition } from "../services/harmony-generators.ts";
import type { User } from "../models/user.ts";

const live = new Hono();

live.use("*", requireAuth);

live.get("/services/:id/live", (c) => {
  const id = Number(c.req.param("id"));
  const service = getServiceWithDetailsById(id);
  if (!service) return c.redirect("/services");

  const user = c.get("user") as User;
  const prefs = getUserPreferences(user.id);

  // Resolve musician's primary instrument: user preference -> role in this service's band -> user's musical role
  let resolvedPrimaryRole = prefs.primary_role_name;
  if (!resolvedPrimaryRole && service.band_id) {
    const bandRoleRow = db.query(`
      SELECT r.name
      FROM band_members bm
      JOIN roles r ON r.id = bm.role_id
      WHERE bm.band_id = ? AND bm.user_id = ?
        AND r.name IN ('Guitar', 'Lead Guitar', 'Bassist', 'Keyboardist', 'Drummer')
      LIMIT 1
    `).get(service.band_id, user.id) as { name: string } | null;
    if (bandRoleRow) resolvedPrimaryRole = bandRoleRow.name;
  }
  if (!resolvedPrimaryRole) {
    const userRoleRow = db.query(`
      SELECT r.name
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ?
        AND r.name IN ('Guitar', 'Lead Guitar', 'Bassist', 'Keyboardist', 'Drummer')
      LIMIT 1
    `).get(user.id) as { name: string } | null;
    if (userRoleRow) resolvedPrimaryRole = userRoleRow.name;
  }

  const hasExplicitPrimary = Boolean(resolvedPrimaryRole);
  const defaultInstrument = roleNameToDiagramInstrument(resolvedPrimaryRole);
  const secondaryInstrument = prefs.secondary_role_name
    ? roleNameToDiagramInstrument(prefs.secondary_role_name)
    : null;
  const showSecondaryToggle = Boolean(
    hasExplicitPrimary && secondaryInstrument && secondaryInstrument !== defaultInstrument
  );

  const DIAGRAM_INST_META: Record<string, { icon: string; label: string }> = {
    guitar: { icon: "🎸", label: "Guitarra" },
    bass: { icon: "🎸", label: "Bajo" },
    keyboard: { icon: "🎹", label: "Teclado" },
    drums: { icon: "🥁", label: "Batería" }
  };
  const primaryMeta = DIAGRAM_INST_META[defaultInstrument] || DIAGRAM_INST_META.guitar;
  const secondaryMeta = secondaryInstrument ? DIAGRAM_INST_META[secondaryInstrument] : null;
  const setlist = getOrCreateSetlist(id, user.id);
  const items = getSetlistItems(setlist.id);

  // Build map of chosen transition bridges for Live / Rehearsal view
  const liveTransitionsMap: Record<
    number,
    {
      nextSongId: number;
      nextTitle: string;
      nextKey: string;
      engineId: string;
      engineName: string;
      icon: string;
      chords: string[];
      explanation: string;
      tempoCue: string | null;
      tonnetzSvg?: string;
    }
  > = {};
  for (let i = 0; i < items.length - 1; i++) {
    const curr = items[i];
    const next = items[i + 1];
    if (!curr.transition_engine || curr.transition_engine === "none") continue;
    const analysis = analyzeSetlistTransition(curr, next);
    const chosen = analysis.engines.find((e) => e.id === curr.transition_engine);
    if (chosen) {
      liveTransitionsMap[curr.song_id] = {
        nextSongId: next.song_id,
        nextTitle: next.title,
        nextKey: analysis.to.effectiveKey,
        engineId: chosen.id,
        engineName: chosen.name,
        icon: chosen.icon,
        chords: chosen.chords,
        explanation: chosen.explanation,
        tempoCue: analysis.tempoCue,
        tonnetzSvg: chosen.tonnetzSvg
      };
    }
  }

  // Authorize Voice Leader
  let isVoiceLeader = false;
  if (user.system_role === "admin") {
    isVoiceLeader = true;
  } else if (service.band_id) {
    const vl = getVoiceLeaderOfBand(service.band_id);
    if (vl && vl.id === user.id) {
      isVoiceLeader = true;
    }
  }

  const isRehearsal = service.status === "scheduled";

  return c.html(
    <Layout title={`${isRehearsal ? "Ensayo" : "En Vivo"}: ${service.title}`} user={user}>
      <div class="live-top-bar live-top-bar-minimal mb-2">
        <div class="live-top-left">
          <a href={`/services/${id}/setlist`} class="btn btn-outline btn-sm live-compact-btn" title="Volver al Repertorio">
            ← Repertorio
          </a>
          <button
            type="button"
            id="live-toggle-setlist"
            class="btn btn-outline btn-sm live-tablet-only live-compact-btn"
            aria-pressed="true"
            title="Mostrar u ocultar lista de canciones"
          >
            📋 ({items.length})
          </button>
        </div>

        <div class="live-top-right">
          <div class="live-status-pill" id="live-ws-status" role="status" aria-live="polite">
            <span class="user-status-dot" id="live-ws-dot"></span>
            <span id="live-ws-text">Conectando...</span>
          </div>

          <button
            type="button"
            id="live-session-more-btn"
            class="btn btn-outline btn-sm live-compact-btn"
            aria-expanded="false"
            aria-controls="live-session-drawer"
            title="Opciones de sala y pantalla"
          >
            ⚙ Sala
          </button>

          <button
            type="button"
            id="live-stage-mode-btn"
            class="btn btn-outline btn-sm live-stage-btn live-compact-btn"
            aria-pressed="false"
            title="Activar modo escenario a pantalla completa"
          >
            <span id="live-stage-mode-label">⛶</span>
          </button>
        </div>
      </div>

      {/* Collapsible Session Info & Theme Drawer (hidden by default) */}
      <div id="live-session-drawer" class="live-session-drawer mb-2" hidden>
        {isRehearsal && (
          <span class="badge badge-info">🎸 Modo Ensayo</span>
        )}
        <button
          type="button"
          id="live-users-btn"
          class="live-status-pill live-users-trigger live-tablet-only"
          {...({ popovertarget: "live-users-popover" } as any)}
          aria-label="Ver integrantes conectados"
        >
          👥 <span id="live-users-count">0</span>
        </button>
        <span class="live-status-pill live-wakelock-pill" id="live-wakelock-pill" hidden>
          ☀️ <span class="live-pill-label">Activa</span>
        </span>
        <button
          type="button"
          class="theme-toggle-btn live-theme-btn"
          data-theme-toggle
          aria-label="Cambiar tema de pantalla"
          title="Cambiar tema (Oscuro / OLED / Claro)"
        >
          <span data-theme-label>🌙 Oscuro</span>
        </button>
      </div>

      {/* Connected Users Popover (Tablet & Desktop) */}
      <div id="live-users-popover" class="live-users-popover" {...({ popover: "auto" } as any)}>
        <div class="live-popover-header">
          <strong>Integrantes Conectados</strong>
        </div>
        <ul class="connected-users-list" id="connected-users-popover">
          <li class="text-secondary text-sm">Conectando al servidor...</li>
        </ul>
        <div class="live-popover-footer text-xs text-secondary">
          {isVoiceLeader
            ? "Tú controlas la canción activa, el tono global y el resaltado de secciones."
            : "Sincronizado con el Voz Líder en tiempo real."}
        </div>
      </div>

      {/* Mobile View Switcher (< 768px) */}
      <div class="live-mobile-tabs" role="tablist" aria-label="Vistas del servicio en vivo">
        <button
          type="button"
          role="tab"
          aria-selected="true"
          class="live-tab-btn is-active"
          data-live-tab="sheet"
        >
          🎵 Acordes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          class="live-tab-btn"
          data-live-tab="setlist"
        >
          📋 Lista ({items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          class="live-tab-btn"
          data-live-tab="room"
        >
          👥 Banda
        </button>
      </div>

      <div
        class="live-interface-grid"
        data-service-id={id}
        data-user-id={user.id}
        data-user-name={user.display_name}
        data-active-panel="sheet"
        data-setlist-open="true"
        data-pref-font-scale={prefs.live_font_scale}
        data-pref-chord-scale={prefs.live_chord_scale}
        data-pref-two-cols={prefs.live_two_cols}
        data-pref-hide-chords={prefs.live_hide_chords}
        data-pref-nashville={prefs.live_nashville}
        data-pref-capo={prefs.live_capo}
        data-default-instrument={defaultInstrument}
        data-primary-role={prefs.primary_role_name || ""}
        data-secondary-role={prefs.secondary_role_name || ""}
      >
        {/* Sidebar: Setlist Navigation */}
        <aside class="live-setlist-sidebar card" data-panel="setlist">
          <div class="card-header live-sidebar-header">
            <div class="flex items-center gap-2">
              <h3>Repertorio</h3>
              <span class="badge badge-outline badge-sm">{items.length}</span>
            </div>
            <button
              type="button"
              id="live-hide-setlist-btn"
              class="sidebar-toggle-btn live-tablet-only"
              aria-label="Ocultar repertorio"
              title="Ocultar repertorio"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          </div>
          <div class="card-body p-0">
            <ul class="live-setlist-items">
              {items.map((item) => (
                <li
                  class="live-item-row"
                  id={`live-item-${item.id}`}
                  data-item-id={item.id}
                >
                  {isVoiceLeader ? (
                    <button type="button" class="live-item-trigger" data-item-id={item.id}>
                      <span class="live-item-pos">{item.position}</span>
                      <div class="live-item-info">
                        <span class="live-item-title font-semibold">{item.title}</span>
                        <span class="live-item-key badge badge-outline badge-sm" id={`live-item-key-${item.id}`}>
                          {resolveEffectiveKey(item).effectiveKey}
                        </span>
                      </div>
                    </button>
                  ) : (
                    <div class="live-item-trigger is-readonly">
                      <span class="live-item-pos">{item.position}</span>
                      <div class="live-item-info">
                        <span class="live-item-title font-semibold">{item.title}</span>
                        <span class="live-item-key badge badge-outline badge-sm" id={`live-item-key-${item.id}`}>
                          {resolveEffectiveKey(item).effectiveKey}
                        </span>
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {items.length === 0 && (
                <li class="p-4 text-center text-secondary text-sm">El repertorio está vacío.</li>
              )}
            </ul>
          </div>
        </aside>

        {/* Main Panel: Chord Sheet display */}
        <section class="live-chord-sheet-container card" data-panel="sheet">
          <div class="card-header live-sheet-header live-sheet-header-minimal">
            <div class="live-sheet-topbar">
              <div class="live-song-heading">
                <h2 id="current-song-title">Selecciona una Canción</h2>
                <span id="live-header-key-pill" class="badge badge-primary badge-sm font-mono" hidden></span>
                <div id="current-song-meta"></div>
              </div>
              <button
                type="button"
                id="live-controls-toggle"
                class="btn btn-outline btn-sm live-compact-btn"
                aria-expanded="false"
                aria-controls="live-stage-controls"
                title="Mostrar u ocultar controles de lectura, tono y diagramas"
              >
                🎛 Ajustes
              </button>
            </div>

            <div class="live-stage-controls" id="live-stage-controls" hidden>
              {/* Reading & local role-based view controls */}
              <div class="live-reading-controls" role="group" aria-label="Controles de lectura">
                <button type="button" id="live-font-dec" class="live-ctrl-btn" aria-label="Reducir tamaño de letra" title="Reducir tamaño de letra">
                  A-
                </button>
                <button type="button" id="live-font-reset" class="live-ctrl-btn live-ctrl-scale" title="Restablecer tamaño de letra">
                  100%
                </button>
                <button type="button" id="live-font-inc" class="live-ctrl-btn" aria-label="Aumentar tamaño de letra" title="Aumentar tamaño de letra">
                  A+
                </button>
                <span class="live-ctrl-divider" aria-hidden="true"></span>
                <button type="button" id="live-chord-dec" class="live-ctrl-btn live-ctrl-chord" aria-label="Reducir tamaño de acordes" title="Reducir tamaño de acordes">
                  Ac-
                </button>
                <button type="button" id="live-chord-reset" class="live-ctrl-btn live-ctrl-scale live-ctrl-chord" title="Restablecer tamaño de acordes">
                  100%
                </button>
                <button type="button" id="live-chord-inc" class="live-ctrl-btn live-ctrl-chord" aria-label="Aumentar tamaño de acordes" title="Aumentar tamaño de acordes">
                  Ac+
                </button>
                <span class="live-ctrl-divider" aria-hidden="true"></span>
                <button
                  type="button"
                  id="live-cols-toggle"
                  class="live-ctrl-btn live-tablet-only"
                  aria-pressed="false"
                  title="Alternar vista en 2 columnas"
                >
                  2 Col
                </button>
                <button
                  type="button"
                  id="live-hide-chords-btn"
                  class="live-ctrl-btn"
                  aria-pressed="false"
                  title="Ocultar acordes (Solo letra para voces)"
                >
                  🎤 Letra
                </button>
                <button
                  type="button"
                  id="live-nashville-btn"
                  class="live-ctrl-btn"
                  aria-pressed="false"
                  title="Mostrar acordes en Números Nashville (1-4-5)"
                >
                  1-4-5
                </button>
                  <button
                    type="button"
                    id="live-diagrams-toggle"
                    class="live-ctrl-btn"
                    aria-pressed="false"
                    aria-controls="live-diagrams-panel"
                    title={`Mostrar u ocultar diagramas de ${primaryMeta.label}`}
                  >
                    {primaryMeta.icon} Diagramas
                  </button>
                <select
                  id="live-capo-select"
                  class="live-capo-select"
                  aria-label="Capo local para guitarra"
                  title="Capo local (solo cambia tu pantalla)"
                >
                  <option value="0">Capo 0</option>
                  <option value="1">Capo 1</option>
                  <option value="2">Capo 2</option>
                  <option value="3">Capo 3</option>
                  <option value="4">Capo 4</option>
                  <option value="5">Capo 5</option>
                  <option value="6">Capo 6</option>
                  <option value="7">Capo 7</option>
                  <option value="8">Capo 8</option>
                  <option value="9">Capo 9</option>
                </select>
              </div>

              <div class="live-tone-control">
                {isVoiceLeader ? (
                  <div class="live-tone-control-group">
                    <label for="live-global-transpose-select" class="live-tone-label">
                      Tono
                    </label>
                    <select
                      id="live-global-transpose-select"
                      class="form-control live-transpose-select"
                    >
                      <option value="-5">-5 semitonos</option>
                      <option value="-4">-4 semitonos</option>
                      <option value="-3">-3 semitonos</option>
                      <option value="-2">-2 semitonos</option>
                      <option value="-1">-1 semitonos</option>
                      <option value="0" selected>Tono Original</option>
                      <option value="1">+1 semitonos</option>
                      <option value="2">+2 semitonos</option>
                      <option value="3">+3 semitonos</option>
                      <option value="4">+4 semitonos</option>
                      <option value="5">+5 semitonos</option>
                      <option value="6">+6 semitonos</option>
                    </select>
                  </div>
                ) : (
                  <div class="live-tone-control-group">
                    <span class="live-tone-label">Tono:</span>
                    <span id="musician-active-key" class="badge badge-primary font-mono">
                      Original
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Collapsible Instrument Chord Diagrams Strip (focused on musician's primary instrument) */}
          <div class="live-diagrams-panel" id="live-diagrams-panel" hidden>
            <div class="live-diagrams-toolbar" role="tablist" aria-label="Instrumento para diagramas">
              {hasExplicitPrimary ? (
                <>
                  <button
                    type="button"
                    class="diagram-inst-btn is-active"
                    data-diagram-inst={defaultInstrument}
                  >
                    {primaryMeta.icon} {primaryMeta.label} ★
                  </button>
                  {showSecondaryToggle && secondaryMeta && secondaryInstrument && (
                    <button
                      type="button"
                      class="diagram-inst-btn"
                      data-diagram-inst={secondaryInstrument}
                      title="Cambiar a tu instrumento secundario"
                    >
                      {secondaryMeta.icon} {secondaryMeta.label} 2°
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button type="button" class="diagram-inst-btn" data-diagram-inst="guitar">🎸 Guitarra</button>
                  <button type="button" class="diagram-inst-btn" data-diagram-inst="bass">🎸 Bajo</button>
                  <button type="button" class="diagram-inst-btn" data-diagram-inst="keyboard">🎹 Teclado</button>
                  <button type="button" class="diagram-inst-btn" data-diagram-inst="drums">🥁 Batería</button>
                </>
              )}
            </div>
            <div id="live-diagrams-content" class="live-diagrams-content">
              <p class="text-secondary text-sm">Selecciona una canción para ver los diagramas.</p>
            </div>
          </div>

          {/* Level 3: Multi-Function Instrument Parts Filter Bar (auto-shown only when song has parts) */}
          <div class="live-parts-bar" id="live-parts-bar" hidden></div>

          {/* Playing Song Linear Sequence Bar */}
          <div class="live-flow-bar" id="live-flow-bar" hidden>
            <div class="live-flow-status" id="live-flow-status"></div>
            <div class="live-flow-steps" id="live-flow-steps"></div>
            {isVoiceLeader && (
              <div class="live-flow-nav">
                <button type="button" id="live-prev-section" class="btn btn-outline btn-sm live-flow-nav-btn" title="Sección anterior (RePág)">
                  ◀ Secc
                </button>
                <button type="button" id="live-next-section" class="btn btn-primary btn-sm live-flow-nav-btn" title="Siguiente sección (AvPág)">
                  Secc ▶
                </button>
              </div>
            )}
          </div>

          <div class="card-body live-sheet-body" id="live-chord-sheet-scroll">
            <div id="live-chord-sheet">
              <div class="text-secondary text-center py-12">
                {isVoiceLeader ? (
                  <div>
                    <p>Selecciona una canción del repertorio para comenzar el servicio en vivo.</p>
                    <button
                      type="button"
                      class="btn btn-primary btn-sm mt-4 live-open-setlist-btn"
                    >
                      Abrir Repertorio
                    </button>
                  </div>
                ) : (
                  <p>Esperando a que el Voz Líder seleccione una canción...</p>
                )}
              </div>
            </div>

            {/* Chosen Harmony Transition Bridge Banner (only shown if a musical bridge exists, inside scrollable sheet) */}
            <div id="live-transition-banner" class="live-transition-banner" hidden></div>
          </div>

          {/* Voice Leader Prev/Next Song Bar */}
          {isVoiceLeader && items.length > 0 && (
            <div class="live-nav-bar" role="navigation" aria-label="Navegación de canciones">
              <button type="button" id="live-prev-song" class="btn btn-outline live-nav-btn" disabled>
                ◀ Anterior
              </button>
              <span id="live-song-counter" class="live-song-counter">
                — / {items.length}
              </span>
              <button type="button" id="live-next-song" class="btn btn-primary live-nav-btn">
                Siguiente ▶
              </button>
            </div>
          )}
        </section>

        {/* Mobile-only Room Panel (< 768px; on Tablet/Desktop this is in the top-bar popover) */}
        <aside class="live-meta-sidebar" data-panel="room">
          <div class="card">
            <div class="card-header">
              <h3>Integrantes Conectados</h3>
            </div>
            <div class="card-body">
              <ul class="connected-users-list" id="connected-users">
                <li class="text-secondary text-sm">Conectando al servidor...</li>
              </ul>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3>Control de Sala en Vivo</h3>
            </div>
            <div class="card-body text-sm">
              <p class="text-secondary">
                Todas las pantallas de la banda permanecen sincronizadas.
                {isVoiceLeader ? (
                  <strong class="text-warning block mt-2">
                    Tú controlas la navegación del repertorio, el tono global de la canción y el resaltado de secciones para todos.
                  </strong>
                ) : (
                  <span class="block mt-2">
                    El Voz Líder controla los cambios de canción, el cambio de tono global y las secciones resaltadas.
                  </span>
                )}
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Live Sync & Stage Controls client-side script */}
      <script
        type="application/json"
        id="live-transitions-data"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(liveTransitionsMap) }}
      />
      <script dangerouslySetInnerHTML={{
        __html: `
        document.addEventListener('DOMContentLoaded', () => {
          const grid = document.querySelector('.live-interface-grid');
          const sheetEl = document.getElementById('live-chord-sheet');
          const serviceId = grid.dataset.serviceId;
          const userId = grid.dataset.userId;
          const userName = grid.dataset.userName;

          const ROLE_LABELS = {
            leader: 'líder',
            musician: 'músico',
            projection: 'proyección',
            admin: 'administrador'
          };

          // --- Mobile Panel Tabs ---
          const tabButtons = document.querySelectorAll('.live-tab-btn');
          function setActiveMobilePanel(panelName) {
            grid.dataset.activePanel = panelName;
            tabButtons.forEach((btn) => {
              const isSelected = btn.dataset.liveTab === panelName;
              btn.classList.toggle('is-active', isSelected);
              btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
          }

          tabButtons.forEach((btn) => {
            btn.addEventListener('click', () => setActiveMobilePanel(btn.dataset.liveTab));
          });

          document.querySelectorAll('.live-open-setlist-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (window.innerWidth < 768) {
                setActiveMobilePanel('setlist');
              } else {
                setSetlistOpen(true);
              }
            });
          });

          // --- Tablet / Desktop Collapsible Setlist ---
          const toggleSetlistBtn = document.getElementById('live-toggle-setlist');
          function setSetlistOpen(isOpen) {
            grid.dataset.setlistOpen = isOpen ? 'true' : 'false';
            if (toggleSetlistBtn) {
              toggleSetlistBtn.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
              toggleSetlistBtn.classList.toggle('btn-primary', isOpen);
              toggleSetlistBtn.classList.toggle('btn-outline', !isOpen);
            }
          }
          // Default collapsed on portrait tablets (768-1023px) so chord sheet fills screen immediately
          setSetlistOpen(window.innerWidth >= 1024);

          if (toggleSetlistBtn) {
            toggleSetlistBtn.addEventListener('click', () => {
              const currentlyOpen = grid.dataset.setlistOpen === 'true';
              setSetlistOpen(!currentlyOpen);
            });
          }

          document.getElementById('live-hide-setlist-btn')?.addEventListener('click', () => {
            setSetlistOpen(false);
          });

          // --- Stage Focus Mode (Fullscreen / Distraction-free) ---
          const stageBtn = document.getElementById('live-stage-mode-btn');
          const stageLabel = document.getElementById('live-stage-mode-label');
          let isStageMode = false;

          function applyStageMode(active) {
            isStageMode = active;
            document.body.classList.toggle('live-stage-mode', active);
            if (stageBtn) {
              stageBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
              stageBtn.classList.toggle('btn-primary', active);
              stageBtn.classList.toggle('btn-outline', !active);
            }
            if (stageLabel) {
              stageLabel.textContent = active ? '✕' : '⛶';
            }
            // In stage mode, collapse setlist on tablets so chords get full screen
            if (active && window.innerWidth >= 768 && window.innerWidth < 1280) {
              setSetlistOpen(false);
            }
          }

          if (stageBtn) {
            stageBtn.addEventListener('click', async () => {
              const next = !isStageMode;
              applyStageMode(next);
              try {
                if (next && document.documentElement.requestFullscreen && !document.fullscreenElement) {
                  await document.documentElement.requestFullscreen();
                } else if (!next && document.fullscreenElement && document.exitFullscreen) {
                  await document.exitFullscreen();
                }
              } catch (_) {
                // Fullscreen API optional (e.g. iOS Safari uses CSS stage mode smoothly)
              }
            });
          }

          document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement && isStageMode) {
              // Keep CSS stage mode if user didn't click exit, or sync? Syncing feels natural on Esc
              applyStageMode(false);
            }
          });

          // --- Font Size Zoom (persisted at user level) ---
          const MIN_SCALE = 0.8;
          const MAX_SCALE = 1.7;
          const STEP_SCALE = 0.1;

          let fontScale = parseFloat(grid.dataset.prefFontScale || '1');
          if (Number.isNaN(fontScale) || fontScale < MIN_SCALE || fontScale > MAX_SCALE) fontScale = 1;

          const fontResetBtn = document.getElementById('live-font-reset');
          function applyFontScale(scale, persist = true) {
            fontScale = Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)) * 10) / 10;
            sheetEl.style.setProperty('--live-font-scale', String(fontScale));
            if (fontResetBtn) fontResetBtn.textContent = Math.round(fontScale * 100) + '%';
            if (persist) window.saveUserPreferences?.({ live_font_scale: fontScale });
          }
          applyFontScale(fontScale, false);

          document.getElementById('live-font-dec')?.addEventListener('click', () => applyFontScale(fontScale - STEP_SCALE, true));
          document.getElementById('live-font-inc')?.addEventListener('click', () => applyFontScale(fontScale + STEP_SCALE, true));
          fontResetBtn?.addEventListener('click', () => applyFontScale(1, true));

          // --- Independent Chord Size Zoom (persisted at user level) ---
          const MIN_CHORD = 0.7;
          const MAX_CHORD = 2.0;
          let chordScale = parseFloat(grid.dataset.prefChordScale || '1');
          if (Number.isNaN(chordScale) || chordScale < MIN_CHORD || chordScale > MAX_CHORD) chordScale = 1;

          const chordResetBtn = document.getElementById('live-chord-reset');
          function applyChordScale(scale, persist = true) {
            chordScale = Math.round(Math.min(MAX_CHORD, Math.max(MIN_CHORD, scale)) * 10) / 10;
            sheetEl.style.setProperty('--live-chord-scale', String(chordScale));
            if (chordResetBtn) chordResetBtn.textContent = Math.round(chordScale * 100) + '%';
            if (persist) window.saveUserPreferences?.({ live_chord_scale: chordScale });
          }
          applyChordScale(chordScale, false);

          document.getElementById('live-chord-dec')?.addEventListener('click', () => applyChordScale(chordScale - STEP_SCALE, true));
          document.getElementById('live-chord-inc')?.addEventListener('click', () => applyChordScale(chordScale + STEP_SCALE, true));
          chordResetBtn?.addEventListener('click', () => applyChordScale(1, true));

          // --- 2-Column Chord Sheet Toggle (persisted at user level) ---
          const colsBtn = document.getElementById('live-cols-toggle');
          let isTwoCols = grid.dataset.prefTwoCols === '1';
          function applyTwoCols(enabled, persist = true) {
            isTwoCols = enabled;
            sheetEl.classList.toggle('is-two-col', enabled);
            if (colsBtn) {
              colsBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              colsBtn.classList.toggle('is-active', enabled);
            }
            if (persist) window.saveUserPreferences?.({ live_two_cols: enabled ? 1 : 0 });
          }
          applyTwoCols(isTwoCols, false);
          colsBtn?.addEventListener('click', () => applyTwoCols(!isTwoCols, true));

          // --- Local Role-Based Views: Solo Letra, Nashville Numbers, Local Capo (persisted at user level) ---
          const hideChordsBtn = document.getElementById('live-hide-chords-btn');
          const nashvilleBtn = document.getElementById('live-nashville-btn');
          const capoSelect = document.getElementById('live-capo-select');

          let hideChords = grid.dataset.prefHideChords === '1';
          let useNashville = grid.dataset.prefNashville === '1';
          let localCapo = parseInt(grid.dataset.prefCapo || '0', 10);
          if (Number.isNaN(localCapo) || localCapo < 0 || localCapo > 9) localCapo = 0;

          function updateSongMetaBadges() {
            const metaEl = document.getElementById('current-song-meta');
            if (!metaEl || !lastOriginalKey) return;
            let html = \`<span class="badge badge-outline font-mono">Original: \${lastOriginalKey}</span>\`;
            if (localCapo > 0 && !useNashville && !hideChords) {
              html += \` <span class="badge badge-warning badge-sm">Capo \${localCapo}</span>\`;
            }
            if (useNashville && !hideChords) {
              html += \` <span class="badge badge-info badge-sm">Nashville</span>\`;
            }
            if (hideChords) {
              html += \` <span class="badge badge-secondary badge-sm">Solo Letra</span>\`;
            }
            metaEl.innerHTML = html;
          }

          function applyHideChords(enabled, persist = true) {
            hideChords = enabled;
            sheetEl.classList.toggle('hide-chords', enabled);
            if (hideChordsBtn) {
              hideChordsBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              hideChordsBtn.classList.toggle('is-active', enabled);
            }
            if (persist) window.saveUserPreferences?.({ live_hide_chords: enabled ? 1 : 0 });
            updateSongMetaBadges();
          }

          function applyNashville(enabled, shouldRender, persist = true) {
            useNashville = enabled;
            if (nashvilleBtn) {
              nashvilleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              nashvilleBtn.classList.toggle('is-active', enabled);
            }
            if (persist) window.saveUserPreferences?.({ live_nashville: enabled ? 1 : 0 });
            updateSongMetaBadges();
            if (shouldRender && activeChordPro) renderActiveSong();
          }

          function applyLocalCapo(capoVal, shouldRender, persist = true) {
            localCapo = Math.max(0, Math.min(9, parseInt(String(capoVal), 10) || 0));
            if (capoSelect) {
              capoSelect.value = String(localCapo);
              capoSelect.classList.toggle('is-active', localCapo > 0);
            }
            if (persist) window.saveUserPreferences?.({ live_capo: localCapo });
            updateSongMetaBadges();
            if (shouldRender && activeChordPro) renderActiveSong();
          }

          let lastOriginalKey = '';
          applyHideChords(hideChords, false);
          applyNashville(useNashville, false, false);
          applyLocalCapo(localCapo, false, false);

          hideChordsBtn?.addEventListener('click', () => applyHideChords(!hideChords, true));
          nashvilleBtn?.addEventListener('click', () => applyNashville(!useNashville, true, true));
          capoSelect?.addEventListener('change', (e) => applyLocalCapo(e.target.value, true, true));

          // --- Instrument Chord Diagrams Panel ---
          const diagramsToggleBtn = document.getElementById('live-diagrams-toggle');
          const diagramsPanel = document.getElementById('live-diagrams-panel');
          const diagramsContent = document.getElementById('live-diagrams-content');
          const diagramInstButtons = document.querySelectorAll('.diagram-inst-btn');

          let diagramsOpen = false;
          let activeDiagramInst = grid.dataset.defaultInstrument || 'guitar';
          let drumPulseTimer = null;
          let drumPulseRunning = false;

          function stopDrumPulse() {
            clearInterval(drumPulseTimer);
            drumPulseTimer = null;
            drumPulseRunning = false;
            const btn = document.getElementById('drum-pulse-toggle');
            if (btn) {
              btn.textContent = '▶ Pulso';
              btn.setAttribute('aria-pressed', 'false');
              btn.classList.remove('btn-primary');
              btn.classList.add('btn-outline');
            }
            document.querySelectorAll('.drum-pulse-dot').forEach((d) => d.classList.remove('is-flashing'));
          }

          function selectDrumSectionCard(sectionIndex) {
            const card = document.querySelector(\`.drum-section-card[data-drum-section-index="\${sectionIndex}"]\`);
            if (!card) return;
            document.querySelectorAll('.drum-section-card').forEach((c) => c.classList.remove('is-selected'));
            card.classList.add('is-selected');
            const grooveId = card.dataset.drumGrooveId;
            if (grooveId) {
              document.querySelectorAll('.drum-groove-panel').forEach((p) => {
                p.classList.toggle('is-active', p.dataset.groovePanel === grooveId);
              });
            }
          }

          function initDrumsInteractions() {
            stopDrumPulse();
            const roadmap = document.querySelector('#live-diagrams-content .drums-roadmap');
            if (!roadmap) return;

            roadmap.querySelectorAll('.drum-section-card').forEach((card) => {
              card.addEventListener('click', () => {
                selectDrumSectionCard(card.dataset.drumSectionIndex);
              });
            });

            if (currentSectionIndex !== null) {
              selectDrumSectionCard(currentSectionIndex);
            }

            const pulseBtn = document.getElementById('drum-pulse-toggle');
            const bpm = parseInt(roadmap.dataset.drumBpm || '0', 10);
            const beats = parseInt(roadmap.dataset.drumBeats || '4', 10) || 4;
            const dots = Array.from(roadmap.querySelectorAll('.drum-pulse-dot'));

            if (pulseBtn && bpm > 0 && dots.length > 0) {
              pulseBtn.addEventListener('click', () => {
                if (drumPulseRunning) {
                  stopDrumPulse();
                  return;
                }
                drumPulseRunning = true;
                pulseBtn.textContent = '⏹ Pulso';
                pulseBtn.setAttribute('aria-pressed', 'true');
                pulseBtn.classList.remove('btn-outline');
                pulseBtn.classList.add('btn-primary');

                let beatIdx = 0;
                const tick = () => {
                  dots.forEach((d, i) => d.classList.toggle('is-flashing', i === beatIdx));
                  beatIdx = (beatIdx + 1) % beats;
                };
                tick();
                drumPulseTimer = setInterval(tick, Math.round(60000 / bpm));
              });
            }
          }

          function setDiagramInstrument(inst, shouldFetch) {
            stopDrumPulse();
            activeDiagramInst = inst;
            diagramInstButtons.forEach((b) => {
              const active = b.dataset.diagramInst === inst;
              b.classList.toggle('is-active', active);
              b.setAttribute('aria-selected', active ? 'true' : 'false');
            });
            if (shouldFetch && activeChordPro) {
              if (diagramsOpen) renderActiveDiagrams();
              renderActiveSong();
            }
          }
          setDiagramInstrument(activeDiagramInst, false);

          function renderActiveDiagrams() {
            if (!diagramsOpen || !activeChordPro || !diagramsContent) return;
            const diagramTranspose =
              activeDiagramInst === 'guitar'
                ? activeTransposeOffset - localCapo
                : activeTransposeOffset;

            fetch('/songs/diagrams', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body:
                'chordproContent=' + encodeURIComponent(activeChordPro) +
                '&transpose=' + diagramTranspose +
                '&instrument=' + encodeURIComponent(activeDiagramInst) +
                (activeSongFlow ? '&flow=' + encodeURIComponent(activeSongFlow) : '')
            })
            .then(res => res.text())
            .then(html => {
              diagramsContent.innerHTML = html;
              if (activeDiagramInst === 'drums') {
                initDrumsInteractions();
              }
            });
          }

          diagramsToggleBtn?.addEventListener('click', () => {
            diagramsOpen = !diagramsOpen;
            if (diagramsPanel) diagramsPanel.hidden = !diagramsOpen;
            diagramsToggleBtn.setAttribute('aria-pressed', diagramsOpen ? 'true' : 'false');
            diagramsToggleBtn.classList.toggle('is-active', diagramsOpen);
            if (!diagramsOpen) {
              stopDrumPulse();
            } else if (activeChordPro) {
              renderActiveDiagrams();
            }
          });

          diagramInstButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
              setDiagramInstrument(btn.dataset.diagramInst, true);
            });
          });

          // --- Screen Wake Lock API (keeps tablet/phone awake on music stand) ---
          const wakeLockPill = document.getElementById('live-wakelock-pill');
          let wakeLockSentinel = null;

          async function requestWakeLock() {
            if (!('wakeLock' in navigator)) return;
            try {
              wakeLockSentinel = await navigator.wakeLock.request('screen');
              if (wakeLockPill) wakeLockPill.hidden = false;
              wakeLockSentinel.addEventListener('release', () => {
                if (wakeLockPill) wakeLockPill.hidden = true;
              });
            } catch (_) {
              if (wakeLockPill) wakeLockPill.hidden = true;
            }
          }

          requestWakeLock();
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              requestWakeLock();
            }
          });

          // --- Leader Prev / Next Song Navigation ---
          const setlistOrder = Array.from(document.querySelectorAll('.live-item-row[data-item-id]'))
            .map((el) => parseInt(el.dataset.itemId, 10))
            .filter((n) => !Number.isNaN(n));
          const prevBtn = document.getElementById('live-prev-song');
          const nextBtn = document.getElementById('live-next-song');
          const songCounter = document.getElementById('live-song-counter');
          let activeItemId = null;

          function updateNavButtons() {
            if (!prevBtn || !nextBtn || setlistOrder.length === 0) return;
            const idx = activeItemId !== null ? setlistOrder.indexOf(activeItemId) : -1;
            if (idx === -1) {
              prevBtn.disabled = true;
              nextBtn.disabled = false;
              if (songCounter) songCounter.textContent = '— / ' + setlistOrder.length;
            } else {
              prevBtn.disabled = idx <= 0;
              nextBtn.disabled = idx >= setlistOrder.length - 1;
              if (songCounter) songCounter.textContent = (idx + 1) + ' / ' + setlistOrder.length;
            }
          }
          updateNavButtons();

          // --- WebSocket with Automatic Reconnect ---
          const wsDot = document.getElementById('live-ws-dot');
          const wsText = document.getElementById('live-ws-text');
          const wsScheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          const wsUrl = wsScheme + '//' + window.location.host + '/ws';

          let socket = null;
          let reconnectAttempts = 0;
          let reconnectTimer = null;
          let isSessionEnded = false;

          function sendWs(payload) {
            if (socket && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify(payload));
            }
          }

          const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
          const SCALE_FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

          function getNoteIndex(note) {
            const clean = note.trim().replace(/m$/, '');
            let idx = SCALE.indexOf(clean);
            if (idx !== -1) return idx;
            return SCALE_FLATS.indexOf(clean);
          }

          let currentRole = 'musician';
          let activeSongId = null;
          let activeSongFlow = '';
          let activeSongParts = [];
          let activePartFilter = 'auto'; // 'auto' | 'all' | 'none' | role_name
          let activeSongKey = '';
          let activeChordPro = '';
          let activeTransposeOffset = 0;
          let currentSectionIndex = null;

          const primaryRoleName = grid.dataset.primaryRole || '';
          const secondaryRoleName = grid.dataset.secondaryRole || '';
          const partsBarEl = document.getElementById('live-parts-bar');

          function computeSemitoneDiff(fromKey, toKey) {
            if (!fromKey || !toKey) return null;
            const a = getNoteIndex(fromKey);
            const b = getNoteIndex(toKey);
            if (a === -1 || b === -1) return null;
            let diff = b - a;
            while (diff < -5) diff += 12;
            while (diff > 6) diff -= 12;
            return diff;
          }

          function getVisibleParts() {
            if (!activeSongParts.length || activePartFilter === 'none') return [];
            if (activePartFilter === 'all') return activeSongParts;
            if (activePartFilter === 'auto') {
              const mine = activeSongParts.filter(
                (p) => p.role_name === primaryRoleName || p.role_name === secondaryRoleName
              );
              return mine.length > 0 ? mine : activeSongParts;
            }
            return activeSongParts.filter((p) => p.role_name === activePartFilter);
          }

          function renderPartsBar() {
            if (!partsBarEl) return;
            if (!activeSongParts.length) {
              partsBarEl.hidden = true;
              partsBarEl.innerHTML = '';
              return;
            }
            partsBarEl.hidden = false;
            const uniqueRoles = [];
            const seen = new Set();
            activeSongParts.forEach((p) => {
              if (!seen.has(p.role_name)) {
                seen.add(p.role_name);
                uniqueRoles.push({ name: p.role_name, label: p.role_label || p.role_name });
              }
            });

            const buttons = [
              { id: 'auto', label: '✨ Mi Parte' },
              ...uniqueRoles.map((r) => ({ id: r.name, label: r.label })),
              { id: 'all', label: 'Todas (' + activeSongParts.length + ')' },
              { id: 'none', label: 'Ocultar' }
            ];

            partsBarEl.innerHTML =
              '<span class="live-parts-title">Partes:</span>' +
              buttons
                .map(
                  (b) =>
                    \`<button type="button" class="diagram-inst-btn \${activePartFilter === b.id ? 'is-active' : ''}" data-part-filter="\${b.id}">\${b.label}</button>\`
                )
                .join('');

            partsBarEl.querySelectorAll('[data-part-filter]').forEach((btn) => {
              btn.addEventListener('click', () => {
                activePartFilter = btn.dataset.partFilter;
                renderPartsBar();
                injectInstrumentPartsIntoSheet();
              });
            });
          }

          function buildPartCardHTML(part) {
            const diff = computeSemitoneDiff(part.reference_key, activeSongKey);
            let shiftBadge = '';
            if (part.reference_key && diff !== null) {
              if (diff === 0) {
                shiftBadge = \`<span class="badge badge-outline badge-sm font-mono">Tono \${part.reference_key}</span>\`;
              } else {
                const sign = diff > 0 ? '+' : '';
                shiftBadge = \`<span class="badge badge-warning badge-sm font-mono">Escrito en \${part.reference_key} · \${sign}\${diff} trastes</span>\`;
              }
            }
            const bodyHtml =
              part.part_type === 'tab'
                ? \`<pre class="part-tab-pre">\${part.content}</pre>\`
                : \`<div class="part-text">\${part.content}</div>\`;

            return \`
              <div class="live-instrument-part-overlay">
                <div class="live-part-header">
                  <span class="badge badge-primary badge-sm">\${part.role_label || part.role_name}</span>
                  <strong>\${part.part_label}</strong>
                  \${shiftBadge}
                </div>
                \${bodyHtml}
              </div>
            \`;
          }

          function injectInstrumentPartsIntoSheet() {
            sheetEl.querySelectorAll('.live-instrument-part-overlay').forEach((el) => el.remove());
            const visible = getVisibleParts();
            if (!visible.length) return;

            const viewRoot = sheetEl.querySelector('.chordpro-musician-view');
            if (!viewRoot) return;

            const sections = Array.from(sheetEl.querySelectorAll('.section'));
            const songHeader = viewRoot.querySelector('.song-header');

            visible.forEach((part) => {
              const wrapper = document.createElement('div');
              wrapper.innerHTML = buildPartCardHTML(part).trim();
              const card = wrapper.firstElementChild;
              if (!card) return;

              if (part.section_label) {
                const targetLabel = part.section_label.trim().toLowerCase();
                const matchingSec = sections.find((sec) => {
                  const lbl = sec.querySelector('.section-label')?.textContent?.trim().toLowerCase() || '';
                  return lbl === targetLabel;
                });
                if (matchingSec) {
                  const body = matchingSec.querySelector('.section-body');
                  if (body) {
                    body.prepend(card);
                    return;
                  }
                }
              }

              if (songHeader) {
                songHeader.insertAdjacentElement('afterend', card);
              } else {
                viewRoot.prepend(card);
              }
            });
          }

          function fetchSongInstrumentParts(songId) {
            if (!songId) {
              activeSongParts = [];
              renderPartsBar();
              return;
            }
            fetch('/songs/' + songId + '/parts.json')
              .then((res) => res.json())
              .then((payload) => {
                activeSongParts = Array.isArray(payload.parts) ? payload.parts : [];
                renderPartsBar();
                injectInstrumentPartsIntoSheet();
              })
              .catch(() => {
                activeSongParts = [];
                renderPartsBar();
              });
          }

          function updateTransposeDropdownOptions(originalKey, currentTranspose) {
            const select = document.getElementById('live-global-transpose-select');
            if (!select) return;

            const selectedValue = currentTranspose !== undefined ? String(currentTranspose) : (select.value || '0');
            select.innerHTML = '';

            const isMinor = originalKey ? originalKey.endsWith('m') : false;
            const root = isMinor ? originalKey.slice(0, -1) : (originalKey || '');
            const originalIdx = getNoteIndex(root);
            const semitoneOffsets = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];

            semitoneOffsets.forEach((offset) => {
              const opt = document.createElement('option');
              opt.value = offset;

              let label = '';
              if (originalIdx === -1 || !originalKey) {
                label = (offset >= 0 ? '+' : '') + offset + ' semitonos';
              } else {
                const targetIdx = (originalIdx + offset + 120) % 12;
                const useFlats = [1, 3, 5, 6, 8, 10].includes(targetIdx);
                const noteName = useFlats ? SCALE_FLATS[targetIdx] : SCALE[targetIdx];
                const keyName = noteName + (isMinor ? 'm' : '');

                if (offset === 0) {
                  label = keyName + ' (Original)';
                } else {
                  const sign = offset > 0 ? '+' : '';
                  label = keyName + ' (' + sign + offset + ')';
                }
              }

              opt.textContent = label;
              if (String(offset) === selectedValue) {
                opt.selected = true;
              }
              select.appendChild(opt);
            });
          }

          function renderActiveSong(scrollToTop = false) {
            if (!activeChordPro) return;

            const effectiveTranspose = useNashville
              ? activeTransposeOffset
              : activeTransposeOffset - localCapo;

            const cueInstrument = hideChords ? 'vocals' : activeDiagramInst;
            const showAll = currentRole === 'leader' || currentRole === 'admin';

            fetch('/songs/preview', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body:
                'chordproContent=' + encodeURIComponent(activeChordPro) +
                '&transpose=' + effectiveTranspose +
                (useNashville ? '&nashville=1' : '') +
                '&instrument=' + encodeURIComponent(cueInstrument) +
                (showAll ? '&showAllCues=1' : '') +
                (activeSongFlow ? '&flow=' + encodeURIComponent(activeSongFlow) : '')
            })
            .then(res => res.text())
            .then(html => {
              sheetEl.innerHTML = html;

              if (currentRole === 'leader' || currentRole === 'admin') {
                document.querySelectorAll('#live-chord-sheet .section').forEach((sec) => {
                  sec.classList.add('is-leader-clickable');
                  sec.addEventListener('click', () => {
                    const idx = sec.dataset.sectionIndex;
                    sendWs({
                      type: 'section_focus',
                      sectionIndex: parseInt(idx, 10)
                    });
                  });
                });
              }

              if (currentSectionIndex !== null) {
                applySectionHighlight(currentSectionIndex);
              } else if (scrollToTop) {
                sheetEl.scrollTop = 0;
                const sheetScrollEl = document.getElementById('live-chord-sheet-scroll');
                if (sheetScrollEl) sheetScrollEl.scrollTop = 0;
                if (window.scrollY > 0) {
                  const sheetCard = document.querySelector('.live-chord-sheet-container');
                  if (sheetCard && window.innerWidth < 768) {
                    sheetCard.scrollIntoView({ behavior: 'auto', block: 'start' });
                  } else {
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }
                }
              }

              if (diagramsOpen) {
                renderActiveDiagrams();
              }
              injectInstrumentPartsIntoSheet();
              buildFlowBar();
            });
          }

          // --- Playing Song Linear Sequence Bar ---
          const flowBarEl = document.getElementById('live-flow-bar');
          const flowStatusEl = document.getElementById('live-flow-status');
          const flowStepsEl = document.getElementById('live-flow-steps');
          const prevSecBtn = document.getElementById('live-prev-section');
          const nextSecBtn = document.getElementById('live-next-section');
          let playableSections = [];

          function buildFlowBar() {
            if (!flowBarEl || !flowStepsEl) return;
            const secs = Array.from(sheetEl.querySelectorAll('.section'));
            playableSections = secs
              .map((el) => ({
                index: parseInt(el.dataset.sectionIndex || '0', 10),
                label: el.querySelector('.section-label')?.textContent?.trim() || '',
                hasContent: el.querySelectorAll('.line-lyric-with-chords, .line-lyric-plain').length > 0
              }))
              .filter((s) => s.label || s.hasContent);

            if (playableSections.length <= 1) {
              flowBarEl.hidden = true;
              return;
            }

            flowBarEl.hidden = false;
            const isLeader = currentRole === 'leader' || currentRole === 'admin';
            flowStepsEl.innerHTML = playableSections
              .map((s, i) => {
                const name = s.label || 'Sección ' + (i + 1);
                return \`<button type="button" class="flow-step-pill" data-flow-sec="\${s.index}" \${isLeader ? '' : 'disabled'}>\${i + 1}. \${name}</button>\`;
              })
              .join('');

            if (isLeader) {
              flowStepsEl.querySelectorAll('[data-flow-sec]').forEach((btn) => {
                btn.addEventListener('click', () => {
                  sendWs({
                    type: 'section_focus',
                    sectionIndex: parseInt(btn.dataset.flowSec, 10)
                  });
                });
              });
            }

            updateFlowBarHighlight(currentSectionIndex);
          }

          function updateFlowBarHighlight(sectionIndex) {
            if (!flowBarEl || flowBarEl.hidden) return;
            const pos = playableSections.findIndex((s) => s.index === sectionIndex);
            flowStepsEl?.querySelectorAll('.flow-step-pill').forEach((btn, i) => {
              btn.classList.toggle('is-active', i === pos);
              if (i === pos && flowStepsEl) {
                const targetLeft = btn.offsetLeft - (flowStepsEl.clientWidth - btn.offsetWidth) / 2;
                flowStepsEl.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
              }
            });

            if (flowStatusEl) {
              if (pos === -1) {
                const firstLabel = playableSections[0]?.label || 'Sección 1';
                flowStatusEl.innerHTML = \`<span class="text-secondary">Inicio:</span> <strong>\${firstLabel}</strong>\`;
              } else {
                const currLabel = playableSections[pos]?.label || 'Sección ' + (pos + 1);
                const nextLabel = playableSections[pos + 1]?.label || 'Fin';
                flowStatusEl.innerHTML = \`<span class="flow-now">▶ \${currLabel}</span> <span class="flow-next">· Sig: \${nextLabel}</span>\`;
              }
            }

            if (prevSecBtn) prevSecBtn.disabled = pos <= 0;
            if (nextSecBtn) nextSecBtn.disabled = pos >= playableSections.length - 1;
          }

          function stepSection(delta) {
            if ((currentRole !== 'leader' && currentRole !== 'admin') || !playableSections.length) return;
            const pos = playableSections.findIndex((s) => s.index === currentSectionIndex);
            let targetPos = pos === -1 ? (delta > 0 ? 0 : playableSections.length - 1) : pos + delta;
            targetPos = Math.max(0, Math.min(playableSections.length - 1, targetPos));
            sendWs({
              type: 'section_focus',
              sectionIndex: playableSections[targetPos].index
            });
          }

          prevSecBtn?.addEventListener('click', () => stepSection(-1));
          nextSecBtn?.addEventListener('click', () => stepSection(1));

          // Bluetooth foot-pedal / keyboard support for Voice Leader
          document.addEventListener('keydown', (e) => {
            if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
            if (e.key === 'PageDown') {
              e.preventDefault();
              stepSection(1);
            } else if (e.key === 'PageUp') {
              e.preventDefault();
              stepSection(-1);
            }
          });

          function applySectionHighlight(sectionIndex) {
            document.querySelectorAll('#live-chord-sheet .section').forEach(sec => {
              sec.classList.remove('focused');
            });

            const targetSec = document.querySelector(\`#live-chord-sheet .section[data-section-index="\${sectionIndex}"]\`);
            if (targetSec) {
              targetSec.classList.add('focused');
              targetSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            if (activeDiagramInst === 'drums' && diagramsOpen) {
              selectDrumSectionCard(sectionIndex);
            }
            updateFlowBarHighlight(sectionIndex);
          }

          function navigateToItem(itemId) {
            if (currentRole !== 'leader' && currentRole !== 'admin') return;
            sendWs({ type: 'navigate', setlistItemId: parseInt(itemId, 10) });
            if (window.innerWidth < 768) {
              setActiveMobilePanel('sheet');
            } else if (window.innerWidth < 1024) {
              setSetlistOpen(false);
            }
          }

          prevBtn?.addEventListener('click', () => {
            const idx = setlistOrder.indexOf(activeItemId);
            if (idx > 0) navigateToItem(setlistOrder[idx - 1]);
          });

          nextBtn?.addEventListener('click', () => {
            const idx = activeItemId !== null ? setlistOrder.indexOf(activeItemId) : -1;
            if (idx === -1 && setlistOrder.length > 0) {
              navigateToItem(setlistOrder[0]);
            } else if (idx >= 0 && idx < setlistOrder.length - 1) {
              navigateToItem(setlistOrder[idx + 1]);
            }
          });

          document.querySelectorAll('.live-item-trigger[data-item-id]').forEach(btn => {
            btn.addEventListener('click', () => navigateToItem(btn.dataset.itemId));
          });

          const globalTransposeSelect = document.getElementById('live-global-transpose-select');
          if (globalTransposeSelect) {
            globalTransposeSelect.addEventListener('change', (e) => {
              sendWs({
                type: 'transpose',
                transpose: parseInt(e.target.value, 10)
              });
            });
          }

          function renderConnectedUsers(users) {
            const countEl = document.getElementById('live-users-count');
            if (countEl) countEl.textContent = String(users.length);

            const html = users.map(u => \`
              <li class="flex items-center gap-2 py-1">
                <span class="user-status-dot green"></span>
                <span class="font-medium">\${u.name}</span>
                <span class="text-secondary text-xs">\${ROLE_LABELS[u.role] || u.role}</span>
              </li>
            \`).join('');

            const mobileList = document.getElementById('connected-users');
            const popoverList = document.getElementById('connected-users-popover');
            if (mobileList) mobileList.innerHTML = html;
            if (popoverList) popoverList.innerHTML = html;
          }

          function setWsStatus(state, text) {
            if (wsDot) {
              wsDot.classList.remove('green', 'amber', 'animate-pulse');
              if (state === 'open') wsDot.classList.add('green');
              else if (state === 'reconnecting') wsDot.classList.add('amber', 'animate-pulse');
            }
            if (wsText) wsText.textContent = text;
          }

          function connectWebSocket() {
            if (isSessionEnded) return;
            socket = new WebSocket(wsUrl);

            socket.addEventListener('open', () => {
              reconnectAttempts = 0;
              setWsStatus('open', 'En Vivo');
              sendWs({
                type: 'join',
                serviceId: parseInt(serviceId, 10),
                userId: parseInt(userId, 10),
                userName: userName,
                role: 'musician'
              });
            });

            socket.addEventListener('close', () => {
              if (isSessionEnded) return;
              reconnectAttempts += 1;
              const delay = Math.min(10000, 1000 * Math.pow(2, reconnectAttempts - 1));
              setWsStatus('reconnecting', 'Reconectando...');
              clearTimeout(reconnectTimer);
              reconnectTimer = setTimeout(connectWebSocket, delay);
            });

            socket.addEventListener('error', () => {
              try { socket.close(); } catch (_) {}
            });

            socket.addEventListener('message', (event) => {
              const data = JSON.parse(event.data);

              if (data.type === 'joined') {
                currentRole = data.role;
              }
              else if (data.type === 'connected_users') {
                renderConnectedUsers(data.users || []);
              }
              else if (data.type === 'song_changed') {
                const isNewSong = activeItemId !== data.setlistItemId;
                activeItemId = data.setlistItemId;
                updateNavButtons();

                document.querySelectorAll('.live-item-row').forEach(row => {
                  row.classList.remove('active');
                });
                const activeRow = document.getElementById('live-item-' + data.setlistItemId);
                if (activeRow) activeRow.classList.add('active');

                const activeRowKeyBadge = document.getElementById('live-item-key-' + data.setlistItemId);
                if (activeRowKeyBadge) {
                  activeRowKeyBadge.textContent = data.key;
                }

                document.getElementById('current-song-title').textContent = data.songTitle;
                lastOriginalKey = data.originalKey || data.key || '';
                updateSongMetaBadges();

                activeTransposeOffset = data.transpose || 0;

                const isLeaderControl = document.getElementById('live-global-transpose-select');
                if (isLeaderControl) {
                  updateTransposeDropdownOptions(data.originalKey || data.key, activeTransposeOffset);
                } else {
                  const activeKeyBadge = document.getElementById('musician-active-key');
                  if (activeKeyBadge) {
                    activeKeyBadge.textContent = data.key;
                  }
                }

                activeChordPro = data.chordpro;
                activeSongFlow = data.flow || '';
                activeSongKey = data.key || data.originalKey || '';
                const headerKeyPill = document.getElementById('live-header-key-pill');
                if (headerKeyPill) {
                  if (activeSongKey) {
                    headerKeyPill.textContent = activeSongKey;
                    headerKeyPill.hidden = false;
                  } else {
                    headerKeyPill.hidden = true;
                  }
                }
                currentSectionIndex = typeof data.currentSectionIndex === 'number' ? data.currentSectionIndex : null;
                renderActiveSong(isNewSong);
                renderLiveTransitionBanner(data.songId);
                if (data.songId && data.songId !== activeSongId) {
                  activeSongId = data.songId;
                  fetchSongInstrumentParts(activeSongId);
                } else {
                  injectInstrumentPartsIntoSheet();
                }
              }
              else if (data.type === 'section_focused') {
                currentSectionIndex = data.sectionIndex;
                applySectionHighlight(data.sectionIndex);
              }
              else if (data.type === 'session_ended') {
                isSessionEnded = true;
                alert('La sesión en vivo ha sido finalizada por el Voz Líder.');
                window.location.href = '/services/' + serviceId;
              }
            });
          }

          // Collapsible minimalist controls & session drawer
          const liveControlsBtn = document.getElementById('live-controls-toggle');
          const liveControlsDrawer = document.getElementById('live-stage-controls');
          if (liveControlsBtn && liveControlsDrawer) {
            liveControlsBtn.addEventListener('click', () => {
              const willOpen = liveControlsDrawer.hidden;
              liveControlsDrawer.hidden = !willOpen;
              liveControlsBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
              liveControlsBtn.classList.toggle('btn-primary', willOpen);
              liveControlsBtn.classList.toggle('btn-outline', !willOpen);
            });
          }

          const liveSessionMoreBtn = document.getElementById('live-session-more-btn');
          const liveSessionDrawer = document.getElementById('live-session-drawer');
          if (liveSessionMoreBtn && liveSessionDrawer) {
            liveSessionMoreBtn.addEventListener('click', () => {
              const willOpen = liveSessionDrawer.hidden;
              liveSessionDrawer.hidden = !willOpen;
              liveSessionMoreBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
              liveSessionMoreBtn.classList.toggle('btn-primary', willOpen);
              liveSessionMoreBtn.classList.toggle('btn-outline', !willOpen);
            });
          }

          function renderLiveTransitionBanner(songId) {
            const banner = document.getElementById('live-transition-banner');
            const dataEl = document.getElementById('live-transitions-data');
            if (!banner || !dataEl) return;
            let map = {};
            try { map = JSON.parse(dataEl.textContent || '{}'); } catch (_) {}
            const tr = map[String(songId)];
            if (!tr || tr.engineId === 'none') {
              banner.hidden = true;
              banner.innerHTML = '';
              banner.classList.remove('is-none');
              return;
            }
            banner.classList.remove('is-none');
            const chordsHtml = (tr.chords || []).map((ch, idx, arr) => {
              const cls = idx === 0 ? 'is-start' : idx === arr.length - 1 ? 'is-end' : 'is-bridge';
              const arrow = idx < arr.length - 1 ? '<span class="harmony-arrow">→</span>' : '';
              return '<span class="harmony-chord-pill ' + cls + '">' + ch + '</span>' + arrow;
            }).join('');
            const tempoHtml = tr.tempoCue
              ? '<div class="harmony-tempo-cue">⏱ ' + tr.tempoCue + '</div>'
              : '';
            const svgHtml = tr.tonnetzSvg
              ? '<div class="harmony-tonnetz-wrap">' + tr.tonnetzSvg + '</div>'
              : '';
            banner.innerHTML =
              '<div class="live-transition-header">' +
                '<div class="live-transition-title">🎹 Puente hacia: <strong>' + tr.nextTitle + '</strong> <span class="badge badge-primary badge-sm">' + tr.nextKey + '</span></div>' +
                '<span class="live-transition-engine">' + tr.icon + ' ' + tr.engineName + '</span>' +
              '</div>' +
              '<div class="harmony-chord-strip live-transition-chords">' + chordsHtml + '</div>' +
              tempoHtml +
              svgHtml +
              '<p class="live-transition-desc">' + tr.explanation + '</p>';
            banner.hidden = false;
          }

          connectWebSocket();
        });
        `
      }} />
    </Layout>
  );
});

export default live;
