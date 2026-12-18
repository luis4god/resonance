import db from "./connection.ts";

export async function seed() {
  console.log("Seeding database...");

  try {
    // 1. Clear existing data in correct order due to foreign keys
    db.run("DELETE FROM live_sessions");
    db.run("DELETE FROM rotation_log");
    db.run("DELETE FROM setlist_suggestions");
    db.run("DELETE FROM setlist_items");
    db.run("DELETE FROM setlists");
    db.run("DELETE FROM services");
    db.run("DELETE FROM songs");
    db.run("DELETE FROM sound_team_members");
    db.run("DELETE FROM sound_teams");
    db.run("DELETE FROM band_members");
    db.run("DELETE FROM bands");
    db.run("DELETE FROM user_roles");
    db.run("DELETE FROM roles");
    db.run("DELETE FROM users");

    // Reset sqlite autoincrement sequences
    db.run("DELETE FROM sqlite_sequence");

    // 2. Insert Roles
    const roles = [
      "Voice Leader",
      "Choir",
      "Drummer",
      "Keyboardist",
      "Bassist",
      "Guitar",
      "Lead Guitar",
      "Sound Leader",
      "Multimedia Support",
      "Backup Member"
    ];

    const insertRole = db.prepare("INSERT INTO roles (name) VALUES (?)");
    const roleIds: Record<string, number> = {};
    for (const role of roles) {
      insertRole.run(role);
      const row = db.query("SELECT id FROM roles WHERE name = ?").get(role) as { id: number };
      roleIds[role] = row.id;
    }
    console.log("Seeded roles.");

    // 3. Insert Users
    const usersToCreate = [
      { username: "admin", displayName: "Admin Pastor", password: "password", email: "admin@church.org", systemRole: "admin", globalRoles: ["Voice Leader"] },
      { username: "john", displayName: "John Doe (Voice)", password: "password", email: "john@church.org", systemRole: "musician", globalRoles: ["Voice Leader", "Guitar"] },
      { username: "jane", displayName: "Jane Smith (Keyboards)", password: "password", email: "jane@church.org", systemRole: "musician", globalRoles: ["Keyboardist"] },
      { username: "dave", displayName: "Dave Grohl (Drums)", password: "password", email: "dave@church.org", systemRole: "musician", globalRoles: ["Drummer"] },
      { username: "flea", displayName: "Flea (Bass)", password: "password", email: "flea@church.org", systemRole: "musician", globalRoles: ["Bassist"] },
      { username: "jimi", displayName: "Jimi Hendrix (Lead Guitar)", password: "password", email: "jimi@church.org", systemRole: "musician", globalRoles: ["Lead Guitar"] },
      { username: "sound1", displayName: "Alice Sound", password: "password", email: "alice@church.org", systemRole: "musician", globalRoles: ["Sound Leader"] },
      { username: "sound2", displayName: "Bob Sound", password: "password", email: "bob@church.org", systemRole: "musician", globalRoles: ["Sound Leader"] },
      { username: "multi1", displayName: "Charlie Media", password: "password", email: "charlie@church.org", systemRole: "musician", globalRoles: ["Multimedia Support"] },
      { username: "multi2", displayName: "Dana Media", password: "password", email: "dana@church.org", systemRole: "musician", globalRoles: ["Multimedia Support"] },
      { username: "backup1", displayName: "Eric Backup", password: "password", email: "eric@church.org", systemRole: "musician", globalRoles: ["Backup Member"] },
      { username: "backup2", displayName: "Fiona Backup", password: "password", email: "fiona@church.org", systemRole: "musician", globalRoles: ["Backup Member"] }
    ];

    const insertUser = db.prepare(`
      INSERT INTO users (username, display_name, password_hash, email, system_role)
      VALUES ($username, $displayName, $passwordHash, $email, $systemRole)
    `);
    const insertUserRole = db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)");

    const userIds: Record<string, number> = {};
    for (const u of usersToCreate) {
      const passwordHash = await Bun.password.hash(u.password);
      insertUser.run({
        $username: u.username,
        $displayName: u.displayName,
        $passwordHash: passwordHash,
        $email: u.email,
        $systemRole: u.systemRole
      });
      const row = db.query("SELECT id FROM users WHERE username = ?").get(u.username) as { id: number };
      userIds[u.username] = row.id;

      // Assign global roles
      for (const gr of u.globalRoles) {
        insertUserRole.run(row.id, roleIds[gr]);
      }
    }
    console.log("Seeded users and assigned roles.");

    // 4. Insert Bands
    const insertBand = db.prepare("INSERT INTO bands (name) VALUES (?)");
    const insertBandMember = db.prepare("INSERT INTO band_members (band_id, user_id, role_id) VALUES (?, ?, ?)");

    insertBand.run("Grace Worship Band");
    const graceBandId = (db.query("SELECT id FROM bands WHERE name = ?").get("Grace Worship Band") as { id: number }).id;
    insertBandMember.run(graceBandId, userIds["john"], roleIds["Voice Leader"]);
    insertBandMember.run(graceBandId, userIds["jane"], roleIds["Keyboardist"]);
    insertBandMember.run(graceBandId, userIds["dave"], roleIds["Drummer"]);
    insertBandMember.run(graceBandId, userIds["flea"], roleIds["Bassist"]);
    insertBandMember.run(graceBandId, userIds["jimi"], roleIds["Lead Guitar"]);

    insertBand.run("Hope Sanctuary Team");
    const hopeBandId = (db.query("SELECT id FROM bands WHERE name = ?").get("Hope Sanctuary Team") as { id: number }).id;
    insertBandMember.run(hopeBandId, userIds["admin"], roleIds["Voice Leader"]);
    insertBandMember.run(hopeBandId, userIds["jane"], roleIds["Keyboardist"]);
    insertBandMember.run(hopeBandId, userIds["dave"], roleIds["Drummer"]);
    insertBandMember.run(hopeBandId, userIds["flea"], roleIds["Bassist"]);

    console.log("Seeded bands and band memberships.");

    // 5. Insert Sound Teams
    const insertSoundTeam = db.prepare("INSERT INTO sound_teams (name) VALUES (?)");
    const insertSoundTeamMember = db.prepare("INSERT INTO sound_team_members (sound_team_id, user_id, role_id) VALUES (?, ?, ?)");

    insertSoundTeam.run("A-Team Audio");
    const teamAId = (db.query("SELECT id FROM sound_teams WHERE name = ?").get("A-Team Audio") as { id: number }).id;
    insertSoundTeamMember.run(teamAId, userIds["sound1"], roleIds["Sound Leader"]);
    insertSoundTeamMember.run(teamAId, userIds["multi1"], roleIds["Multimedia Support"]);
    insertSoundTeamMember.run(teamAId, userIds["backup1"], roleIds["Backup Member"]);

    insertSoundTeam.run("B-Team Audio");
    const teamBId = (db.query("SELECT id FROM sound_teams WHERE name = ?").get("B-Team Audio") as { id: number }).id;
    insertSoundTeamMember.run(teamBId, userIds["sound2"], roleIds["Sound Leader"]);
    insertSoundTeamMember.run(teamBId, userIds["multi2"], roleIds["Multimedia Support"]);
    insertSoundTeamMember.run(teamBId, userIds["backup2"], roleIds["Backup Member"]);

    console.log("Seeded sound teams and memberships.");

    // 6. Insert Songs (ChordPro Format)
    const songsToCreate = [
      {
        title: "Amazing Grace",
        artist: "John Newton / Traditional",
        key: "G",
        tempo: 75,
        tags: "Traditional, Hymn, Grace",
        chordpro_content: `{title: Amazing Grace}
{artist: John Newton}
{key: G}
{tempo: 75}

{start_of_verse: Verse 1}
Amazing [G]grace! How [C]sweet the [G]sound
That saved a [G]wretch like [D]me!
I [G]once was lost, but [C]now am [G]found;
Was blind, but [D]now I [G]see.
{end_of_verse}

{start_of_verse: Verse 2}
'Twas [G]grace that taught my [C]heart to [G]fear,
And grace my [G]fears re[D]lieved;
How [G]precious did that [C]grace ap[G]pear
The hour I [D]first be[G]lieved!
{end_of_verse}

{start_of_chorus: Chorus}
My [C]chains are gone, I've [G]been set free!
My [C/E]God, my Savior has [D/F#]ransomed me.
And [C]like a flood His [G]mercy reigns,
Unending [Am]love, a[D]mazing [G]grace.
{end_of_chorus}

{start_of_verse: Verse 3}
Through [G]many dangers, [C]toils and [G]snares
I have al[G]ready [D]come;
'Tis [G]grace has brought me [C]safe thus [G]far,
And grace will [D]lead me [G]home.
{end_of_verse}`
      },
      {
        title: "How Great Is Our God",
        artist: "Chris Tomlin",
        key: "G",
        tempo: 78,
        tags: "Contemporary, Praise, Majesty",
        chordpro_content: `{title: How Great Is Our God}
{artist: Chris Tomlin}
{key: G}
{tempo: 78}

{start_of_verse: Verse 1}
The [G]splendor of the King, [Em7]clothed in majesty
Let all the earth re[C2]joice, all the earth rejoice
He [G]wraps Himself in light, and [Em7]darkness tries to hide
And trembles at His [C2]voice, trembles at His voice
{end_of_verse}

{start_of_chorus: Chorus}
[G]How great is our God! Sing with me:
[Em7]How great is our God! And all will see
How [C]great, how [D]great is our [G]God!
{end_of_chorus}

{start_of_verse: Verse 2}
And [G]age to age He stands, and [Em7]time is in His hands
Beginning and the [C2]End, Beginning and the End
The [G]Godhead, Three in One, [Em7]Father, Spirit, Son
The Lion and the [C2]Lamb, the Lion and the Lamb
{end_of_verse}

{start_of_bridge: Bridge}
[G]Name above all names, [Em7]worthy of all praise
My [C]heart will sing: How [D]great is our [G]God!
{end_of_bridge}`
      },
      {
        title: "Cornerstone",
        artist: "Hillsong Worship",
        key: "C",
        tempo: 72,
        tags: "Contemporary, Hope, Corner-stone",
        chordpro_content: `{title: Cornerstone}
{artist: Hillsong Worship}
{key: C}
{tempo: 72}

{start_of_verse: Verse 1}
[C] My hope is built on nothing less
[F] Than Jesus' blood and [G]righteousness
[Am] I dare not trust the [G/B]sweetest frame
[F] But wholly trust in [G]Jesus' [C]name
{end_of_verse}

{start_of_chorus: Chorus}
[C]Christ a[F]lone, Corner[Am]stone [G]
Weak made [C/E]strong in the [F]Savior's [Am]love [G]
Through the [C]storm, He is [F]Lord
Lord of [Am]all [G] [C]
{end_of_chorus}

{start_of_verse: Verse 2}
[C] When darkness seems to hide His face
[F] I rest on His un[G]changing grace
[Am] In every high and [G/B]stormy gale
[F] My anchor holds with[G]in the [C]veil
My [F]anchor holds with[G]in the [C]veil
{end_of_verse}`
      }
    ];

    const insertSong = db.prepare(`
      INSERT INTO songs (title, artist, song_key, tempo, chordpro_content, tags, created_by)
      VALUES ($title, $artist, $key, $tempo, $content, $tags, $created_by)
    `);

    for (const s of songsToCreate) {
      insertSong.run({
        $title: s.title,
        $artist: s.artist,
        $key: s.key,
        $tempo: s.tempo,
        $content: s.chordpro_content,
        $tags: s.tags,
        $created_by: userIds["john"]
      });
    }

    console.log("Seeded songs.");

    // 7. Seed initial service
    // Let's create an upcoming service for next Sunday
    const nextSunday = new Date();
    nextSunday.setDate(nextSunday.getDate() + (7 - nextSunday.getDay()) % 7);
    const dateStr = nextSunday.toISOString().split("T")[0]; // YYYY-MM-DD

    const insertService = db.prepare(`
      INSERT INTO services (title, service_date, service_time, band_id, sound_team_id, status)
      VALUES ($title, $date, $time, $band_id, $sound_team_id, 'scheduled')
    `);

    insertService.run({
      $title: "Sunday Morning Service",
      $date: dateStr,
      $time: "09:00",
      $band_id: graceBandId,
      $sound_team_id: teamAId
    });

    const serviceId = (db.query("SELECT id FROM services WHERE title = ?").get("Sunday Morning Service") as { id: number }).id;

    // Log the assignment in rotation log
    db.prepare(`
      INSERT INTO rotation_log (sound_team_id, service_id, was_override)
      VALUES (?, ?, 0)
    `).run(teamAId, serviceId);

    // Create a Setlist for this service
    db.prepare("INSERT INTO setlists (service_id, created_by) VALUES (?, ?)").run(serviceId, userIds["john"]);
    const setlistId = (db.query("SELECT id FROM setlists WHERE service_id = ?").get(serviceId) as { id: number }).id;

    // Add items to setlist
    const songA = (db.query("SELECT id FROM songs WHERE title = ?").get("Amazing Grace") as { id: number }).id;
    const songB = (db.query("SELECT id FROM songs WHERE title = ?").get("How Great Is Our God") as { id: number }).id;

    const insertPlaylistItem = db.prepare(`
      INSERT INTO setlist_items (setlist_id, song_id, position, notes)
      VALUES (?, ?, ?, ?)
    `);
    insertPlaylistItem.run(setlistId, songB, 1, "Opening worship song");
    insertPlaylistItem.run(setlistId, songA, 2, "Transition into sermon");

    console.log("Seeded upcoming service, rotation log, and setlist.");
    console.log("Database seeded successfully!");
  } catch (error) {
    console.error("Seeding failed:", error);
    process.exit(1);
  }
}

if (import.meta.main) {
  seed();
}
