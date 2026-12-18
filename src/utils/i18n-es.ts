export const SYSTEM_ROLE_ES: Record<string, string> = {
  admin: "Administrador",
  musician: "Músico"
};

export const MUSICAL_ROLE_ES: Record<string, string> = {
  "Voice Leader": "Voz Líder",
  "Choir": "Coro",
  "Drummer": "Baterista",
  "Keyboardist": "Tecladista",
  "Bassist": "Bajista",
  "Guitar": "Guitarra",
  "Lead Guitar": "Guitarra Líder",
  "Sound Leader": "Líder de Sonido",
  "Multimedia Support": "Soporte Multimedia",
  "Backup Member": "Miembro de Apoyo"
};

export const SERVICE_STATUS_ES: Record<string, string> = {
  scheduled: "PROGRAMADO",
  live: "EN VIVO",
  completed: "FINALIZADO",
  cancelled: "CANCELADO"
};

export const SUGGESTION_STATUS_ES: Record<string, string> = {
  pending: "Pendiente",
  accepted: "Aceptada",
  rejected: "Rechazada"
};

export function translateSystemRole(role: string): string {
  return SYSTEM_ROLE_ES[role] || role;
}

export function translateMusicalRole(role: string): string {
  return MUSICAL_ROLE_ES[role] || role;
}

export function translateServiceStatus(status: string): string {
  return SERVICE_STATUS_ES[status] || status.toUpperCase();
}

export function translateSuggestionStatus(status: string): string {
  return SUGGESTION_STATUS_ES[status] || status;
}
