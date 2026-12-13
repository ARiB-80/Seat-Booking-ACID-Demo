// bookingService.js
// All booking rules live here. The ACID core is bookSeats() below.
// server.js only turns HTTP requests into calls to these functions.

const db = require("./db");

const MAX_SEATS_PER_BOOKING = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Custom error types, so server.js can choose the right HTTP status code.
class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

class BookingConflictError extends Error {
  constructor(conflicts) {
    const label = conflicts.length === 1 ? "Seat" : "Seats";
    super(`${label} ${conflicts.join(", ")} already booked. Nothing was booked.`);
    this.name = "BookingConflictError";
    this.conflicts = conflicts; // e.g. ["B3"]
  }
}

// ---------------------------------------------------------------------------
// Prepared statements (compiled once, reused for every request)
// ---------------------------------------------------------------------------
const stmt = {
  allEvents: db.prepare("SELECT id, name, venue, event_date FROM events ORDER BY id"),
  eventById: db.prepare("SELECT id FROM events WHERE id = ?"),
  seatsForEvent: db.prepare(
    "SELECT id, event_id, seat_number, status FROM seats WHERE event_id = ? ORDER BY id"
  ),
  seatById: db.prepare("SELECT id, seat_number, status FROM seats WHERE id = ?"),
  // [ISOLATION] Conditional update: it only changes the row if the seat is
  // STILL available at this exact moment (see comment in bookSeats).
  markSeatBooked: db.prepare(
    "UPDATE seats SET status = 'booked' WHERE id = ? AND status = 'available'"
  ),
  insertBooking: db.prepare(
    "INSERT INTO bookings (seat_id, customer_name, customer_email) VALUES (?, ?, ?)"
  ),
  allBookings: db.prepare(`
    SELECT b.id, b.customer_name, b.customer_email, b.booked_at,
           s.id AS seat_id, s.seat_number,
           e.id AS event_id, e.name AS event_name
    FROM bookings b
    JOIN seats  s ON s.id = b.seat_id
    JOIN events e ON e.id = s.event_id
    ORDER BY b.id DESC
  `),
  bookingsByIds: (count) =>
    db.prepare(`
      SELECT b.id, b.customer_name, b.customer_email, b.booked_at,
             s.id AS seat_id, s.seat_number,
             e.id AS event_id, e.name AS event_name
      FROM bookings b
      JOIN seats  s ON s.id = b.seat_id
      JOIN events e ON e.id = s.event_id
      WHERE b.id IN (${new Array(count).fill("?").join(",")})
      ORDER BY b.id
    `),
  deleteAllBookings: db.prepare("DELETE FROM bookings"),
  resetAllSeats: db.prepare("UPDATE seats SET status = 'available'"),
};

// ---------------------------------------------------------------------------
// Read-only queries
// ---------------------------------------------------------------------------
function getEvents() {
  return stmt.allEvents.all();
}

// Returns null when the event does not exist.
function getSeatsForEvent(eventId) {
  if (!stmt.eventById.get(eventId)) return null;
  return stmt.seatsForEvent.all(eventId);
}

function getBookings() {
  return stmt.allBookings.all();
}

// ---------------------------------------------------------------------------
// [CONSISTENCY] Input validation: bad data never reaches the database.
// Returns cleaned-up values or throws a ValidationError.
// ---------------------------------------------------------------------------
function validateBookingInput(body) {
  const { seatIds, customerName, customerEmail } = body || {};

  const name = typeof customerName === "string" ? customerName.trim() : "";
  if (name === "") throw new ValidationError("Name is required.");

  const email = typeof customerEmail === "string" ? customerEmail.trim() : "";
  if (!EMAIL_PATTERN.test(email)) {
    throw new ValidationError("Please enter a valid email address.");
  }

  if (!Array.isArray(seatIds) || seatIds.length === 0) {
    throw new ValidationError("Select at least 1 seat.");
  }
  if (seatIds.length > MAX_SEATS_PER_BOOKING) {
    throw new ValidationError(`You can book at most ${MAX_SEATS_PER_BOOKING} seats at once.`);
  }
  if (!seatIds.every((id) => Number.isInteger(id) && id > 0)) {
    throw new ValidationError("Seat IDs must be positive whole numbers.");
  }
  if (new Set(seatIds).size !== seatIds.length) {
    throw new ValidationError("The same seat was selected twice.");
  }

  return { seatIds, name, email };
}

