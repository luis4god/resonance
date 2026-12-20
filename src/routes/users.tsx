import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth, requireAdmin } from "../middleware/auth.ts";
import { getAllUsers, getUserById, createUser, updateUser, assignRoleToUser, setUserRoles, getUserRoles, deleteUser } from "../models/user.ts";
import { getAllMusicalRoles, getAllUserInstrumentsMap, getUserPreferences, updateUserPreferences } from "../models/user-preference.ts";
import type { User } from "../models/user.ts";
import { translateMusicalRole, translateSystemRole } from "../utils/i18n-es.ts";

const users = new Hono();

users.use("*", requireAuth);
users.use("*", requireAdmin);

const AVAILABLE_ROLES = [
  "Voice Leader",
  "Choir",
  "Drummer",
  "Keyboardist",
  "Bassist",
  "Guitar",
  "Lead Guitar",
  "Sound Leader",
  "Multimedia Support",
  "Backup Member"
];

// Helper to render user rows for HTMX updates
function renderUserRows() {
  const userList = getAllUsers();
  const instrumentsMap = getAllUserInstrumentsMap();
  return (
    <>
      {userList.map((u) => {
        const globalRoles = getUserRoles(u.id);
        const inst = instrumentsMap.get(u.id);
        const otherRoles = globalRoles.filter(
          (r) => r !== inst?.primary && r !== inst?.secondary
        );
        return (
          <tr id={`user-row-${u.id}`}>
            <th scope="row">
              <div class="font-semibold text-primary">{u.display_name}</div>
              <div class="text-secondary text-sm">@{u.username}</div>
            </th>
            <td>{u.email || <span class="text-secondary text-xs">Sin correo</span>}</td>
            <td>
              <span class={`badge ${u.system_role === 'admin' ? 'badge-primary' : 'badge-secondary'}`}>
                {translateSystemRole(u.system_role)}
              </span>
            </td>
            <td>
              <div class="flex flex-wrap gap-1">
                {inst?.primary && (
                  <span class="badge badge-primary badge-sm" title="Instrumento Principal">
                    ★ {translateMusicalRole(inst.primary)}
                  </span>
                )}
                {inst?.secondary && (
                  <span class="badge badge-info badge-sm" title="Instrumento Secundario">
                    2° {translateMusicalRole(inst.secondary)}
                  </span>
                )}
                {otherRoles.map((role) => (
                  <span class="badge badge-outline badge-sm">{translateMusicalRole(role)}</span>
                ))}
                {!inst?.primary && !inst?.secondary && otherRoles.length === 0 && (
                  <span class="text-secondary text-xs">Ninguno</span>
                )}
              </div>
            </td>
            <td>
              <div class="flex flex-column gap-1">
                <a href={`/users/${u.id}/edit`} class="btn btn-outline btn-sm w-fit">
                  Editar
                </a>
                <details class="inline-swap-details">
                  <summary class="inline-swap-trigger">Cambiar clave</summary>
                  <form action={`/users/${u.id}/password`} method="post" class="inline-swap-form">
                    <input
                      type="password"
                      name="newPassword"
                      required
                      minlength={6}
                      class="form-control inline-swap-select"
                      placeholder="Nueva clave (mín. 6)"
                    />
                    <button type="submit" class="btn btn-primary btn-sm">Guardar Clave</button>
                  </form>
                </details>
                <button
                  class="btn btn-danger btn-sm w-fit"
                  hx-delete={`/users/${u.id}`}
                  hx-target={`#user-row-${u.id}`}
                  hx-swap="outerHTML"
                  hx-confirm={`¿Seguro que deseas eliminar al usuario ${u.display_name}?`}
                >
                  Eliminar
                </button>
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}

users.get("/", (c) => {
  const user = c.get("user") as User;
  const saved = c.req.query("saved") === "1";
  const pwReset = c.req.query("pwReset") === "1";
  const pwError = c.req.query("pwError") || "";
  return c.html(
    <Layout title="Gestión de Usuarios" user={user}>
      {saved && (
        <div class="alert alert-success mb-6">
          ✅ Usuario actualizado correctamente.
        </div>
      )}
      {pwReset && (
        <div class="alert alert-success mb-6">
          🔒 Contraseña del usuario actualizada correctamente.
        </div>
      )}
      {pwError && (
        <div class="alert alert-danger mb-6">
          ⚠️ {pwError}
        </div>
      )}
      <div class="two-col-grid">
        {/* User list */}
        <div class="card col-span-2">
          <div class="card-header">
            <h2>Usuarios del Sistema</h2>
          </div>
          <div class="card-body">
            <div class="table-wrapper">
              <table
                class="table"
                style="--label-2: 'Correo'; --label-3: 'Rol del Sistema'; --label-4: 'Roles Musicales'; --label-5: 'Acciones';"
              >
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Correo</th>
                    <th>Rol del Sistema</th>
                    <th>Roles Musicales</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody id="users-table-body">
                  {renderUserRows()}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Add User form */}
        <div class="card">
          <div class="card-header">
            <h2>Agregar Nuevo Usuario</h2>
          </div>
          <div class="card-body">
            <form
              hx-post="/users"
              hx-target="#users-table-body"
              hx-swap="innerHTML"
              hx-on="htmx:afterRequest: this.reset()"
              class="form"
            >
              <div class="form-group">
                <label for="username">Nombre de Usuario</label>
                <input type="text" id="username" name="username" required class="form-control" placeholder="ej. juan" />
              </div>
              <div class="form-group">
                <label for="displayName">Nombre para Mostrar</label>
                <input type="text" id="displayName" name="displayName" required class="form-control" placeholder="ej. Juan Pérez" />
              </div>
              <div class="form-group">
                <label for="email">Correo Electrónico</label>
                <input type="email" id="email" name="email" class="form-control" placeholder="juan@iglesia.org" />
              </div>
              <div class="form-group">
                <label for="password">Contraseña</label>
                <input type="password" id="password" name="password" required class="form-control" placeholder="••••••••" />
              </div>
              <div class="form-group">
                <label for="systemRole">Permiso del Sistema</label>
                <select id="systemRole" name="systemRole" class="form-control">
                  <option value="musician">Músico</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
              <div class="form-group">
                <label>Roles Musicales Asignados</label>
                <div class="checkbox-group grid grid-cols-2 gap-2 mt-2">
                  {AVAILABLE_ROLES.map((role) => (
                    <label class="checkbox-label text-sm flex items-center gap-2">
                      <input type="checkbox" name="roles" value={role} />
                      {translateMusicalRole(role)}
                    </label>
                  ))}
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Crear Usuario</button>
            </form>
          </div>
        </div>
      </div>
    </Layout>
  );
});

users.post("/", async (c) => {
  const body = await c.req.parseBody({ all: true });
  const username = body.username as string;
  const displayName = body.displayName as string;
  const password = body.password as string;
  const email = body.email as string;
  const systemRole = body.systemRole as "admin" | "musician";

  // Check if roles is an array or string
  let roles: string[] = [];
  if (Array.isArray(body.roles)) {
    roles = body.roles as string[];
  } else if (body.roles) {
    roles = [body.roles as string];
  }

  try {
    const passwordHash = await Bun.password.hash(password);
    const userId = createUser({
      username,
      displayName,
      passwordHash,
      email,
      systemRole
    });

    // Assign roles
    for (const role of roles) {
      assignRoleToUser(userId, role);
    }

    return c.html(renderUserRows());
  } catch (error: any) {
    return c.html(`<tr class="table-danger"><td colspan="5">Error: ${error.message}</td></tr>`);
  }
});

users.get("/:id/edit", (c) => {
  const currentUser = c.get("user") as User;
  const id = Number(c.req.param("id"));
  const targetUser = getUserById(id);
  if (!targetUser) return c.redirect("/users");

  const userRoles = new Set(getUserRoles(id));
  const prefs = getUserPreferences(id);
  const allRoles = getAllMusicalRoles();
  const error = c.req.query("error") || "";

  return c.html(
    <Layout title={`Editar Usuario: ${targetUser.display_name}`} user={currentUser}>
      <div class="mb-4">
        <a href="/users" class="btn btn-outline btn-sm">← Volver a Usuarios</a>
      </div>

      {error && (
        <div class="alert alert-danger mb-6">
          ⚠️ {error}
        </div>
      )}

      <div class="max-w-3xl mx-auto">
        <div class="card">
          <div class="card-header">
            <h2>Editar Datos y Roles de {targetUser.display_name}</h2>
          </div>
          <div class="card-body">
            <form action={`/users/${id}/edit`} method="post" class="form">
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="editDisplayName">Nombre para Mostrar</label>
                  <input
                    type="text"
                    id="editDisplayName"
                    name="displayName"
                    value={targetUser.display_name}
                    required
                    class="form-control"
                  />
                </div>
                <div class="form-group">
                  <label for="editUsername">Usuario (@usuario)</label>
                  <input
                    type="text"
                    id="editUsername"
                    name="username"
                    value={targetUser.username}
                    required
                    class="form-control"
                  />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="editEmail">Correo Electrónico</label>
                  <input
                    type="email"
                    id="editEmail"
                    name="email"
                    value={targetUser.email || ""}
                    class="form-control"
                    placeholder="usuario@iglesia.org"
                  />
                </div>
                <div class="form-group">
                  <label for="editSystemRole">Rol del Sistema</label>
                  <select id="editSystemRole" name="systemRole" class="form-control">
                    <option value="musician" selected={targetUser.system_role === "musician"}>Músico</option>
                    <option value="admin" selected={targetUser.system_role === "admin"}>Administrador</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-4 border-t pt-6 mt-4">
                <div class="form-group">
                  <label for="editPrimaryRole">Instrumento / Rol Principal</label>
                  <select id="editPrimaryRole" name="primaryRoleId" class="form-control">
                    <option value="">-- Sin definir --</option>
                    {allRoles.map((r) => (
                      <option value={r.id} selected={prefs.primary_role_id === r.id}>
                        {translateMusicalRole(r.name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div class="form-group">
                  <label for="editSecondaryRole">Instrumento / Rol Secundario</label>
                  <select id="editSecondaryRole" name="secondaryRoleId" class="form-control">
                    <option value="">-- Ninguno --</option>
                    {allRoles.map((r) => (
                      <option value={r.id} selected={prefs.secondary_role_id === r.id}>
                        {translateMusicalRole(r.name)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label>Roles Musicales / de Servicio</label>
                <div class="checkbox-grid">
                  {AVAILABLE_ROLES.map((role) => (
                    <label class="checkbox-label">
                      <input type="checkbox" name="roles" value={role} checked={userRoles.has(role)} />
                      {translateMusicalRole(role)}
                    </label>
                  ))}
                </div>
              </div>

              <div class="form-group border-t pt-6 mt-4">
                <label for="editNewPassword">Nueva Contraseña (opcional — dejar vacío para mantener actual)</label>
                <input
                  type="password"
                  id="editNewPassword"
                  name="newPassword"
                  minlength={6}
                  autocomplete="new-password"
                  class="form-control"
                  placeholder="••••••••"
                />
              </div>

              <div class="flex flex-wrap gap-2 mt-4">
                <button type="submit" class="btn btn-primary">Guardar Cambios</button>
                <a href="/users" class="btn btn-outline">Cancelar</a>
              </div>
            </form>
          </div>
        </div>
      </div>
    </Layout>
  );
});

users.post("/:id/edit", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody({ all: true });

  const displayName = ((body.displayName as string) || "").trim();
  const username = ((body.username as string) || "").trim().replace(/^@+/, "");
  const email = ((body.email as string) || "").trim();
  const systemRole = body.systemRole === "admin" ? "admin" : "musician";
  const newPassword = ((body.newPassword as string) || "").trim();

  if (!displayName || !username) {
    return c.redirect(`/users/${id}/edit?error=` + encodeURIComponent("Nombre y usuario son obligatorios."));
  }
  if (newPassword && newPassword.length < 6) {
    return c.redirect(`/users/${id}/edit?error=` + encodeURIComponent("La nueva contraseña debe tener al menos 6 caracteres."));
  }

  let roles: string[] = [];
  if (Array.isArray(body.roles)) {
    roles = body.roles as string[];
  } else if (body.roles) {
    roles = [body.roles as string];
  }

  try {
    const updatePayload: {
      username: string;
      displayName: string;
      email: string;
      systemRole: "admin" | "musician";
      passwordHash?: string;
    } = {
      username,
      displayName,
      email,
      systemRole
    };

    if (newPassword) {
      updatePayload.passwordHash = await Bun.password.hash(newPassword);
    }

    updateUser(id, updatePayload);
    setUserRoles(id, roles);
    updateUserPreferences(id, {
      primary_role_id: (body.primaryRoleId as string) || null,
      secondary_role_id: (body.secondaryRoleId as string) || null
    });

    return c.redirect("/users?saved=1");
  } catch (error: any) {
    const msg = error?.message?.includes("UNIQUE")
      ? `El usuario @${username} ya existe.`
      : error?.message || "Error al actualizar el usuario.";
    return c.redirect(`/users/${id}/edit?error=` + encodeURIComponent(msg));
  }
});

users.post("/:id/password", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.parseBody();
  const newPassword = ((body.newPassword as string) || "").trim();

  if (newPassword.length < 6) {
    return c.redirect("/users?pwError=" + encodeURIComponent("La nueva contraseña debe tener al menos 6 caracteres."));
  }

  try {
    const passwordHash = await Bun.password.hash(newPassword);
    updateUser(id, { passwordHash });
    return c.redirect("/users?pwReset=1");
  } catch (error: any) {
    return c.redirect("/users?pwError=" + encodeURIComponent(error.message || "Error al actualizar la contraseña."));
  }
});

users.delete("/:id", (c) => {
  const id = Number(c.req.param("id"));
  try {
    deleteUser(id);
    return c.text(""); // Empty response to remove row
  } catch (error: any) {
    return c.text(`Error: ${error.message}`, 500);
  }
});

export default users;
