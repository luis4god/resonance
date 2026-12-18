import type { FC } from "hono/jsx";
import type { User } from "../models/user.ts";
import { getUserPreferences } from "../models/user-preference.ts";
import { Nav, MobileDrawer, MobileBottomNav } from "./Nav.tsx";
import { translateSystemRole } from "../utils/i18n-es.ts";

interface LayoutProps {
  title?: string;
  user?: User;
  children: any;
}

const THEME_COLORS: Record<string, string> = {
  dark: "#090d16",
  oled: "#000000",
  light: "#f8fafc"
};

export const Layout: FC<LayoutProps> = ({ title = "Resonance", user, children }) => {
  const prefs = user ? getUserPreferences(user.id) : null;
  const initialTheme = prefs?.theme || "dark";
  const initialThemeColor = THEME_COLORS[initialTheme] || "#090d16";
  const initialSidebarCollapsed = prefs?.sidebar_collapsed === 1;

  return (
    <html
      lang="es"
      data-theme={initialTheme}
      class={initialSidebarCollapsed ? "sidebar-collapsed" : undefined}
    >
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <meta name="theme-color" content={initialThemeColor} id="meta-theme-color" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Resonance" />
        <link rel="manifest" href="/static/manifest.webmanifest" />
        <link rel="icon" type="image/svg+xml" href="/static/icons/icon.svg" />
        <link rel="apple-touch-icon" href="/static/icons/icon.svg" />
        <title>{title}</title>

        {/* Anti-flash localStorage fallback only when unauthenticated */}
        {!user && (
          <script dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('resonance.theme');if(t==='oled'||t==='light'||t==='dark'){document.documentElement.dataset.theme=t;var m=document.getElementById('meta-theme-color');if(m)m.content=t==='oled'?'#000000':t==='light'?'#f8fafc':'#090d16';}}catch(e){}})();`
          }} />
        )}

        {/* Google Fonts */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="true" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@400;500;600;700&family=Fira+Code:wght@400;500&display=swap" rel="stylesheet" />

        {/* HTMX & HTMX Extensions */}
        <script src="https://unpkg.com/htmx.org@1.9.12"></script>
        <script src="https://unpkg.com/htmx.org/dist/ext/ws.js"></script>

        {/* Custom Style & Client Script */}
        <link rel="stylesheet" href="/static/css/style.css" />
        <script src="/static/js/app.js" defer></script>
      </head>
      <body data-authenticated={user ? "1" : "0"}>
        {user && <MobileDrawer user={user} />}
        <div class="app-container">
          {user && <Nav user={user} />}
          <main class={user ? "main-content" : "main-content full-width"}>
            <header class="top-header">
              <div class="header-title-container">
                {user && (
                  <>
                    <button
                      type="button"
                      id="drawer-open"
                      class="drawer-toggle-btn"
                      aria-label="Abrir menú de navegación"
                      aria-expanded="false"
                      aria-controls="mobile-drawer"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <path d="M4 6h16M4 12h16M4 18h16" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      id="sidebar-expand-btn"
                      class="sidebar-expand-btn"
                      aria-label="Mostrar panel izquierdo"
                      title="Mostrar panel izquierdo"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M9 18l6-6-6-6" />
                      </svg>
                    </button>
                  </>
                )}
                <h1 class="page-title">{title}</h1>
              </div>
              {user && (
                <div class="header-right-actions">
                  <button
                    type="button"
                    class="theme-toggle-btn"
                    data-theme-toggle
                    aria-label="Cambiar tema de pantalla"
                    title="Cambiar tema (Oscuro / OLED / Claro)"
                  >
                    <span data-theme-label>🌙 Oscuro</span>
                  </button>
                  <div class="user-profile">
                    <a href="/profile" class="flex items-center gap-2 text-primary" title="Mi Perfil y Preferencias">
                      <div class="avatar">{user.display_name.charAt(0)}</div>
                      <div class="user-details">
                        <span class="user-name">{user.display_name}</span>
                        <span class="user-role-badge">{translateSystemRole(user.system_role)}</span>
                      </div>
                    </a>
                    <form action="/auth/logout" method="post" class="logout-form">
                      <button type="submit" class="btn btn-outline btn-sm">Salir</button>
                    </form>
                  </div>
                </div>
              )}
            </header>
            <div class="page-body">
              {children}
            </div>
          </main>
        </div>
        {user && <MobileBottomNav user={user} />}
      </body>
    </html>
  );
};