// ---------------------------------------------------------------------------
// bookSeats: the ACID core
// ---------------------------------------------------------------------------
//
// Why not "check, then act"?
//   1. SELECT status FROM seats WHERE id = 7   -> 'available'
//   2. UPDATE seats SET status = 'booked' ...
// If two users run step 1 at the same moment, BOTH see 'available' and BOTH
// go on to book the seat. That gap between the check and the action is a
// race condition.
//
// Our fix has two parts:
//   [ISOLATION] We start the transaction with BEGIN IMMEDIATE. It takes the
//   database write lock at the start, so a second booking transaction has to
//   wait until the first one has finished. They run one after the other,
//   never interleaved.
//   [ISOLATION] The check and the action are a single statement:
//   UPDATE ... WHERE id = ? AND status = 'available'. If someone else got
//   there first, it changes 0 rows and we know the seat is taken.
//
const bookSeatsTransaction = db.transaction((seatIds, name, email) => {
  const conflicts = []; // seat numbers that were already booked
  const missing = []; // seat IDs that do not exist
  const bookingIds = [];

  for (const seatId of seatIds) {
    // Step 1: mark the seat as booked, only if it is still available.
    const result = stmt.markSeatBooked.run(seatId);

    if (result.changes === 0) {
      // 0 rows changed: either the seat does not exist or it is taken.
      const seat = stmt.seatById.get(seatId);
      if (!seat) missing.push(seatId);
      else conflicts.push(seat.seat_number);
      continue; // keep checking, so we can report every bad seat at once
    }

    // Step 2: record who booked it.
    // [CONSISTENCY] If this somehow ran twice for one seat, the UNIQUE rule
    // on bookings.seat_id would throw an error and roll everything back.
    const inserted = stmt.insertBooking.run(seatId, name, email);
    bookingIds.push(inserted.lastInsertRowid);
  }

  // [ATOMICITY] Throwing inside db.transaction() makes better-sqlite3 run
  // ROLLBACK. Every seat updated earlier in this loop goes back to
  // 'available' and every booking row inserted above is removed.
  // All seats are booked, or none are.
  if (missing.length > 0) {
    throw new ValidationError(`Seat ID(s) ${missing.join(", ")} do not exist.`);
  }
  if (conflicts.length > 0) {
    throw new BookingConflictError(conflicts);
  }

  // [CONSISTENCY] At this point every seat set to 'booked' has exactly one
  // matching row in bookings, and the reverse is also true.
  return stmt.bookingsByIds(bookingIds.length).all(...bookingIds);
  // [DURABILITY] When this function returns, better-sqlite3 runs COMMIT.
  // With WAL + synchronous=FULL (see db.js) the data is safely on disk
  // before we send "201 Created" back to the user.
});

function bookSeats(input) {
  const { seatIds, name, email } = validateBookingInput(input);
  // [ISOLATION] .immediate() = BEGIN IMMEDIATE instead of plain BEGIN.
  return bookSeatsTransaction.immediate(seatIds, name, email);
}

// ---------------------------------------------------------------------------
// DEMO HELPER: put the database back to "all seats free".
// Used by the concurrency test and before a live demo.
// ---------------------------------------------------------------------------
const resetAll = db.transaction(() => {
  // [ATOMICITY] Both statements succeed together or not at all.
  stmt.deleteAllBookings.run();
  stmt.resetAllSeats.run();
});

module.exports = {
  getEvents,
  getSeatsForEvent,
  getBookings,
  bookSeats,
  resetAll,
  ValidationError,
  BookingConflictError,
};
