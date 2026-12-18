import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.ts";
import { getServiceWithDetailsById } from "../models/service.ts";
import { renderProjectionHTML } from "../services/chordpro.ts";
import type { User } from "../models/user.ts";

const projection = new Hono();

projection.use("*", requireAuth);

projection.get("/services/:id/projection", (c) => {
  const id = Number(c.req.param("id"));
  const service = getServiceWithDetailsById(id);
  if (!service) return c.redirect("/services");

  const user = c.get("user") as User;

  return c.html(
    <html lang="es">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <title>Modo Proyección — Resonance</title>

        {/* Google Fonts */}
        <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;700&display=swap" rel="stylesheet" />

        <style dangerouslySetInnerHTML={{
          __html: `
          * {
            box-sizing: border-box;
          }
          body {
            margin: 0;
            padding: clamp(1rem, 3vw, 3rem);
            background-color: #000000;
            color: #ffffff;
            font-family: 'Outfit', sans-serif;
            overflow: hidden;
            height: 100dvh;
            width: 100%;
            display: flex;
            justify-content: center;
            align-items: center;
          }
          body.is-blackout .projection-container {
            opacity: 0;
          }
          .projection-container {
            width: 100%;
            max-width: 1280px;
            max-height: 100%;
            overflow-y: auto;
            scrollbar-width: none;
            text-align: center;
            transition: opacity 0.25s ease;
          }
          .projection-container::-webkit-scrollbar {
            display: none;
          }
          .slide {
            display: none;
            animation: fadeIn 0.35s ease-in-out;
          }
          .slide.active {
            display: block;
          }
          .slide-content {
            font-size: calc(clamp(1.75rem, 1rem + 3.6vw, 3.85rem) * var(--proj-scale, 1));
            line-height: 1.38;
            font-weight: 700;
            text-shadow: 0 4px 16px rgba(0, 0, 0, 0.95);
          }
          .projection-line {
            margin: 0.75rem 0;
            color: #ffffff;
            text-wrap: balance;
          }
          .slide-label {
            font-size: calc(clamp(0.9rem, 0.7rem + 0.9vw, 1.35rem) * var(--proj-scale, 1));
            text-transform: uppercase;
            letter-spacing: 0.16em;
            color: #f59e0b;
            margin-bottom: 1.25rem;
            font-weight: 500;
          }
          .projection-status {
            position: fixed;
            bottom: 16px;
            right: 18px;
            font-size: 0.75rem;
            font-weight: 600;
            color: #9ca3af;
            letter-spacing: 0.06em;
            background: rgba(15, 21, 36, 0.75);
            padding: 0.3rem 0.65rem;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            transition: opacity 0.4s ease;
            pointer-events: none;
          }
          .projection-status.is-hidden {
            opacity: 0;
          }
          .projection-toolbar {
            position: fixed;
            bottom: 18px;
            left: 50%;
            transform: translateX(-50%);
            display: flex;
            align-items: center;
            gap: 0.4rem;
            padding: 0.4rem 0.6rem;
            border-radius: 999px;
            background: rgba(15, 21, 36, 0.88);
            border: 1px solid rgba(255, 255, 255, 0.14);
            backdrop-filter: blur(10px);
            opacity: 0;
            transition: opacity 0.25s ease;
            z-index: 20;
            max-width: calc(100vw - 24px);
            flex-wrap: wrap;
            justify-content: center;
          }
          body.show-controls .projection-toolbar,
          .projection-toolbar:hover,
          .projection-toolbar:focus-within {
            opacity: 1;
          }
          .proj-btn {
            min-height: 36px;
            min-width: 36px;
            padding: 0.3rem 0.65rem;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(255, 255, 255, 0.06);
            color: #f8fafc;
            font-family: inherit;
            font-size: 0.8rem;
            font-weight: 600;
            cursor: pointer;
            white-space: nowrap;
            transition: background 0.15s ease, border-color 0.15s ease;
          }
          .proj-btn:hover {
            background: rgba(245, 158, 11, 0.22);
            border-color: #f59e0b;
          }
          .proj-btn.is-active {
            background: #f59e0b;
            border-color: #f59e0b;
            color: #090d16;
          }
          .proj-counter {
            font-size: 0.78rem;
            color: #cbd5e1;
            padding: 0 0.35rem;
            font-variant-numeric: tabular-nums;
          }
          @keyframes fadeIn {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          `
        }} />
      </head>
      <body>
        <div class="projection-container" id="projection-root" data-service-id={id} data-user-id={user.id} data-user-name={user.display_name}>
          <div id="slides-deck">
            <div class="slide active">
              <div class="slide-content">
                <p class="projection-line" style="color: #f59e0b;">PROYECCIÓN RESONANCE</p>
                <p class="projection-line" style="font-size: 0.5em; color: #64748b;">Esperando canción del servicio...</p>
              </div>
            </div>
          </div>
        </div>

        {/* Discreet Operator Toolbar (appears on mouse move / touch, auto-hides) */}
        <div class="projection-toolbar" role="toolbar" aria-label="Controles de proyección">
          <button type="button" id="proj-prev" class="proj-btn" title="Diapositiva anterior (←)">◀</button>
          <span id="proj-slide-counter" class="proj-counter">— / —</span>
          <button type="button" id="proj-next" class="proj-btn" title="Siguiente diapositiva (→)">▶</button>
          <button type="button" id="proj-font-dec" class="proj-btn" title="Reducir texto (-)">A-</button>
          <button type="button" id="proj-font-inc" class="proj-btn" title="Aumentar texto (+)">A+</button>
          <button type="button" id="proj-blackout" class="proj-btn" aria-pressed="false" title="Pantalla negra (B)">⬛ Negro</button>
          <button type="button" id="proj-fullscreen" class="proj-btn" title="Pantalla completa (F)">⛶ Completa</button>
        </div>

        <div class="projection-status" id="ws-status">CONECTANDO...</div>

        {/* WebSocket Sync & Projection Controls Script */}
        <script dangerouslySetInnerHTML={{
          __html: `
          document.addEventListener('DOMContentLoaded', () => {
            const container = document.getElementById('projection-root');
            const deck = document.getElementById('slides-deck');
            const statusEl = document.getElementById('ws-status');
            const counterEl = document.getElementById('proj-slide-counter');
            const blackoutBtn = document.getElementById('proj-blackout');
            const serviceId = container.dataset.serviceId;
            const userId = container.dataset.userId;
            const userName = container.dataset.userName;

            let slides = [];
            let activeSlideIdx = 0;
            let hideStatusTimer = null;
            let hideControlsTimer = null;

            // --- Auto-hide operator toolbar when idle ---
            function showControlsTemporarily() {
              document.body.classList.add('show-controls');
              clearTimeout(hideControlsTimer);
              hideControlsTimer = setTimeout(() => {
                document.body.classList.remove('show-controls');
              }, 3000);
            }
            window.addEventListener('mousemove', showControlsTemporarily);
            window.addEventListener('touchstart', showControlsTemporarily, { passive: true });
            showControlsTemporarily();

            // --- Font Scale (persisted) ---
            const SCALE_KEY = 'resonance.projection.scale';
            let projScale = parseFloat(localStorage.getItem(SCALE_KEY) || '1');
            if (Number.isNaN(projScale) || projScale < 0.6 || projScale > 1.8) projScale = 1;

            function applyScale(next) {
              projScale = Math.round(Math.min(1.8, Math.max(0.6, next)) * 10) / 10;
              container.style.setProperty('--proj-scale', String(projScale));
              try { localStorage.setItem(SCALE_KEY, String(projScale)); } catch (_) {}
            }
            applyScale(projScale);

            document.getElementById('proj-font-dec')?.addEventListener('click', () => applyScale(projScale - 0.1));
            document.getElementById('proj-font-inc')?.addEventListener('click', () => applyScale(projScale + 0.1));

            // --- Blackout Toggle ---
            function toggleBlackout() {
              const isBlack = document.body.classList.toggle('is-blackout');
              blackoutBtn?.setAttribute('aria-pressed', isBlack ? 'true' : 'false');
              blackoutBtn?.classList.toggle('is-active', isBlack);
            }
            blackoutBtn?.addEventListener('click', toggleBlackout);

            // --- Fullscreen Toggle ---
            function toggleFullscreen() {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              } else {
                document.exitFullscreen?.().catch(() => {});
              }
            }
            document.getElementById('proj-fullscreen')?.addEventListener('click', toggleFullscreen);

            // --- Slide Navigation ---
            function updateCounter() {
              if (slides.length === 0) {
                counterEl.textContent = '— / —';
              } else {
                counterEl.textContent = (activeSlideIdx + 1) + ' / ' + slides.length;
              }
            }

            function showSlideByIndex(idx) {
              if (slides.length === 0) return;
              const clamped = Math.max(0, Math.min(slides.length - 1, idx));
              activeSlideIdx = clamped;
              slides.forEach((s, i) => s.classList.toggle('active', i === clamped));
              updateCounter();
            }

            document.getElementById('proj-prev')?.addEventListener('click', () => showSlideByIndex(activeSlideIdx - 1));
            document.getElementById('proj-next')?.addEventListener('click', () => showSlideByIndex(activeSlideIdx + 1));

            document.addEventListener('keydown', (e) => {
              if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
                e.preventDefault();
                showSlideByIndex(activeSlideIdx + 1);
              } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
                e.preventDefault();
                showSlideByIndex(activeSlideIdx - 1);
              } else if (e.key === 'b' || e.key === 'B') {
                toggleBlackout();
              } else if (e.key === 'f' || e.key === 'F') {
                toggleFullscreen();
              } else if (e.key === '+' || e.key === '=') {
                applyScale(projScale + 0.1);
              } else if (e.key === '-') {
                applyScale(projScale - 0.1);
              }
            });

            // --- Screen Wake Lock ---
            async function requestWakeLock() {
              if (!('wakeLock' in navigator)) return;
              try { await navigator.wakeLock.request('screen'); } catch (_) {}
            }
            requestWakeLock();
            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') requestWakeLock();
            });

            // --- WebSocket with Auto-Reconnect ---
            const wsScheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const wsUrl = wsScheme + '//' + window.location.host + '/ws';
            let socket = null;
            let reconnectAttempts = 0;
            let reconnectTimer = null;
            let sessionEnded = false;

            function setStatus(text, color, autoHide) {
              statusEl.textContent = text;
              statusEl.style.color = color;
              statusEl.classList.remove('is-hidden');
              clearTimeout(hideStatusTimer);
              if (autoHide) {
                hideStatusTimer = setTimeout(() => {
                  statusEl.classList.add('is-hidden');
                }, 3000);
              }
            }

            function connect() {
              if (sessionEnded) return;
              socket = new WebSocket(wsUrl);

              socket.addEventListener('open', () => {
                reconnectAttempts = 0;
                setStatus('CONECTADO', '#10b981', true);
                socket.send(JSON.stringify({
                  type: 'join',
                  serviceId: parseInt(serviceId, 10),
                  userId: parseInt(userId, 10),
                  userName: userName,
                  role: 'projection'
                }));
              });

              socket.addEventListener('close', () => {
                if (sessionEnded) return;
                reconnectAttempts += 1;
                const delay = Math.min(10000, 1000 * Math.pow(2, reconnectAttempts - 1));
                setStatus('RECONECTANDO...', '#f59e0b', false);
                clearTimeout(reconnectTimer);
                reconnectTimer = setTimeout(connect, delay);
              });

              socket.addEventListener('error', () => {
                try { socket.close(); } catch (_) {}
              });

              socket.addEventListener('message', (event) => {
                const data = JSON.parse(event.data);

                if (data.type === 'song_changed') {
                  fetch('/projection/preview', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body:
                      'chordproContent=' + encodeURIComponent(data.chordpro || '') +
                      (data.flow ? '&flow=' + encodeURIComponent(data.flow) : '')
                  })
                  .then(res => res.text())
                  .then(html => {
                    deck.innerHTML = html;
                    slides = Array.from(deck.querySelectorAll('.slide'));
                    if (slides.length > 0) {
                      let initialIdx = 0;
                      if (typeof data.currentSectionIndex === 'number') {
                        const matched = slides.findIndex(
                          (s) => s.dataset.slideIndex === String(data.currentSectionIndex)
                        );
                        if (matched !== -1) initialIdx = matched;
                      }
                      showSlideByIndex(initialIdx);
                    } else {
                      deck.innerHTML = \`
                        <div class="slide active">
                          <div class="slide-content">
                            <p class="projection-line" style="color: #f59e0b;">\${data.songTitle || 'Canción'}</p>
                            <p class="projection-line" style="font-size: 0.45em; color: #64748b;">Esta canción aún no tiene letra cargada.</p>
                          </div>
                        </div>
                      \`;
                      slides = Array.from(deck.querySelectorAll('.slide'));
                      updateCounter();
                    }
                  });
                }

                else if (data.type === 'section_focused') {
                  const targetIdx = slides.findIndex(
                    (s) => s.dataset.slideIndex === String(data.sectionIndex)
                  );
                  if (targetIdx !== -1) {
                    showSlideByIndex(targetIdx);
                  }
                }

                else if (data.type === 'session_ended') {
                  sessionEnded = true;
                  slides = [];
                  updateCounter();
                  deck.innerHTML = \`
                    <div class="slide active">
                      <div class="slide-content">
                        <p class="projection-line" style="color: #f59e0b;">SERVICIO FINALIZADO</p>
                      </div>
                    </div>
                  \`;
                }
              });
            }

            connect();
          });
          `
        }} />
      </body>
    </html>
  );
});

// Projection HTML preview endpoint (distinct from /songs/:id to avoid route collision)
projection.post("/projection/preview", async (c) => {
  const body = await c.req.parseBody();
  const content = (body.chordproContent as string) || "";
  const flow = (body.flow as string) || null;
  if (!content.trim()) return c.html("");
  const html = renderProjectionHTML(content, { flow });
  return c.html(html);
});

export default projection;
