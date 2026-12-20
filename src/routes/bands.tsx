import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import { getAllBands, getBandById, createBand, getBandMembers, addMemberToBand, updateMemberRoleInBand, removeMemberFromBand, setBandInRotation } from "../models/band.ts";
import { getAllUsers } from "../models/user.ts";
import { getAllUserInstrumentsMap } from "../models/user-preference.ts";
import type { User } from "../models/user.ts";
import { translateMusicalRole } from "../utils/i18n-es.ts";

const bands = new Hono();

bands.use("*", requireAuth);

const BAND_ROLES = [
  "Voice Leader",
  "Choir",
  "Drummer",
  "Keyboardist",
  "Bassist",
  "Guitar",
  "Lead Guitar",
  "Backup Member"
];

// Helper to render bands list
function renderBandsGrid(isAdmin: boolean = false) {
  const bandList = getAllBands();
  const instrumentsMap = getAllUserInstrumentsMap();
  return (
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4" id="bands-grid">
      {bandList.map((b) => {
        const members = getBandMembers(b.id);
        const leader = members.find(m => m.role_name === "Voice Leader");
        return (
          <div class="card hover-lift" id={`band-card-${b.id}`}>
            <div class="card-header flex justify-between align-center flex-wrap gap-2">
              <div>
                <div class="flex items-center flex-wrap gap-2">
                  <h3>{b.name}</h3>
                  <span class={`badge badge-sm ${b.in_rotation === 1 ? "badge-success" : "badge-secondary"}`}>
                    {b.in_rotation === 1 ? "En Rotación" : "Sin Rotación"}
                  </span>
                </div>
                <span class="text-secondary text-xs">Voz Líder: {leader ? leader.display_name : "Sin asignar"}</span>
              </div>
              <div class="btn-group">
                {isAdmin && (
                  <form action={`/bands/${b.id}/rotation`} method="post">
                    <input type="hidden" name="inRotation" value={b.in_rotation === 1 ? "0" : "1"} />
                    <button type="submit" class="btn btn-outline btn-sm">
                      {b.in_rotation === 1 ? "Pausar Rotación" : "Activar Rotación"}
                    </button>
                  </form>
                )}
                <a href={`/bands/${b.id}`} class="btn btn-outline btn-sm">Gestionar</a>
              </div>
            </div>
            <div class="card-body">
              <p class="text-sm font-semibold mb-2">Músicos ({members.length}):</p>
              <div class="flex flex-wrap gap-1">
                {members.map((m) => {
                  const inst = instrumentsMap.get(m.user_id);
                  const extras: string[] = [];
                  if (inst?.primary && inst.primary !== m.role_name) {
                    extras.push(`★ ${translateMusicalRole(inst.primary)}`);
                  }
                  if (inst?.secondary && inst.secondary !== m.role_name) {
                    extras.push(`2° ${translateMusicalRole(inst.secondary)}`);
                  }
                  return (
                    <span class="badge badge-outline badge-sm">
                      {m.display_name} ({translateMusicalRole(m.role_name)}{extras.length ? ` · ${extras.join(" · ")}` : ""})
                    </span>
                  );
                })}
                {members.length === 0 && <span class="text-secondary text-xs">Aún no hay miembros asignados</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

bands.get("/", (c) => {
  const user = c.get("user") as User;
  const isAdmin = user.system_role === "admin";

  return c.html(
    <Layout title="Bandas y Equipos" user={user}>
      <div class="two-col-grid">
        <div class="col-span-2 flex justify-between align-center mb-4">
          <h2>Bandas de Alabanza</h2>
        </div>

        {/* Left Column: Bands grid */}
        <div class="col-span-2 md:col-span-1">
          {renderBandsGrid(isAdmin)}
        </div>

        {/* Right Column: Create Band (Admin only) */}
        {isAdmin ? (
          <div class="card h-fit">
            <div class="card-header">
              <h2>Crear Nueva Banda</h2>
            </div>
            <div class="card-body">
              <form
                hx-post="/bands"
                hx-target="#bands-grid"
                hx-swap="outerHTML"
                hx-on="htmx:afterRequest: this.reset()"
                class="form"
              >
                <div class="form-group">
                  <label for="bandName">Nombre de la Banda</label>
                  <input
                    type="text"
                    id="bandName"
                    name="name"
                    required
                    class="form-control"
                    placeholder="ej. Banda Domingo Mañana"
                  />
                </div>
                <button type="submit" class="btn btn-primary btn-block">Crear Banda</button>
              </form>
            </div>
          </div>
        ) : (
          <div class="card bg-muted text-secondary p-4 h-fit">
            <p class="text-sm">Solo los administradores pueden crear nuevas bandas. Los músicos pueden ver integrantes y consultar horarios.</p>
          </div>
        )}
      </div>
    </Layout>
  );
});

bands.post("/", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const name = body.name as string;

  try {
    createBand(name);
    return c.html(renderBandsGrid(true));
  } catch (error: any) {
    return c.html(`<div class="alert alert-danger">Error: ${error.message}</div>`);
  }
});

bands.post("/:id/rotation", async (c) => {
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody();
  const inRotation = Number(body.inRotation) === 1;

  setBandInRotation(id, inRotation);
  return c.redirect("/bands");
});

// Single Band Roster Management
bands.get("/:id", (c) => {
  const id = Number(c.req.param("id"));
  const band = getBandById(id);
  if (!band) return c.redirect("/bands");

  const user = c.get("user") as User;
  const isAdmin = user.system_role === "admin";
  const members = getBandMembers(id);
  const usersList = getAllUsers();
  const instrumentsMap = getAllUserInstrumentsMap();

  return c.html(
    <Layout title={`Gestionar ${band.name}`} user={user}>
      <div class="mb-4">
        <a href="/bands" class="btn btn-outline btn-sm">← Volver a Bandas</a>
      </div>

      <div class="two-col-grid">
        {/* Roster Details */}
        <div class="card col-span-2 md:col-span-1">
          <div class="card-header">
            <h2>Integrantes Actuales</h2>
          </div>
          <div class="card-body">
            <div class="table-wrapper">
              <table
                class="table"
                style="--label-2: 'Rol'; --label-3: 'Acciones';"
              >
                <thead>
                  <tr>
                    <th>Músico</th>
                    <th>Rol en la Banda</th>
                    {isAdmin && <th>Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr>
                      <th scope="row">
                        <div class="font-semibold text-primary">{m.display_name}</div>
                        <div class="text-secondary text-sm">@{m.username}</div>
                      </th>
                      <td>
                        <div class="flex flex-wrap gap-1">
                          <span class="badge badge-outline">{translateMusicalRole(m.role_name)}</span>
                          {(() => {
                            const inst = instrumentsMap.get(m.user_id);
                            return (
                              <>
                                {inst?.primary && inst.primary !== m.role_name && (
                                  <span class="badge badge-primary badge-sm" title="Instrumento Principal">
                                    ★ {translateMusicalRole(inst.primary)}
                                  </span>
                                )}
                                {inst?.secondary && inst.secondary !== m.role_name && (
                                  <span class="badge badge-info badge-sm" title="Instrumento Secundario">
                                    2° {translateMusicalRole(inst.secondary)}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </td>
                      {isAdmin && (
                        <td>
                          <div class="flex flex-column gap-1">
                            <details class="inline-swap-details">
                              <summary class="inline-swap-trigger">Cambiar rol</summary>
                              <form
                                action={`/bands/${id}/members/${m.user_id}/role`}
                                method="post"
                                class="inline-swap-form"
                              >
                                <input type="hidden" name="oldRole" value={m.role_name} />
                                <select name="newRole" required class="form-control inline-swap-select">
                                  {BAND_ROLES.map((role) => (
                                    <option value={role} selected={role === m.role_name}>
                                      {translateMusicalRole(role)}
                                    </option>
                                  ))}
                                </select>
                                <button type="submit" class="btn btn-primary btn-sm">Guardar Rol</button>
                              </form>
                            </details>
                            <button
                              class="btn btn-danger btn-sm w-fit"
                              hx-delete={`/bands/${id}/members/${m.user_id}`}
                              hx-vals={`{"role": "${m.role_name}"}`}
                              hx-target="closest tr"
                              hx-swap="outerHTML"
                            >
                              Quitar
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {members.length === 0 && (
                    <tr>
                      <td colspan={isAdmin ? 3 : 2} class="text-center text-secondary py-4">
                        No hay miembros asignados a esta banda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Add Member Form (Admin only) */}
        {isAdmin && (
          <div class="card h-fit">
            <div class="card-header">
              <h2>Agregar Integrante</h2>
            </div>
            <div class="card-body">
              <form action={`/bands/${id}/members`} method="post" class="form">
                <div class="form-group">
                  <label for="memberSelect">Seleccionar Músico</label>
                  <select id="memberSelect" name="userId" required class="form-control">
                    <option value="">-- Elegir Músico --</option>
                    {usersList.map((u) => (
                      <option value={u.id}>{u.display_name} (@{u.username})</option>
                    ))}
                  </select>
                </div>
                <div class="form-group">
                  <label for="roleSelect">Rol Instrumental / Vocal</label>
                  <select id="roleSelect" name="roleName" required class="form-control">
                    <option value="">-- Elegir Rol --</option>
                    {BAND_ROLES.map((role) => (
                      <option value={role}>{translateMusicalRole(role)}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" class="btn btn-primary btn-block">Agregar Integrante</button>
              </form>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
});

// Member modification paths
bands.post("/:id/members", async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const userId = Number(body.userId);
  const roleName = body.roleName as string;

  try {
    addMemberToBand(id, userId, roleName);
    return c.redirect(`/bands/${id}`);
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 400);
  }
});

bands.post("/:id/members/:userId/role", async (c) => {
  const id = Number(c.req.param("id"));
  const userId = Number(c.req.param("userId"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const oldRole = (body.oldRole as string) || "";
  const newRole = (body.newRole as string) || "";

  try {
    updateMemberRoleInBand(id, userId, oldRole, newRole);
    return c.redirect(`/bands/${id}`);
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 400);
  }
});

bands.delete("/:id/members/:userId", async (c) => {
  const id = Number(c.req.param("id"));
  const userId = Number(c.req.param("userId"));
  const user = c.get("user") as User;
  if (user.system_role !== "admin") return c.text("No autorizado", 403);

  const body = await c.req.parseBody();
  const roleName = body.role as string;

  try {
    removeMemberFromBand(id, userId, roleName);
    return c.text(""); // deletes the row
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 400);
  }
});

export default bands;
