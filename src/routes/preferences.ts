import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.ts";
import { getUserPreferences, updateUserPreferences } from "../models/user-preference.ts";
import type { User } from "../models/user.ts";

const preferences = new Hono();

preferences.use("*", requireAuth);

preferences.get("/", (c) => {
  const user = c.get("user") as User;
  return c.json(getUserPreferences(user.id));
});

async function handleSavePreferences(c: any) {
  const user = c.get("user") as User;
  try {
    const body = await c.req.json();
    const updated = updateUserPreferences(user.id, body || {});
    return c.json(updated);
  } catch (err: any) {
    return c.json({ error: err?.message || "Preferencias inválidas" }, 400);
  }
}

preferences.patch("/", handleSavePreferences);
preferences.post("/", handleSavePreferences);

export default preferences;
