import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getServiceWithDetailsById } from "../models/service.ts";
import { getVoiceLeaderOfBand } from "../models/band.ts";
import { getOrCreateSetlist, getSetlistItems, resolveEffectiveKey } from "../models/setlist.ts";
import type { User } from "../models/user.ts";

const live = new Hono();

live.use("*", requireAuth);

live.get("/services/:id/live", (c) => {
  const id = Number(c.req.param("id"));
  const service = getServiceWithDetailsById(id);
  if (!service) return c.redirect("/services");

  const user = c.get("user") as User;
  const setlist = getOrCreateSetlist(id, user.id);
  const items = getSetlistItems(setlist.id);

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
      <div class="live-top-bar mb-4">
        <div class="live-top-left">
          <a href={`/services/${id}/setlist`} class="btn btn-outline btn-sm">← Repertorio</a>
          {isRehearsal && (
            <span class="badge badge-info">🎸 Modo Ensayo</span>
          )}
          <button
            type="button"
            id="live-toggle-setlist"
            class="btn btn-outline btn-sm live-tablet-only"
            aria-pressed="true"
            title="Mostrar u ocultar lista de canciones"
          >
            📋 Repertorio ({items.length})
          </button>
        </div>

        <div class="live-top-right">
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

          <div class="live-status-pill" id="live-ws-status" role="status" aria-live="polite">
            <span class="user-status-dot" id="live-ws-dot"></span>
            <span id="live-ws-text">Conectando...</span>
          </div>

          <button
            type="button"
            class="theme-toggle-btn live-theme-btn"
            data-theme-toggle
            aria-label="Cambiar tema de pantalla"
            title="Cambiar tema (Oscuro / OLED / Claro)"
          >
            <span data-theme-label>🌙 Oscuro</span>
          </button>

          <button
            type="button"
            id="live-stage-mode-btn"
            class="btn btn-outline btn-sm live-stage-btn"
            aria-pressed="false"
            title="Activar modo escenario a pantalla completa"
          >
            <span id="live-stage-mode-label">⛶ Escenario</span>
          </button>
        </div>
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
          <div class="card-header live-sheet-header">
            <div class="live-song-heading">
              <h2 id="current-song-title">Selecciona una Canción</h2>
              <div id="current-song-meta"></div>
            </div>

            <div class="live-stage-controls">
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

          <div class="card-body live-sheet-body" id="live-chord-sheet">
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
              stageLabel.textContent = active ? '✕ Salir' : '⛶ Escenario';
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

          // --- Font Size Zoom (persisted in localStorage) ---
          const FONT_KEY = 'resonance.live.fontScale';
          const COLS_KEY = 'resonance.live.twoCols';
          const MIN_SCALE = 0.8;
          const MAX_SCALE = 1.7;
          const STEP_SCALE = 0.1;

          let fontScale = parseFloat(localStorage.getItem(FONT_KEY) || '1');
          if (Number.isNaN(fontScale) || fontScale < MIN_SCALE || fontScale > MAX_SCALE) fontScale = 1;

          const fontResetBtn = document.getElementById('live-font-reset');
          function applyFontScale(scale) {
            fontScale = Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)) * 10) / 10;
            sheetEl.style.setProperty('--live-font-scale', String(fontScale));
            if (fontResetBtn) fontResetBtn.textContent = Math.round(fontScale * 100) + '%';
            try { localStorage.setItem(FONT_KEY, String(fontScale)); } catch (_) {}
          }
          applyFontScale(fontScale);

          document.getElementById('live-font-dec')?.addEventListener('click', () => applyFontScale(fontScale - STEP_SCALE));
          document.getElementById('live-font-inc')?.addEventListener('click', () => applyFontScale(fontScale + STEP_SCALE));
          fontResetBtn?.addEventListener('click', () => applyFontScale(1));

          // --- Independent Chord Size Zoom (persisted in localStorage) ---
          const CHORD_KEY = 'resonance.live.chordScale';
          const MIN_CHORD = 0.7;
          const MAX_CHORD = 2.0;
          let chordScale = parseFloat(localStorage.getItem(CHORD_KEY) || '1');
          if (Number.isNaN(chordScale) || chordScale < MIN_CHORD || chordScale > MAX_CHORD) chordScale = 1;

          const chordResetBtn = document.getElementById('live-chord-reset');
          function applyChordScale(scale) {
            chordScale = Math.round(Math.min(MAX_CHORD, Math.max(MIN_CHORD, scale)) * 10) / 10;
            sheetEl.style.setProperty('--live-chord-scale', String(chordScale));
            if (chordResetBtn) chordResetBtn.textContent = Math.round(chordScale * 100) + '%';
            try { localStorage.setItem(CHORD_KEY, String(chordScale)); } catch (_) {}
          }
          applyChordScale(chordScale);

          document.getElementById('live-chord-dec')?.addEventListener('click', () => applyChordScale(chordScale - STEP_SCALE));
          document.getElementById('live-chord-inc')?.addEventListener('click', () => applyChordScale(chordScale + STEP_SCALE));
          chordResetBtn?.addEventListener('click', () => applyChordScale(1));

          // --- 2-Column Chord Sheet Toggle (persisted in localStorage) ---
          const colsBtn = document.getElementById('live-cols-toggle');
          let isTwoCols = localStorage.getItem(COLS_KEY) === '1';
          function applyTwoCols(enabled) {
            isTwoCols = enabled;
            sheetEl.classList.toggle('is-two-col', enabled);
            if (colsBtn) {
              colsBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              colsBtn.classList.toggle('is-active', enabled);
            }
            try { localStorage.setItem(COLS_KEY, enabled ? '1' : '0'); } catch (_) {}
          }
          applyTwoCols(isTwoCols);
          colsBtn?.addEventListener('click', () => applyTwoCols(!isTwoCols));

          // --- Local Role-Based Views: Solo Letra, Nashville Numbers, Local Capo ---
          const HIDE_CHORDS_KEY = 'resonance.live.hideChords';
          const NASHVILLE_KEY = 'resonance.live.nashville';
          const CAPO_KEY = 'resonance.live.capo';

          const hideChordsBtn = document.getElementById('live-hide-chords-btn');
          const nashvilleBtn = document.getElementById('live-nashville-btn');
          const capoSelect = document.getElementById('live-capo-select');

          let hideChords = localStorage.getItem(HIDE_CHORDS_KEY) === '1';
          let useNashville = localStorage.getItem(NASHVILLE_KEY) === '1';
          let localCapo = parseInt(localStorage.getItem(CAPO_KEY) || '0', 10);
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

          function applyHideChords(enabled) {
            hideChords = enabled;
            sheetEl.classList.toggle('hide-chords', enabled);
            if (hideChordsBtn) {
              hideChordsBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              hideChordsBtn.classList.toggle('is-active', enabled);
            }
            try { localStorage.setItem(HIDE_CHORDS_KEY, enabled ? '1' : '0'); } catch (_) {}
            updateSongMetaBadges();
          }

          function applyNashville(enabled, shouldRender) {
            useNashville = enabled;
            if (nashvilleBtn) {
              nashvilleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
              nashvilleBtn.classList.toggle('is-active', enabled);
            }
            try { localStorage.setItem(NASHVILLE_KEY, enabled ? '1' : '0'); } catch (_) {}
            updateSongMetaBadges();
            if (shouldRender && activeChordPro) renderActiveSong();
          }

          function applyLocalCapo(capoVal, shouldRender) {
            localCapo = Math.max(0, Math.min(9, parseInt(String(capoVal), 10) || 0));
            if (capoSelect) {
              capoSelect.value = String(localCapo);
              capoSelect.classList.toggle('is-active', localCapo > 0);
            }
            try { localStorage.setItem(CAPO_KEY, String(localCapo)); } catch (_) {}
            updateSongMetaBadges();
            if (shouldRender && activeChordPro) renderActiveSong();
          }

          let lastOriginalKey = '';
          applyHideChords(hideChords);
          applyNashville(useNashville, false);
          applyLocalCapo(localCapo, false);

          hideChordsBtn?.addEventListener('click', () => applyHideChords(!hideChords));
          nashvilleBtn?.addEventListener('click', () => applyNashville(!useNashville, true));
          capoSelect?.addEventListener('change', (e) => applyLocalCapo(e.target.value, true));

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
          let activeChordPro = '';
          let activeTransposeOffset = 0;
          let currentSectionIndex = null;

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

            fetch('/songs/preview', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body:
                'chordproContent=' + encodeURIComponent(activeChordPro) +
                '&transpose=' + effectiveTranspose +
                (useNashville ? '&nashville=1' : '')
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
                if (window.scrollY > 0) {
                  const sheetCard = document.querySelector('.live-chord-sheet-container');
                  if (sheetCard && window.innerWidth < 768) {
                    sheetCard.scrollIntoView({ behavior: 'auto', block: 'start' });
                  } else {
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }
                }
              }
            });
          }

          function applySectionHighlight(sectionIndex) {
            document.querySelectorAll('#live-chord-sheet .section').forEach(sec => {
              sec.classList.remove('focused');
            });

            const targetSec = document.querySelector(\`#live-chord-sheet .section[data-section-index="\${sectionIndex}"]\`);
            if (targetSec) {
              targetSec.classList.add('focused');
              targetSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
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
                currentSectionIndex = typeof data.currentSectionIndex === 'number' ? data.currentSectionIndex : null;
                renderActiveSong(isNewSong);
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

          connectWebSocket();
        });
        `
      }} />
    </Layout>
  );
});

export default live;
