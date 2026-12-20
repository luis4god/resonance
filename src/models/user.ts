import db from "../db/connection.ts";

export interface User {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  system_role: "admin" | "musician";
  created_at: string;
  updated_at: string;
}

export interface UserWithPassword extends User {
  password_hash: string;
}

export function getAllUsers(): User[] {
  return db.query(`
    SELECT id, username, display_name, email, system_role, created_at, updated_at
    FROM users
    ORDER BY display_name ASC
  `).all() as User[];
}

export function getUserById(id: number): User | null {
  return db.query(`
    SELECT id, username, display_name, email, system_role, created_at, updated_at
    FROM users
    WHERE id = ?
  `).get(id) as User | null;
}

export function getUserByUsername(username: string): UserWithPassword | null {
  return db.query(`
    SELECT id, username, display_name, email, system_role, password_hash, created_at, updated_at
    FROM users
    WHERE username = ?
  `).get(username) as UserWithPassword | null;
}

export function createUser(data: {
  username: string;
  displayName: string;
  passwordHash: string;
  email?: string;
  systemRole?: "admin" | "musician";
}): number {
  const systemRole = data.systemRole || "musician";
  const stmt = db.prepare(`
    INSERT INTO users (username, display_name, password_hash, email, system_role)
    VALUES ($username, $displayName, $passwordHash, $email, $systemRole)
  `);
  const result = stmt.run({
    $username: data.username,
    $displayName: data.displayName,
    $passwordHash: data.passwordHash,
    $email: data.email || null,
    $systemRole: systemRole
  });
  return result.lastInsertRowid as number;
}

export function updateUser(id: number, data: {
  username?: string;
  displayName?: string;
  email?: string;
  systemRole?: "admin" | "musician";
  passwordHash?: string;
}): void {
  const sets: string[] = ["updated_at = datetime('now')"];
  const params: Record<string, any> = { $id: id };

  if (data.username !== undefined) {
    const cleanUser = data.username.trim().replace(/^@+/, "");
    if (!cleanUser) throw new Error("El nombre de usuario no puede estar vacío.");
    sets.push("username = $username");
    params["$username"] = cleanUser;
  }
  if (data.displayName !== undefined) {
    sets.push("display_name = $displayName");
    params["$displayName"] = data.displayName.trim();
  }
  if (data.email !== undefined) {
    sets.push("email = $email");
    params["$email"] = data.email || null;
  }
  if (data.systemRole !== undefined) {
    sets.push("system_role = $systemRole");
    params["$systemRole"] = data.systemRole;
  }
  if (data.passwordHash !== undefined) {
    sets.push("password_hash = $passwordHash");
    params["$passwordHash"] = data.passwordHash;
  }

  if (sets.length === 1) return; // Nothing to update

  db.prepare(`
    UPDATE users
    SET ${sets.join(", ")}
    WHERE id = $id
  `).run(params);
}

export function deleteUser(id: number): void {
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
}

// User Global Roles
export function getUserRoles(userId: number): string[] {
  const rows = db.query(`
    SELECT r.name
    FROM roles r
    JOIN user_roles ur ON ur.role_id = r.id
    WHERE ur.user_id = ?
  `).all(userId) as { name: string }[];
  return rows.map((r) => r.name);
}

export function assignRoleToUser(userId: number, roleName: string): void {
  const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
  if (!role) throw new Error(`Role ${roleName} does not exist.`);

  db.prepare(`
    INSERT OR IGNORE INTO user_roles (user_id, role_id)
    VALUES (?, ?)
  `).run(userId, role.id);
}

export function setUserRoles(userId: number, roleNames: string[]): void {
  db.transaction(() => {
    db.prepare("DELETE FROM user_roles WHERE user_id = ?").run(userId);
    for (const roleName of roleNames) {
      const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
      if (role) {
        db.prepare("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)").run(userId, role.id);
      }
    }
  })();
}

export function removeRoleFromUser(userId: number, roleName: string): void {
  const role = db.query("SELECT id FROM roles WHERE name = ?").get(roleName) as { id: number } | null;
  if (!role) return;

  db.prepare(`
    DELETE FROM user_roles
    WHERE user_id = ? AND role_id = ?
  `).run(userId, role.id);
}
