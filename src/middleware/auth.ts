import type { Context, Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { getUserById } from "../models/user.ts";

export async function authMiddleware(c: Context, next: Next) {
  const userIdStr = getCookie(c, "session_user_id");

  if (userIdStr) {
    const userId = Number(userIdStr);
    const user = getUserById(userId);
    if (user) {
      c.set("user", user);
    }
  }

  await next();
}

export function requireAuth(c: Context, next: Next) {
  const user = c.get("user");
  if (!user) {
    // If HTMX request, return unauthorized fragment
    if (c.req.header("HX-Request")) {
      c.header("HX-Redirect", "/auth/login");
      return c.html("<div>Redirigiendo al inicio de sesión...</div>");
    }
    return c.redirect("/auth/login");
  }
  return next();
}

export function requireAdmin(c: Context, next: Next) {
  const user = c.get("user");
  if (!user || user.system_role !== "admin") {
    if (c.req.header("HX-Request")) {
      return c.html(`<div class="alert alert-danger">Error: Se requieren permisos de administrador.</div>`);
    }
    return c.text("No autorizado. Se requieren permisos de administrador.", 403);
  }
  return next();
}
