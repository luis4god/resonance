import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import db from "../db/connection.ts";
import type { User } from "../models/user.ts";

const analytics = new Hono();

analytics.use("*", requireAuth);

const MONTH_LABELS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

analytics.get("/", (c) => {
  const user = c.get("user") as User;

  // Available years from services table
  const yearRows = db
    .query(`
      SELECT DISTINCT substr(service_date, 1, 4) AS y
      FROM services
      WHERE service_date IS NOT NULL AND length(service_date) >= 4
      ORDER BY y DESC
    `)
    .all() as { y: string }[];

  const availableYears = yearRows.map((r) => r.y);
  const rawYear = (c.req.query("year") || "").trim();
  const selectedYear =
    rawYear === "all"
      ? "all"
      : availableYears.includes(rawYear)
      ? rawYear
      : availableYears[0] || String(new Date().getFullYear());

  const isAllYears = selectedYear === "all";
  const yearWhereSrv = isAllYears ? "1=1" : "substr(srv.service_date, 1, 4) = $year";
  const yearParams = isAllYears ? {} : { $year: selectedYear };

  // 1. Service KPIs
  const serviceStats = db
    .query(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN srv.status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN srv.status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled,
        SUM(CASE WHEN srv.band_override = 1 THEN 1 ELSE 0 END) AS band_overrides,
        SUM(CASE WHEN srv.sound_team_override = 1 THEN 1 ELSE 0 END) AS sound_overrides
      FROM services srv
      WHERE ${yearWhereSrv}
    `)
    .get(yearParams) as {
      total: number;
      completed: number;
      scheduled: number;
      band_overrides: number;
      sound_overrides: number;
    };

  // 2. Setlist & Song KPIs
  const songPlayStats = db
    .query(`
      SELECT
        COUNT(sli.id) AS total_plays,
        COUNT(DISTINCT sli.song_id) AS unique_songs,
        COUNT(DISTINCT sl.service_id) AS services_with_setlist
      FROM setlist_items sli
      JOIN setlists sl ON sli.setlist_id = sl.id
      JOIN services srv ON sl.service_id = srv.id
      WHERE ${yearWhereSrv}
    `)
    .get(yearParams) as {
      total_plays: number;
      unique_songs: number;
      services_with_setlist: number;
    };

  const avgSongsPerService =
    songPlayStats.services_with_setlist > 0
      ? (songPlayStats.total_plays / songPlayStats.services_with_setlist).toFixed(1)
      : "0.0";

  // 3. Top 15 Most Played Songs
  const topSongs = db
    .query(`
      SELECT
        s.id,
        s.title,
        s.artist,
        s.song_key,
        COUNT(sli.id) AS play_count,
        MAX(srv.service_date) AS last_played
      FROM setlist_items sli
      JOIN setlists sl ON sli.setlist_id = sl.id
      JOIN services srv ON sl.service_id = srv.id
      JOIN songs s ON sli.song_id = s.id
      WHERE ${yearWhereSrv}
      GROUP BY s.id
      ORDER BY play_count DESC, last_played DESC, s.title ASC
      LIMIT 15
    `)
    .all(yearParams) as {
      id: number;
      title: string;
      artist: string | null;
      song_key: string | null;
      play_count: number;
      last_played: string;
    }[];

  const maxSongPlays = Math.max(1, ...topSongs.map((s) => s.play_count));

  // 4. Band Distribution
  const bandStats = db
    .query(`
      SELECT
        b.id,
        b.name,
        COUNT(srv.id) AS service_count,
        SUM(CASE WHEN srv.band_override = 1 THEN 1 ELSE 0 END) AS overrides
      FROM services srv
      JOIN bands b ON srv.band_id = b.id
      WHERE ${yearWhereSrv}
      GROUP BY b.id
      ORDER BY service_count DESC, b.name ASC
    `)
    .all(yearParams) as {
      id: number;
      name: string;
      service_count: number;
      overrides: number;
    }[];

  const totalBandAssignments = bandStats.reduce((acc, b) => acc + b.service_count, 0);
  const maxBandCount = Math.max(1, ...bandStats.map((b) => b.service_count));

  // 5. Sound Team Distribution
  const soundStats = db
    .query(`
      SELECT
        st.id,
        st.name,
        COUNT(srv.id) AS service_count,
        SUM(CASE WHEN srv.sound_team_override = 1 THEN 1 ELSE 0 END) AS overrides
      FROM services srv
      JOIN sound_teams st ON srv.sound_team_id = st.id
      WHERE ${yearWhereSrv}
      GROUP BY st.id
      ORDER BY service_count DESC, st.name ASC
    `)
    .all(yearParams) as {
      id: number;
      name: string;
      service_count: number;
      overrides: number;
    }[];

  const totalSoundAssignments = soundStats.reduce((acc, s) => acc + s.service_count, 0);
  const maxSoundCount = Math.max(1, ...soundStats.map((s) => s.service_count));

  // 6. Monthly Service Cadence (01..12)
  const monthlyRows = db
    .query(`
      SELECT
        substr(srv.service_date, 6, 2) AS m,
        COUNT(*) AS cnt
      FROM services srv
      WHERE ${yearWhereSrv}
      GROUP BY m
      ORDER BY m ASC
    `)
    .all(yearParams) as { m: string; cnt: number }[];

  const monthMap = new Map(monthlyRows.map((r) => [Number(r.m), r.cnt]));
  const monthlyData = MONTH_LABELS.map((label, idx) => ({
    label,
    count: monthMap.get(idx + 1) || 0
  }));
  const maxMonthCount = Math.max(1, ...monthlyData.map((m) => m.count));

  // 7. Most Used Effective Musical Keys
  const keyRows = db
    .query(`
      SELECT
        COALESCE(sli.song_key_override, bsk.voice_key, s.song_key) AS eff_key,
        COUNT(*) AS cnt
      FROM setlist_items sli
      JOIN setlists sl ON sli.setlist_id = sl.id
      JOIN services srv ON sl.service_id = srv.id
      JOIN songs s ON sli.song_id = s.id
      LEFT JOIN band_song_keys bsk ON bsk.band_id = srv.band_id AND bsk.song_id = sli.song_id
      WHERE ${yearWhereSrv}
        AND COALESCE(sli.song_key_override, bsk.voice_key, s.song_key) IS NOT NULL
        AND COALESCE(sli.song_key_override, bsk.voice_key, s.song_key) != ''
      GROUP BY eff_key
      ORDER BY cnt DESC
      LIMIT 10
    `)
    .all(yearParams) as { eff_key: string; cnt: number }[];

  const maxKeyCount = Math.max(1, ...keyRows.map((k) => k.cnt));
  const totalOverrides = (serviceStats.band_overrides || 0) + (serviceStats.sound_overrides || 0);

  return c.html(
    <Layout title={`Analíticas${isAllYears ? "" : ` ${selectedYear}`}`} user={user}>
      {/* Year Filter Bar */}
      <div class="analytics-filter-bar mb-6">
        <div>
          <h2>Resumen del Ministerio</h2>
          <p class="text-secondary text-sm">
            {isAllYears
              ? "Histórico completo de todos los años registrados"
              : `Métricas de servicios, repertorios y rotaciones del año ${selectedYear}`}
          </p>
        </div>

        <form action="/analytics" method="get" class="analytics-year-form">
          <div class="analytics-year-pills" role="group" aria-label="Filtrar analíticas por año">
            {availableYears.map((y) => (
              <a
                href={`/analytics?year=${y}`}
                class={`analytics-year-pill ${selectedYear === y ? "is-active" : ""}`}
                aria-current={selectedYear === y ? "page" : undefined}
              >
                {y}
              </a>
            ))}
            <a
              href="/analytics?year=all"
              class={`analytics-year-pill ${isAllYears ? "is-active" : ""}`}
              aria-current={isAllYears ? "page" : undefined}
            >
              Todos
            </a>
          </div>
        </form>
      </div>

      {/* KPI Summary Cards */}
      <section class="stats-section analytics-kpis mb-6">
        <div class="stat-card">
          <span class="stat-icon">📅</span>
          <div class="stat-info">
            <span class="stat-value">{serviceStats.total || 0}</span>
            <span class="stat-label">
              Servicios ({serviceStats.completed || 0} realizados · {serviceStats.scheduled || 0} prog.)
            </span>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-icon">🎵</span>
          <div class="stat-info">
            <span class="stat-value">{songPlayStats.total_plays || 0}</span>
            <span class="stat-label">
              Interpretaciones ({songPlayStats.unique_songs || 0} canciones únicas)
            </span>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-icon">📋</span>
          <div class="stat-info">
            <span class="stat-value">{avgSongsPerService}</span>
            <span class="stat-label">Promedio canciones / servicio</span>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-icon">🔄</span>
          <div class="stat-info">
            <span class="stat-value">{totalOverrides}</span>
            <span class="stat-label">
              Excepciones 1x ({serviceStats.band_overrides || 0} banda · {serviceStats.sound_overrides || 0} sonido)
            </span>
          </div>
        </div>
      </section>

      {/* Monthly Cadence Bar Chart */}
      <div class="card mb-6">
        <div class="card-header flex justify-between align-center flex-wrap gap-2">
          <h3>📆 Servicios por Mes {isAllYears ? "(Acumulado)" : `(${selectedYear})`}</h3>
          <span class="badge badge-outline badge-sm">{serviceStats.total || 0} total</span>
        </div>
        <div class="card-body">
          <div class="analytics-monthly-chart" role="img" aria-label="Gráfico de servicios por mes">
            {monthlyData.map((m) => {
              const pct = Math.round((m.count / maxMonthCount) * 100);
              return (
                <div class="monthly-col">
                  <span class="monthly-val">{m.count > 0 ? m.count : ""}</span>
                  <div class="monthly-track">
                    <div class="monthly-bar" style={`height: ${m.count > 0 ? Math.max(8, pct) : 0}%`}></div>
                  </div>
                  <span class="monthly-label">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Band & Sound Team Rotation Fairness */}
      <div class="two-col-grid mb-6">
        <div class="card mb-0">
          <div class="card-header flex justify-between align-center">
            <h3>🎸 Participación por Banda</h3>
            <span class="badge badge-outline badge-sm">{totalBandAssignments} asignaciones</span>
          </div>
          <div class="card-body">
            {bandStats.length === 0 ? (
              <p class="text-secondary text-sm text-center py-4">Sin datos de bandas en este período.</p>
            ) : (
              <div class="analytics-bars-list">
                {bandStats.map((b) => {
                  const pctWidth = Math.round((b.service_count / maxBandCount) * 100);
                  const share = totalBandAssignments > 0 ? Math.round((b.service_count / totalBandAssignments) * 100) : 0;
                  return (
                    <div class="analytics-bar-row">
                      <div class="analytics-bar-head">
                        <span class="font-semibold text-primary">{b.name}</span>
                        <span class="text-xs text-secondary">
                          <strong>{b.service_count}</strong> ({share}%)
                          {b.overrides > 0 ? ` · ${b.overrides} exc.` : ""}
                        </span>
                      </div>
                      <div class="analytics-bar-track">
                        <div class="analytics-bar-fill" style={`width: ${pctWidth}%`}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div class="card mb-0">
          <div class="card-header flex justify-between align-center">
            <h3>🎚️ Participación por Equipo de Sonido</h3>
            <span class="badge badge-outline badge-sm">{totalSoundAssignments} asignaciones</span>
          </div>
          <div class="card-body">
            {soundStats.length === 0 ? (
              <p class="text-secondary text-sm text-center py-4">Sin datos de sonido en este período.</p>
            ) : (
              <div class="analytics-bars-list">
                {soundStats.map((st) => {
                  const pctWidth = Math.round((st.service_count / maxSoundCount) * 100);
                  const share = totalSoundAssignments > 0 ? Math.round((st.service_count / totalSoundAssignments) * 100) : 0;
                  return (
                    <div class="analytics-bar-row">
                      <div class="analytics-bar-head">
                        <span class="font-semibold text-primary">{st.name}</span>
                        <span class="text-xs text-secondary">
                          <strong>{st.service_count}</strong> ({share}%)
                          {st.overrides > 0 ? ` · ${st.overrides} exc.` : ""}
                        </span>
                      </div>
                      <div class="analytics-bar-track">
                        <div class="analytics-bar-fill is-info" style={`width: ${pctWidth}%`}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top Songs & Most Used Keys */}
      <div class="two-col-grid">
        <div class="card mb-0">
          <div class="card-header flex justify-between align-center">
            <h3>🏆 Canciones Más Tocadas (Top 15)</h3>
            <span class="badge badge-outline badge-sm">{songPlayStats.unique_songs || 0} únicas</span>
          </div>
          <div class="card-body">
            {topSongs.length === 0 ? (
              <p class="text-secondary text-sm text-center py-4">Sin canciones registradas en este período.</p>
            ) : (
              <div class="analytics-bars-list">
                {topSongs.map((song, idx) => {
                  const pctWidth = Math.round((song.play_count / maxSongPlays) * 100);
                  return (
                    <div class="analytics-bar-row">
                      <div class="analytics-bar-head">
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="analytics-rank">{idx + 1}</span>
                          <a href={`/songs/${song.id}`} class="font-semibold text-primary truncate">
                            {song.title}
                          </a>
                          {song.song_key && (
                            <span class="badge badge-outline badge-sm font-mono">{song.song_key}</span>
                          )}
                        </div>
                        <span class="text-xs text-secondary whitespace-nowrap">
                          <strong>{song.play_count}×</strong> · {song.last_played}
                        </span>
                      </div>
                      <div class="analytics-bar-track">
                        <div class="analytics-bar-fill" style={`width: ${pctWidth}%`}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div class="card mb-0 h-fit">
          <div class="card-header">
            <h3>🎼 Tonos Más Utilizados</h3>
          </div>
          <div class="card-body">
            {keyRows.length === 0 ? (
              <p class="text-secondary text-sm text-center py-4">Sin datos de tonos en este período.</p>
            ) : (
              <div class="analytics-bars-list">
                {keyRows.map((k) => {
                  const pctWidth = Math.round((k.cnt / maxKeyCount) * 100);
                  return (
                    <div class="analytics-bar-row">
                      <div class="analytics-bar-head">
                        <span class="badge badge-primary font-mono">{k.eff_key}</span>
                        <span class="text-xs text-secondary">
                          <strong>{k.cnt}</strong> veces
                        </span>
                      </div>
                      <div class="analytics-bar-track">
                        <div class="analytics-bar-fill is-success" style={`width: ${pctWidth}%`}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
});

export default analytics;
