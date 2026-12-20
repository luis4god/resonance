import type { FC } from "hono/jsx";
import type { User } from "../models/user.ts";
import { translateSystemRole } from "../utils/i18n-es.ts";

interface NavProps {
  user: User;
}

const NavLinks: FC<{ isAdmin: boolean }> = ({ isAdmin }) => (
  <ul>
    <li>
      <a href="/" class="nav-link">
        <span class="nav-icon" aria-hidden="true">📊</span>
        <span class="nav-text">Inicio</span>
      </a>
    </li>
    <li>
      <a href="/services" class="nav-link">
        <span class="nav-icon" aria-hidden="true">📅</span>
        <span class="nav-text">Servicios</span>
      </a>
    </li>
    <li>
      <a href="/songs" class="nav-link">
        <span class="nav-icon" aria-hidden="true">🎵</span>
        <span class="nav-text">Canciones</span>
      </a>
    </li>
    <li>
      <a href="/bands" class="nav-link">
        <span class="nav-icon" aria-hidden="true">🎸</span>
        <span class="nav-text">Bandas</span>
      </a>
    </li>
    <li>
      <a href="/analytics" class="nav-link">
        <span class="nav-icon" aria-hidden="true">📈</span>
        <span class="nav-text">Analíticas</span>
      </a>
    </li>
    {isAdmin && (
      <>
        <li>
          <a href="/users" class="nav-link">
            <span class="nav-icon" aria-hidden="true">👥</span>
            <span class="nav-text">Usuarios</span>
          </a>
        </li>
        <li>
          <a href="/backup" class="nav-link">
            <span class="nav-icon" aria-hidden="true">💾</span>
            <span class="nav-text">Respaldo DB</span>
          </a>
        </li>
      </>
    )}
    <li>
      <a href="/profile" class="nav-link">
        <span class="nav-icon" aria-hidden="true">⚙️</span>
        <span class="nav-text">Mi Perfil</span>
      </a>
    </li>
  </ul>
);

export const Nav: FC<NavProps> = ({ user }) => {
  const isAdmin = user.system_role === "admin";

  return (
    <aside class="sidebar" id="desktop-sidebar" aria-label="Navegación principal">
      <div class="sidebar-brand">
        <div class="sidebar-brand-title">
          <span class="brand-logo" aria-hidden="true">🎚️</span>
          <span class="brand-name">Resonance</span>
        </div>
        <button
          type="button"
          id="sidebar-collapse-btn"
          class="sidebar-toggle-btn"
          aria-label="Ocultar panel izquierdo"
          title="Ocultar panel izquierdo"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
      </div>
      <nav class="sidebar-nav">
        <NavLinks isAdmin={isAdmin} />
      </nav>
      <div class="sidebar-footer">
        <span class="church-name">ICEM · Alabanza</span>
      </div>
    </aside>
  );
};

export const MobileDrawer: FC<NavProps> = ({ user }) => {
  const isAdmin = user.system_role === "admin";

  return (
    <div class="Drawer" id="mobile-drawer" {...({ popover: "manual" } as any)}>
      <div class="Drawer-scroller">
        <nav class="Drawer-sheet" aria-label="Navegación móvil" tabindex={-1}>
          <div class="drawer-header">
            <div class="sidebar-brand" style="margin-bottom: 0;">
              <span class="brand-logo" aria-hidden="true">🎚️</span>
              <span class="brand-name">Resonance</span>
            </div>
            <button
              type="button"
              id="drawer-close"
              class="drawer-close-btn"
              aria-label="Cerrar menú de navegación"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="sidebar-nav drawer-nav">
            <NavLinks isAdmin={isAdmin} />
          </div>

          <div class="drawer-footer">
            <div class="drawer-user-summary">
              <div class="avatar">{user.display_name.charAt(0)}</div>
              <div class="user-details" style="display: flex;">
                <span class="user-name">{user.display_name}</span>
                <span class="user-role-badge">{translateSystemRole(user.system_role)}</span>
              </div>
            </div>
            <form action="/auth/logout" method="post">
              <button type="submit" class="btn btn-outline btn-sm btn-block">Cerrar sesión</button>
            </form>
            <div class="sidebar-footer" style="margin-top: 0.75rem;">
              <span class="church-name">ICEM · Alabanza</span>
            </div>
          </div>
        </nav>
      </div>
    </div>
  );
};

export const MobileBottomNav: FC<NavProps> = ({ user }) => {
  const isAdmin = user.system_role === "admin";

  return (
    <nav class="mobile-bottom-nav" aria-label="Navegación rápida móvil">
      <a href="/" class="bottom-nav-link">
        <span class="bottom-nav-icon" aria-hidden="true">📊</span>
        <span class="bottom-nav-label">Inicio</span>
      </a>
      <a href="/services" class="bottom-nav-link">
        <span class="bottom-nav-icon" aria-hidden="true">📅</span>
        <span class="bottom-nav-label">Servicios</span>
      </a>
      <a href="/songs" class="bottom-nav-link">
        <span class="bottom-nav-icon" aria-hidden="true">🎵</span>
        <span class="bottom-nav-label">Canciones</span>
      </a>
      <a href="/bands" class="bottom-nav-link">
        <span class="bottom-nav-icon" aria-hidden="true">🎸</span>
        <span class="bottom-nav-label">Bandas</span>
      </a>
      {isAdmin && (
        <a href="/users" class="bottom-nav-link">
          <span class="bottom-nav-icon" aria-hidden="true">👥</span>
          <span class="bottom-nav-label">Usuarios</span>
        </a>
      )}
    </nav>
  );
};
