// db.js
// Connects to the database, creates the tables and adds demo data.
// Every other backend file gets the database connection from here.
//
// We use @libsql/client, which speaks SQLite in two places:
//   - locally: a normal SQLite file (booking.db), no account needed
//   - in the cloud: a Turso database (hosted SQLite), used on Vercel,
//     because a Vercel Function has no lasting disk of its own.

const fs = require("fs");
const path = require("path");
const { createClient } = require("@libsql/client");

// [DURABILITY] Without Turso settings, data goes to a real file on disk
// (booking.db), never to memory, so it survives a restart.
// With TURSO_DATABASE_URL set, Turso keeps it on its own durable storage.
const isLocal = !process.env.TURSO_DATABASE_URL;
const localFile = path.resolve(__dirname, process.env.DB_PATH || "booking.db");
if (isLocal) fs.mkdirSync(path.dirname(localFile), { recursive: true });

const db = createClient({
  url: process.env.TURSO_DATABASE_URL || `file:${localFile}`,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
     id         INTEGER PRIMARY KEY,
     name       TEXT NOT NULL,
     venue      TEXT,
     event_date TEXT
   )`,

  // [CONSISTENCY] The CHECK rule means status can only ever be
  // 'available' or 'booked'. A typo such as 'bokked' is rejected.
  // UNIQUE(event_id, seat_number) stops the same seat existing twice.
  `CREATE TABLE IF NOT EXISTS seats (
     id          INTEGER PRIMARY KEY,
     event_id    INTEGER NOT NULL,
     seat_number TEXT NOT NULL,
     status      TEXT NOT NULL DEFAULT 'available'
                 CHECK (status IN ('available', 'booked')),
     UNIQUE (event_id, seat_number),
     FOREIGN KEY (event_id) REFERENCES events(id)
   )`,

  // [CONSISTENCY] seat_id is UNIQUE, so the database itself refuses a
  // second booking row for the same seat, even if the app code had a bug.
  // The FOREIGN KEY means a booking can only point to a seat that exists.
  `CREATE TABLE IF NOT EXISTS bookings (
     id             INTEGER PRIMARY KEY,
     seat_id        INTEGER NOT NULL UNIQUE,
     customer_name  TEXT NOT NULL,
     customer_email TEXT NOT NULL,
     booked_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
     FOREIGN KEY (seat_id) REFERENCES seats(id)
   )`,
];

// ---------------------------------------------------------------------------
// Seed data (only when the database is empty)
// ---------------------------------------------------------------------------
const ROWS = ["A", "B", "C", "D", "E"];
const SEATS_PER_ROW = 8;

const DEMO_EVENTS = [
  { name: "Rock Night Live", venue: "City Arena", eventDate: "2027-02-14 20:00" },
  { name: "Web Tech Conference", venue: "University Hall", eventDate: "2027-03-05 09:30" },
];

async function seedIfEmpty() {
  // [ATOMICITY] Seeding is one transaction: all events and all seats, or
  // nothing. [ISOLATION] "write" = BEGIN IMMEDIATE, and the "is it empty?"
  // check runs INSIDE the transaction, so two servers starting at the same
  // moment cannot both seed.
  const tx = await db.transaction("write");
  try {
    const { rows } = await tx.execute("SELECT COUNT(*) AS count FROM events");
    if (Number(rows[0].count) > 0) return; // already seeded (finally closes tx)

    for (const event of DEMO_EVENTS) {
      const result = await tx.execute({
        sql: "INSERT INTO events (name, venue, event_date) VALUES (?, ?, ?)",
        args: [event.name, event.venue, event.eventDate],
      });
      const eventId = Number(result.lastInsertRowid);
      const seatStatements = [];
      for (const row of ROWS) {
        for (let n = 1; n <= SEATS_PER_ROW; n++) {
          seatStatements.push({
            sql: "INSERT INTO seats (event_id, seat_number) VALUES (?, ?)",
            args: [eventId, `${row}${n}`],
          });
        }
      }
      await tx.batch(seatStatements); // one round trip for 40 seats
    }
    await tx.commit();
    console.log(`Seeded ${DEMO_EVENTS.length} events with ${ROWS.length * SEATS_PER_ROW} seats each.`);
  } finally {
    // Closing a transaction that was not committed rolls it back.
    tx.close();
  }
}

async function initDatabase() {
  if (isLocal) {
    // [DURABILITY] WAL (Write-Ahead Logging) writes each change to a log
    // file before applying it, so a crash mid-write can be recovered. It
    // also lets people read the seat map while a booking is being written.
    // (WAL is stored in the file itself, so setting it once is enough.)
    await db.execute("PRAGMA journal_mode = WAL");
    // libSQL already switches on two more safety settings on EVERY connection:
    //   foreign_keys = ON    [CONSISTENCY] FOREIGN KEY rules are checked
    //   synchronous  = FULL  [DURABILITY]  a commit waits until the data is
    //                                      really written to disk
  }
  await db.batch(SCHEMA, "write");
  await seedIfEmpty();
}

// Starts once when the server loads. server.js waits for it before
// answering any request.
const ready = initDatabase();

module.exports = { db, ready };
