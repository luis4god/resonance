import { Hono } from "hono";
import { setCookie, deleteCookie } from "hono/cookie";
import { Layout } from "../components/Layout.tsx";
import { getUserByUsername } from "../models/user.ts";

const auth = new Hono();

auth.get("/login", (c) => {
  const error = c.req.query("error");
  return c.html(
    <Layout title="Iniciar Sesión">
      <div class="auth-wrapper">
        <div class="auth-card">
          <div class="auth-header">
            <h2>Bienvenido a Resonance</h2>
            <p>Inicia sesión para gestionar repertorios y alabanza en vivo</p>
          </div>
          {error && <div class="alert alert-danger">{error}</div>}
          <form action="/auth/login" method="post" class="auth-form">
            <div class="form-group">
              <label for="username">Usuario</label>
              <input
                type="text"
                id="username"
                name="username"
                required
                class="form-control"
                placeholder="ej. john"
              />
            </div>
            <div class="form-group">
              <label for="password">Contraseña</label>
              <input
                type="password"
                id="password"
                name="password"
                required
                class="form-control"
                placeholder="••••••••"
              />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Iniciar Sesión</button>
          </form>
          <div class="auth-footer">
            <p>Credenciales de prueba: <strong>john</strong> / <strong>password</strong> (Voz Líder)</p>
            <p>O <strong>admin</strong> / <strong>password</strong> (Administrador)</p>
          </div>
        </div>
      </div>
    </Layout>
  );
});

auth.post("/login", async (c) => {
  const body = await c.req.parseBody();
  const username = body.username as string;
  const password = body.password as string;

  const user = getUserByUsername(username);
  if (!user) {
    return c.redirect("/auth/login?error=Usuario+o+contrase%C3%B1a+inv%C3%A1lidos");
  }

  const isValid = await Bun.password.verify(password, user.password_hash);
  if (!isValid) {
    return c.redirect("/auth/login?error=Usuario+o+contrase%C3%B1a+inv%C3%A1lidos");
  }

  // Set cookie for session (valid for 30 days)
  setCookie(c, "session_user_id", String(user.id), {
    path: "/",
    httpOnly: true,
    maxAge: 30 * 24 * 60 * 60,
    sameSite: "Lax"
  });

  return c.redirect("/");
});

auth.post("/logout", (c) => {
  deleteCookie(c, "session_user_id", { path: "/" });
  return c.redirect("/auth/login");
});

export default auth;
