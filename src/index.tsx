import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { websocket } from "hono/bun";
import { authMiddleware } from "./middleware/auth.ts";

// Import routers
import authRouter from "./routes/auth.tsx";
import dashboardRouter from "./routes/dashboard.tsx";
import usersRouter from "./routes/users.tsx";
import bandsRouter from "./routes/bands.tsx";
import songsRouter from "./routes/songs.tsx";
import servicesRouter from "./routes/services.tsx";
import liveRouter from "./routes/live.tsx";
import projectionRouter from "./routes/projection.tsx";
import preferencesRouter from "./routes/preferences.ts";
import profileRouter from "./routes/profile.tsx";
import analyticsRouter from "./routes/analytics.tsx";
import backupRouter from "./routes/backup.tsx";

// Import WebSocket handler
import { liveWebSocketHandler } from "./services/live-sync.ts";

const app = new Hono();

// Global Middleware
app.use("*", authMiddleware);

// Serve Static Files (CSS, JS)
app.use("/static/*", serveStatic({ root: "./src" }));

// Mount Routers
app.route("/auth", authRouter);
app.route("/", dashboardRouter);
app.route("/users", usersRouter);
app.route("/bands", bandsRouter);
app.route("/songs", songsRouter);
app.route("/services", servicesRouter);
app.route("/", liveRouter);
app.route("/", projectionRouter);
app.route("/api/preferences", preferencesRouter);
app.route("/profile", profileRouter);
app.route("/analytics", analyticsRouter);
app.route("/backup", backupRouter);

// Mount WebSockets
app.get("/ws", liveWebSocketHandler);

// Start Server
export default {
  port: 3000,
  fetch: app.fetch,
  websocket
};
