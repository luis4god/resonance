import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth, requireAdmin } from "../middleware/auth.ts";
import { getAllUsers, createUser, assignRoleToUser, getUserRoles, deleteUser } from "../models/user.ts";
import { getAllUserInstrumentsMap } from "../models/user-preference.ts";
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
              <button
                class="btn btn-danger btn-sm"
                hx-delete={`/users/${u.id}`}
                hx-target={`#user-row-${u.id}`}
                hx-swap="outerHTML"
                hx-confirm={`¿Seguro que deseas eliminar al usuario ${u.display_name}?`}
              >
                Eliminar
              </button>
            </td>
          </tr>
        );
      })}
    </>
  );
}

users.get("/", (c) => {
  const user = c.get("user") as User;
  return c.html(
    <Layout title="Gestión de Usuarios" user={user}>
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
  const body = await c.req.parseBody();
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
