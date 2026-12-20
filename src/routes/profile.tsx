import { Hono } from "hono";
import { Layout } from "../components/Layout.tsx";
import { requireAuth } from "../middleware/auth.ts";
import {
  getAllMusicalRoles,
  getUserPreferences,
  updateUserPreferences
} from "../models/user-preference.ts";
import { translateMusicalRole, translateSystemRole } from "../utils/i18n-es.ts";
import { getUserByUsername, updateUser, type User } from "../models/user.ts";

const profile = new Hono();

profile.use("*", requireAuth);

const FONT_SCALE_OPTIONS = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7];
const CHORD_SCALE_OPTIONS = [0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0];

profile.get("/", (c) => {
  const user = c.get("user") as User;
  const prefs = getUserPreferences(user.id);
  const roles = getAllMusicalRoles();
  const saved = c.req.query("saved") === "1";
  const pwSaved = c.req.query("pwSaved") === "1";
  const pwError = c.req.query("pwError") || "";

  return c.html(
    <Layout title="Mi Perfil y Preferencias" user={user}>
      {saved && (
        <div class="alert alert-success mb-6">
          ✅ Tus instrumentos y preferencias de vista se guardaron correctamente.
        </div>
      )}
      {pwSaved && (
        <div class="alert alert-success mb-6">
          🔒 Tu contraseña se actualizó correctamente.
        </div>
      )}
      {pwError && (
        <div class="alert alert-danger mb-6">
          ⚠️ {pwError}
        </div>
      )}

      <div class="max-w-3xl mx-auto">
        <div class="card mb-6">
          <div class="card-header flex justify-between align-center flex-wrap gap-2">
            <div>
              <h2>{user.display_name}</h2>
              <span class="text-secondary text-sm">@{user.username} · {translateSystemRole(user.system_role)}</span>
            </div>
            <div class="flex flex-wrap gap-2">
              {prefs.primary_role_name && (
                <span class="badge badge-primary">
                  ★ Principal: {translateMusicalRole(prefs.primary_role_name)}
                </span>
              )}
              {prefs.secondary_role_name && (
                <span class="badge badge-info">
                  Secundario: {translateMusicalRole(prefs.secondary_role_name)}
                </span>
              )}
            </div>
          </div>

          <div class="card-body">
            <form action="/profile" method="post" class="form">
              <h3 class="mb-2">🎸 Instrumentos / Roles Musicales</h3>
              <p class="text-secondary text-sm mb-4">
                Define tu instrumento principal y uno secundario (opcional). Esto ayuda al equipo al armar bandas o cubrir reemplazos.
              </p>

              <div class="grid grid-cols-2 gap-4 mb-6">
                <div class="form-group">
                  <label for="primaryRoleId">Instrumento / Rol Principal</label>
                  <select id="primaryRoleId" name="primaryRoleId" class="form-control">
                    <option value="">-- Sin definir --</option>
                    {roles.map((r) => (
                      <option value={r.id} selected={prefs.primary_role_id === r.id}>
                        {translateMusicalRole(r.name)}
                      </option>
                    ))}
                  </select>
                </div>

                <div class="form-group">
                  <label for="secondaryRoleId">Instrumento / Rol Secundario (opcional)</label>
                  <select id="secondaryRoleId" name="secondaryRoleId" class="form-control">
                    <option value="">-- Ninguno --</option>
                    {roles.map((r) => (
                      <option value={r.id} selected={prefs.secondary_role_id === r.id}>
                        {translateMusicalRole(r.name)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div class="border-t pt-6 mt-4">
                <h3 class="mb-2">📱 Preferencias de Escenario y Pantalla</h3>
                <p class="text-secondary text-sm mb-4">
                  Estas preferencias se sincronizan con tu cuenta y se aplican automáticamente en cualquier tablet o celular.
                </p>

                <div class="grid grid-cols-2 gap-4">
                  <div class="form-group">
                    <label for="prefTheme">Tema de Pantalla</label>
                    <select id="prefTheme" name="theme" class="form-control">
                      <option value="dark" selected={prefs.theme === "dark"}>🌙 Oscuro (Estándar)</option>
                      <option value="oled" selected={prefs.theme === "oled"}>⬛ Negro OLED (Escenario)</option>
                      <option value="light" selected={prefs.theme === "light"}>☀️ Claro (Día / Exteriores)</option>
                    </select>
                  </div>

                  <div class="form-group">
                    <label for="prefCapo">Capo Local por Defecto</label>
                    <select id="prefCapo" name="liveCapo" class="form-control">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((cVal) => (
                        <option value={cVal} selected={prefs.live_capo === cVal}>
                          Capo {cVal} {cVal === 0 ? "(Sin capo)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div class="form-group">
                    <label for="prefFontScale">Tamaño de Letra</label>
                    <select id="prefFontScale" name="liveFontScale" class="form-control">
                      {FONT_SCALE_OPTIONS.map((v) => (
                        <option value={v} selected={Math.round(prefs.live_font_scale * 10) === Math.round(v * 10)}>
                          {Math.round(v * 100)}%{v === 1.0 ? " (Estándar)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div class="form-group">
                    <label for="prefChordScale">Tamaño de Acordes</label>
                    <select id="prefChordScale" name="liveChordScale" class="form-control">
                      {CHORD_SCALE_OPTIONS.map((v) => (
                        <option value={v} selected={Math.round(prefs.live_chord_scale * 10) === Math.round(v * 10)}>
                          {Math.round(v * 100)}%{v === 1.0 ? " (Estándar)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div class="grid gap-3 mt-4 mb-6">
                  <label class="checkbox-label flex items-center gap-2 text-sm">
                    <input type="checkbox" name="liveTwoCols" value="1" checked={prefs.live_two_cols === 1} />
                    Activar vista en 2 columnas en tablets
                  </label>
                  <label class="checkbox-label flex items-center gap-2 text-sm">
                    <input type="checkbox" name="liveHideChords" value="1" checked={prefs.live_hide_chords === 1} />
                    Modo Solo Letra (ocultar acordes — ideal para voces y coro)
                  </label>
                  <label class="checkbox-label flex items-center gap-2 text-sm">
                    <input type="checkbox" name="liveNashville" value="1" checked={prefs.live_nashville === 1} />
                    Mostrar acordes en Números Nashville (1-4-5)
                  </label>
                  <label class="checkbox-label flex items-center gap-2 text-sm">
                    <input type="checkbox" name="sidebarCollapsed" value="1" checked={prefs.sidebar_collapsed === 1} />
                    Ocultar panel izquierdo de navegación al iniciar
                  </label>
                </div>
              </div>

              <button type="submit" class="btn btn-primary btn-block">
                Guardar Preferencias
              </button>
            </form>
          </div>
        </div>

        {/* Change Password Card */}
        <div class="card" id="cambiar-contrasena">
          <div class="card-header">
            <h2>🔒 Cambiar Contraseña</h2>
          </div>
          <div class="card-body">
            <form action="/profile/password" method="post" class="form">
              <div class="form-group">
                <label for="currentPassword">Contraseña Actual</label>
                <input
                  type="password"
                  id="currentPassword"
                  name="currentPassword"
                  required
                  autocomplete="current-password"
                  class="form-control"
                  placeholder="••••••••"
                />
              </div>
              <div class="grid grid-cols-2 gap-4">
                <div class="form-group">
                  <label for="newPassword">Nueva Contraseña</label>
                  <input
                    type="password"
                    id="newPassword"
                    name="newPassword"
                    required
                    minlength={6}
                    autocomplete="new-password"
                    class="form-control"
                    placeholder="Mínimo 6 caracteres"
                  />
                </div>
                <div class="form-group">
                  <label for="confirmPassword">Confirmar Nueva Contraseña</label>
                  <input
                    type="password"
                    id="confirmPassword"
                    name="confirmPassword"
                    required
                    minlength={6}
                    autocomplete="new-password"
                    class="form-control"
                    placeholder="Repite la nueva contraseña"
                  />
                </div>
              </div>
              <button type="submit" class="btn btn-outline-primary btn-block">
                Actualizar Contraseña
              </button>
            </form>
          </div>
        </div>
      </div>
    </Layout>
  );
});

profile.post("/", async (c) => {
  const user = c.get("user") as User;
  const body = await c.req.parseBody();

  updateUserPreferences(user.id, {
    primary_role_id: (body.primaryRoleId as string) || null,
    secondary_role_id: (body.secondaryRoleId as string) || null,
    theme: (body.theme as string) || "dark",
    live_font_scale: Number(body.liveFontScale || 1.0),
    live_chord_scale: Number(body.liveChordScale || 1.0),
    live_capo: Number(body.liveCapo || 0),
    live_two_cols: body.liveTwoCols === "1" ? 1 : 0,
    live_hide_chords: body.liveHideChords === "1" ? 1 : 0,
    live_nashville: body.liveNashville === "1" ? 1 : 0,
    sidebar_collapsed: body.sidebarCollapsed === "1" ? 1 : 0
  });

  return c.redirect("/profile?saved=1");
});

profile.post("/password", async (c) => {
  const user = c.get("user") as User;
  const body = await c.req.parseBody();
  const currentPassword = (body.currentPassword as string) || "";
  const newPassword = (body.newPassword as string) || "";
  const confirmPassword = (body.confirmPassword as string) || "";

  if (!currentPassword || !newPassword) {
    return c.redirect("/profile?pwError=" + encodeURIComponent("Completa todos los campos de contraseña."));
  }
  if (newPassword.length < 6) {
    return c.redirect("/profile?pwError=" + encodeURIComponent("La nueva contraseña debe tener al menos 6 caracteres."));
  }
  if (newPassword !== confirmPassword) {
    return c.redirect("/profile?pwError=" + encodeURIComponent("La nueva contraseña y su confirmación no coinciden."));
  }

  const dbUser = getUserByUsername(user.username);
  if (!dbUser) {
    return c.redirect("/profile?pwError=" + encodeURIComponent("Usuario no encontrado."));
  }

  const isCurrentValid = await Bun.password.verify(currentPassword, dbUser.password_hash);
  if (!isCurrentValid) {
    return c.redirect("/profile?pwError=" + encodeURIComponent("La contraseña actual es incorrecta."));
  }

  const passwordHash = await Bun.password.hash(newPassword);
  updateUser(user.id, { passwordHash });

  return c.redirect("/profile?pwSaved=1");
});

export default profile;
