import { Hono } from "hono";
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import db, { closeDatabase, dbPath, reloadDatabase } from "../db/connection.ts";
import { migrate } from "../db/migrate.ts";
import { Layout } from "../components/Layout.tsx";
import { requireAdmin, requireAuth } from "../middleware/auth.ts";
import type { User } from "../models/user.ts";

const backup = new Hono();

backup.use("*", requireAuth);
backup.use("*", requireAdmin);

const REQUIRED_TABLES = ["users", "roles", "songs", "bands", "services", "setlists", "setlist_items"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getTimestampSlug(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function getDbStats() {
  let fileSize = 0;
  try {
    fileSize = statSync(dbPath).size;
  } catch {
    fileSize = 0;
  }
  const songsCount = (db.query("SELECT COUNT(*) as c FROM songs").get() as { c: number }).c;
  const servicesCount = (db.query("SELECT COUNT(*) as c FROM services").get() as { c: number }).c;
  const bandsCount = (db.query("SELECT COUNT(*) as c FROM bands").get() as { c: number }).c;
  const usersCount = (db.query("SELECT COUNT(*) as c FROM users").get() as { c: number }).c;
  const setlistItemsCount = (db.query("SELECT COUNT(*) as c FROM setlist_items").get() as { c: number }).c;

  return { fileSize, songsCount, servicesCount, bandsCount, usersCount, setlistItemsCount };
}

backup.get("/", (c) => {
  const user = c.get("user") as User;
  const stats = getDbStats();
  const imported = c.req.query("imported") === "1";
  const backupFile = c.req.query("bak") || "";
  const error = c.req.query("error") || "";

  return c.html(
    <Layout title="Respaldo de Base de Datos" user={user}>
      {imported && (
        <div class="alert alert-success mb-6">
          ✅ Base de datos importada y restaurada correctamente.
          {backupFile && (
            <span class="block text-xs mt-1">
              Respaldo automático previo guardado en: <code>{backupFile}</code>
            </span>
          )}
        </div>
      )}
      {error && (
        <div class="alert alert-danger mb-6">
          ⚠️ {error}
        </div>
      )}

      {/* Current DB Summary */}
      <div class="card mb-6">
        <div class="card-header">
          <h2>Estado Actual de la Base de Datos</h2>
        </div>
        <div class="card-body">
          <div class="analytics-kpi-grid">
            <div class="kpi-card">
              <div class="kpi-label">Tamaño del archivo</div>
              <div class="kpi-value">{formatBytes(stats.fileSize)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Canciones</div>
              <div class="kpi-value">{stats.songsCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Servicios</div>
              <div class="kpi-value">{stats.servicesCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Bandas</div>
              <div class="kpi-value">{stats.bandsCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Usuarios</div>
              <div class="kpi-value">{stats.usersCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Repertorios (ítems)</div>
              <div class="kpi-value">{stats.setlistItemsCount}</div>
            </div>
          </div>
          <p class="text-xs text-secondary mt-4">
            Ubicación local: <code>{dbPath}</code>
          </p>
        </div>
      </div>

      <div class="two-col-grid">
        {/* Export Card */}
        <div class="card">
          <div class="card-header">
            <h2>⬇️ Exportar Base de Datos</h2>
          </div>
          <div class="card-body flex flex-column gap-4">
            <p class="text-sm text-secondary">
              Genera una copia limpia, compactada y consistente (sin archivos WAL pendientes) de toda la base de datos{" "}
              <strong>Resonance</strong>: canciones, tonos de banda, servicios, repertorios, puentes armónicos, bandas y usuarios.
            </p>
            <div class="flex flex-wrap gap-2">
              <a href="/backup/export" class="btn btn-primary">
                ⬇️ Descargar Respaldo Completo (.db)
              </a>
              <a href="/backup/export-songs" class="btn btn-outline">
                🎵 Exportar Solo Canciones (.json)
              </a>
            </div>
            <p class="text-xs text-secondary">
              Consejo: guarda periódicamente el archivo <code>.db</code> en Google Drive o en un disco externo. El archivo{" "}
              <code>.json</code> solo contiene canciones (sin usuarios ni contraseñas).
            </p>
          </div>
        </div>

        {/* Import Card */}
        <div class="card">
          <div class="card-header">
            <h2>⬆️ Importar / Restaurar Base de Datos</h2>
          </div>
          <div class="card-body">
            <div class="alert alert-info mb-4 text-sm">
              🛡️ <strong>Protección automática:</strong> antes de reemplazar la base de datos, Resonance valida la integridad del archivo subido (<code>PRAGMA integrity_check</code> y tablas requeridas) y guarda un respaldo automático <code>.bak</code> de la base actual.
            </div>
            <form
              action="/backup/import"
              method="post"
              enctype="multipart/form-data"
              class="form"
            >
              <div class="form-group">
                <label for="dbFile">Seleccionar archivo SQLite (.db / .sqlite)</label>
                <input
                  type="file"
                  id="dbFile"
                  name="dbFile"
                  accept=".db,.sqlite,.sqlite3"
                  required
                  class="form-control"
                />
              </div>
              <div class="form-group">
                <label class="checkbox-label">
                  <input type="checkbox" name="confirmReplace" value="1" required />
                  <span>Entiendo que esto reemplazará los datos actuales con el archivo seleccionado.</span>
                </label>
              </div>
              <button type="submit" class="btn btn-warning btn-block">
                ⬆️ Importar y Restaurar DB
              </button>
            </form>
          </div>
        </div>
      </div>
    </Layout>
  );
});

// Export full SQLite DB using atomic VACUUM INTO snapshot
backup.get("/export", (c) => {
  const slug = getTimestampSlug();
  const tmpFile = join(tmpdir(), `resonance-export-${Date.now()}.db`);

  try {
    // SQLite VACUUM INTO creates a clean, WAL-free, self-contained snapshot
    const escapedPath = tmpFile.replace(/'/g, "''");
    db.run(`VACUUM INTO '${escapedPath}'`);
    const bytes = readFileSync(tmpFile);
    try {
      unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="resonance-backup-${slug}.db"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "no-store"
      }
    });
  } catch (err: any) {
    try {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    } catch {
      // ignore
    }
    return c.redirect(
      `/backup?error=` + encodeURIComponent(`Error al exportar la base de datos: ${err?.message || err}`)
    );
  }
});

// Export songs-only JSON (safe to share / commit without user credentials)
backup.get("/export-songs", (c) => {
  const slug = getTimestampSlug();
  const songs = db
    .query("SELECT id, title, artist, song_key, tempo, chordpro_content, created_at, updated_at FROM songs ORDER BY title ASC")
    .all();

  const payload = JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      app: "Resonance",
      count: songs.length,
      songs
    },
    null,
    2
  );

  return new Response(payload, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="resonance-songs-${slug}.json"`,
      "Cache-Control": "no-store"
    }
  });
});

// Import & hot-swap SQLite DB with strict validation and automatic rollback backup
backup.post("/import", async (c) => {
  const body = await c.req.parseBody();
  if (body.confirmReplace !== "1") {
    return c.redirect("/backup?error=" + encodeURIComponent("Debes confirmar el reemplazo antes de importar."));
  }

  const file = body.dbFile;
  if (!file || typeof file === "string") {
    return c.redirect("/backup?error=" + encodeURIComponent("No se recibió ningún archivo de base de datos."));
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength < 100) {
    return c.redirect("/backup?error=" + encodeURIComponent("El archivo es demasiado pequeño para ser una base de datos SQLite válida."));
  }

  // Verify SQLite magic header ("SQLite format 3\0")
  const header = new TextDecoder().decode(bytes.slice(0, 16));
  if (header !== "SQLite format 3\0") {
    return c.redirect("/backup?error=" + encodeURIComponent("El archivo subido no es una base de datos SQLite válida."));
  }

  const stagedPath = join(tmpdir(), `resonance-import-${Date.now()}.db`);
  const safetyBakName = `resonance.db.pre-import-${getTimestampSlug()}.bak`;
  const safetyBakPath = `${dbPath}.pre-import-${getTimestampSlug()}.bak`;

  try {
    writeFileSync(stagedPath, bytes);

    // 1. Validate staged DB integrity & schema
    const testDb = new Database(stagedPath, { readonly: true });
    try {
      const integrity = testDb.query("PRAGMA integrity_check").get() as { integrity_check: string } | null;
      if (!integrity || integrity.integrity_check !== "ok") {
        throw new Error("El archivo falló la verificación de integridad de SQLite.");
      }

      const existingTables = new Set(
        (testDb.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
          (r) => r.name
        )
      );
      const missing = REQUIRED_TABLES.filter((t) => !existingTables.has(t));
      if (missing.length > 0) {
        throw new Error(`Faltan tablas requeridas de Resonance: ${missing.join(", ")}`);
      }
    } finally {
      testDb.close(false);
    }

    // 2. Create automatic safety snapshot of current live DB before replacing
    const escapedBak = safetyBakPath.replace(/'/g, "''");
    db.run(`VACUUM INTO '${escapedBak}'`);

    // 3. Hot-swap live DB cleanly
    closeDatabase();
    try {
      for (const suffix of ["-wal", "-shm"]) {
        const sidecar = `${dbPath}${suffix}`;
        if (existsSync(sidecar)) unlinkSync(sidecar);
      }
      copyFileSync(stagedPath, dbPath);
      reloadDatabase();
      // Ensure any incremental columns exist if restoring an older backup
      await migrate();
    } catch (swapErr) {
      // Automatic rollback from safety backup
      if (existsSync(safetyBakPath)) {
        copyFileSync(safetyBakPath, dbPath);
      }
      reloadDatabase();
      throw swapErr;
    }

    return c.redirect(`/backup?imported=1&bak=${encodeURIComponent(safetyBakName)}`);
  } catch (err: any) {
    return c.redirect(
      `/backup?error=` + encodeURIComponent(`Error al importar la base de datos: ${err?.message || err}`)
    );
  } finally {
    try {
      if (existsSync(stagedPath)) unlinkSync(stagedPath);
    } catch {
      // ignore
    }
  }
});

export default backup;
