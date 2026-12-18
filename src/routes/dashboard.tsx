import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import db from "../db/connection.ts";
import { getUpcomingServices } from "../models/service.ts";
import type { User } from "../models/user.ts";

const dashboard = new Hono();

dashboard.use("*", requireAuth);

dashboard.get("/", (c) => {
  const user = c.get("user") as User;

  // Fetch quick stats
  const songCount = (db.query("SELECT COUNT(*) as cnt FROM songs").get() as { cnt: number }).cnt;
  const bandCount = (db.query("SELECT COUNT(*) as cnt FROM bands").get() as { cnt: number }).cnt;
  const serviceCount = (db.query("SELECT COUNT(*) as cnt FROM services").get() as { cnt: number }).cnt;

  // Fetch upcoming services
  const upcoming = getUpcomingServices();

  return c.html(
    <Layout title="Inicio" user={user}>
      <div class="dashboard-grid">
        {/* Statistics Section */}
        <section class="stats-section">
          <div class="stat-card">
            <span class="stat-icon">🎵</span>
            <div class="stat-info">
              <span class="stat-value">{songCount}</span>
              <span class="stat-label">Canciones en Biblioteca</span>
            </div>
          </div>
          <div class="stat-card">
            <span class="stat-icon">🎸</span>
            <div class="stat-info">
              <span class="stat-value">{bandCount}</span>
              <span class="stat-label">Bandas Activas</span>
            </div>
          </div>
          <div class="stat-card">
            <span class="stat-icon">📅</span>
            <div class="stat-info">
              <span class="stat-value">{serviceCount}</span>
              <span class="stat-label">Total de Servicios</span>
            </div>
          </div>
        </section>

        {/* Main Dashboard content */}
        <div class="dashboard-main">
          {/* Upcoming services list */}
          <div class="card">
            <div class="card-header flex justify-between align-center flex-wrap gap-2">
              <h2>Próximos Servicios</h2>
              {user.system_role === "admin" && (
                <a href="/services" class="btn btn-primary btn-sm">+ Programar Servicio</a>
              )}
            </div>
            <div class="card-body">
              {upcoming.length === 0 ? (
                <p class="text-secondary text-center py-4">No hay próximos servicios de alabanza programados.</p>
              ) : (
                <div class="table-wrapper">
                  <table
                    class="table"
                    style="--label-2: 'Banda'; --label-3: 'Equipo de Sonido'; --label-4: 'Estado'; --label-5: 'Acciones';"
                  >
                    <thead>
                      <tr>
                        <th>Detalles del Servicio</th>
                        <th>Banda Asignada</th>
                        <th>Equipo de Sonido</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcoming.map((s) => {
                        const isLive = s.status === "live";
                        const isCompleted = s.status === "completed";

                        return (
                          <tr>
                            <th scope="row">
                              <div class="service-title-cell">
                                <a href={`/services/${s.id}`} class="font-semibold text-primary">
                                  {s.title}
                                </a>
                                <span class="service-time text-secondary text-sm">
                                  {s.service_date} @ {s.service_time}
                                </span>
                              </div>
                            </th>
                            <td>
                              {s.band_name ? (
                                <div class="flex flex-column">
                                  <span>{s.band_name}</span>
                                  {s.band_override === 1 && (
                                    <span class="badge badge-warning text-xs">Excepción 1x</span>
                                  )}
                                </div>
                              ) : (
                                <span class="text-danger">Sin asignar</span>
                              )}
                            </td>
                            <td>
                              {s.sound_team_name ? (
                                <div class="flex flex-column">
                                  <span>{s.sound_team_name}</span>
                                  {s.sound_team_override === 1 && (
                                    <span class="badge badge-warning text-xs">Excepción 1x</span>
                                  )}
                                </div>
                              ) : (
                                <span class="text-danger">Sin asignar</span>
                              )}
                            </td>
                            <td>
                              {isLive ? (
                                <span class="badge badge-success animate-pulse">EN VIVO</span>
                              ) : isCompleted ? (
                                <span class="badge badge-secondary">Finalizado</span>
                              ) : (
                                <span class="badge badge-info">Programado</span>
                              )}
                            </td>
                            <td>
                              <div class="btn-group">
                                <a href={`/services/${s.id}/setlist`} class="btn btn-outline btn-sm">Repertorio</a>
                                {isLive && (
                                  <>
                                    <a href={`/services/${s.id}/live`} class="btn btn-success btn-sm">Unirse en Vivo</a>
                                    <a href={`/services/${s.id}/projection`} target="_blank" class="btn btn-primary btn-sm">Proyectar</a>
                                  </>
                                )}
                                {!isLive && !isCompleted && s.status !== "cancelled" && (
                                  <>
                                    <a href={`/services/${s.id}/live`} class="btn btn-primary btn-sm">Ensayar / Unirse</a>
                                    <a href={`/services/${s.id}/projection`} target="_blank" class="btn btn-outline btn-sm">Proyectar</a>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
});

export default dashboard;
