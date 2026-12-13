// db.js
// Opens the SQLite database, creates the tables and adds demo data.
// Every other backend file gets the database connection from here.

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

// [DURABILITY] The data lives in a real file on disk (booking.db), not in
// memory. Anything that is committed is still there after a restart.
// DB_PATH lets a host choose the location. On Render it points at a
// persistent disk (/var/data/booking.db) that survives redeploys.
const DB_FILE = path.resolve(__dirname, process.env.DB_PATH || "booking.db");
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);

// [DURABILITY] WAL (Write-Ahead Logging) writes each change to a log file
// before applying it, so a crash in the middle of a write can be recovered.
db.pragma("journal_mode = WAL");

// [DURABILITY] synchronous = FULL makes SQLite wait until the data has really
// been written to disk before it reports "commit done".
db.pragma("synchronous = FULL");

// [CONSISTENCY] SQLite only checks FOREIGN KEY rules when this is switched on.
db.pragma("foreign_keys = ON");

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    venue      TEXT,
    event_date TEXT
  );

  -- [CONSISTENCY] The CHECK rule means status can only ever be
  -- 'available' or 'booked'. A typo such as 'bokked' is rejected.
  -- UNIQUE(event_id, seat_number) stops the same seat existing twice.
  CREATE TABLE IF NOT EXISTS seats (
    id          INTEGER PRIMARY KEY,
    event_id    INTEGER NOT NULL,
    seat_number TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'available'
                CHECK (status IN ('available', 'booked')),
    UNIQUE (event_id, seat_number),
    FOREIGN KEY (event_id) REFERENCES events(id)
  );

  -- [CONSISTENCY] seat_id is UNIQUE, so the database itself refuses a
  -- second booking row for the same seat, even if the app code had a bug.
  -- The FOREIGN KEY means a booking can only point to a seat that exists.
  CREATE TABLE IF NOT EXISTS bookings (
    id             INTEGER PRIMARY KEY,
    seat_id        INTEGER NOT NULL UNIQUE,
    customer_name  TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    booked_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (seat_id) REFERENCES seats(id)
  );
`);

// ---------------------------------------------------------------------------
// Seed data (only when the database is empty)
// ---------------------------------------------------------------------------
const ROWS = ["A", "B", "C", "D", "E"];
const SEATS_PER_ROW = 8;

const DEMO_EVENTS = [
  { name: "Rock Night Live", venue: "City Arena", eventDate: "2027-02-14 20:00" },
  { name: "Web Tech Conference", venue: "University Hall", eventDate: "2027-03-05 09:30" },
];

function seedIfEmpty() {
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM events").get();
  if (count > 0) return;

  const insertEvent = db.prepare(
    "INSERT INTO events (name, venue, event_date) VALUES (?, ?, ?)"
  );
  const insertSeat = db.prepare(
    "INSERT INTO seats (event_id, seat_number) VALUES (?, ?)"
  );

  // [ATOMICITY] The seeding is one transaction: we get all events and all
  // seats, or nothing at all (never half a seat map).
  const seed = db.transaction(() => {
    for (const event of DEMO_EVENTS) {
      const result = insertEvent.run(event.name, event.venue, event.eventDate);
      const eventId = result.lastInsertRowid;
      for (const row of ROWS) {
        for (let n = 1; n <= SEATS_PER_ROW; n++) {
          insertSeat.run(eventId, `${row}${n}`);
        }
      }
    }
  });

  seed();
  console.log(`Seeded ${DEMO_EVENTS.length} events with ${ROWS.length * SEATS_PER_ROW} seats each.`);
}

seedIfEmpty();

module.exports = db;
