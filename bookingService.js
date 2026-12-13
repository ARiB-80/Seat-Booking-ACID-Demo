// bookingService.js
// All booking rules live here. The ACID core is bookSeats() below.
// server.js only turns HTTP requests into calls to these functions.

const { db } = require("./db");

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

// libSQL returns rows as special objects. This turns them into plain
// { column: value } objects that res.json() can send as they are.
function toObjects(result) {
  return result.rows.map((row) =>
    Object.fromEntries(result.columns.map((column) => [column, row[column]]))
  );
}

const BOOKING_COLUMNS = `
  SELECT b.id, b.customer_name, b.customer_email, b.booked_at,
         s.id AS seat_id, s.seat_number,
         e.id AS event_id, e.name AS event_name
  FROM bookings b
  JOIN seats  s ON s.id = b.seat_id
  JOIN events e ON e.id = s.event_id`;

// ---------------------------------------------------------------------------
// Read-only queries
// ---------------------------------------------------------------------------
async function getEvents() {
  return toObjects(await db.execute("SELECT id, name, venue, event_date FROM events ORDER BY id"));
}

// Returns null when the event does not exist.
async function getSeatsForEvent(eventId) {
  const event = await db.execute({ sql: "SELECT id FROM events WHERE id = ?", args: [eventId] });
  if (event.rows.length === 0) return null;
  return toObjects(
    await db.execute({
      sql: "SELECT id, event_id, seat_number, status FROM seats WHERE event_id = ? ORDER BY id",
      args: [eventId],
    })
  );
}

async function getBookings() {
  return toObjects(await db.execute(`${BOOKING_COLUMNS} ORDER BY b.id DESC`));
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
//   [ISOLATION] db.transaction("write") starts with BEGIN IMMEDIATE. It takes
//   the database write lock at the start, so a second booking transaction
//   cannot run at the same time. They run one after the other, never mixed.
//   [ISOLATION] The check and the action are a single statement:
//   UPDATE ... WHERE id = ? AND status = 'available'. If someone else got
//   there first, it changes 0 rows and we know the seat is taken.
//
async function bookSeatsOnce(seatIds, name, email) {
  const tx = await db.transaction("write"); // BEGIN IMMEDIATE
  try {
    const conflicts = []; // seat numbers that were already booked
    const missing = []; // seat IDs that do not exist
    const bookingIds = [];

    for (const seatId of seatIds) {
      // Step 1: mark the seat as booked, only if it is still available.
      const update = await tx.execute({
        sql: "UPDATE seats SET status = 'booked' WHERE id = ? AND status = 'available'",
        args: [seatId],
      });

      if (update.rowsAffected === 0) {
        // 0 rows changed: either the seat does not exist or it is taken.
        const seat = await tx.execute({
          sql: "SELECT seat_number FROM seats WHERE id = ?",
          args: [seatId],
        });
        if (seat.rows.length === 0) missing.push(seatId);
        else conflicts.push(seat.rows[0].seat_number);
        continue; // keep checking, so we can report every bad seat at once
      }

      // Step 2: record who booked it.
      // [CONSISTENCY] If this somehow ran twice for one seat, the UNIQUE rule
      // on bookings.seat_id would throw an error and roll everything back.
      const insert = await tx.execute({
        sql: "INSERT INTO bookings (seat_id, customer_name, customer_email) VALUES (?, ?, ?)",
        args: [seatId, name, email],
      });
      bookingIds.push(Number(insert.lastInsertRowid));
    }

    // [ATOMICITY] Throwing here jumps to the catch block below, which runs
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
    const booked = await tx.execute({
      sql: `${BOOKING_COLUMNS} WHERE b.id IN (${bookingIds.map(() => "?").join(", ")}) ORDER BY b.id`,
      args: bookingIds,
    });

    // [DURABILITY] COMMIT makes the booking permanent. Only after it succeeds
    // do we send "201 Created" back to the user. (Locally: synchronous = FULL
    // + WAL in booking.db. On Turso: the cloud database's durable storage.)
    await tx.commit();
    return toObjects(booked);
  } catch (err) {
    await tx.rollback().catch(() => {}); // [ATOMICITY] undo everything
    throw err;
  } finally {
    tx.close();
  }
}

// "Database is busy" means another booking holds the write lock right now.
function isBusyError(err) {
  const text = `${err && err.code} ${err && err.message}`;
  return /SQLITE_BUSY|database is locked/i.test(text);
}

const MAX_ATTEMPTS = 15;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bookSeats(input) {
  const { seatIds, name, email } = validateBookingInput(input);

  // [ISOLATION] With BEGIN IMMEDIATE, a second booking that arrives while
  // another one is running is refused with "database is busy" instead of
  // mixing with it. We then wait a moment and try again, so bookings are
  // handled strictly one at a time. The waits are random so that many
  // waiting requests do not all retry at the same instant.
  for (let attempt = 1; ; attempt++) {
    try {
      return await bookSeatsOnce(seatIds, name, email);
    } catch (err) {
      if (!isBusyError(err) || attempt >= MAX_ATTEMPTS) throw err;
      await sleep(Math.random() * Math.min(25 * attempt, 400));
    }
  }
}

// ---------------------------------------------------------------------------
// DEMO HELPER: put the database back to "all seats free".
// Used by the concurrency test and before a live demo.
// ---------------------------------------------------------------------------
async function resetAll() {
  // [ATOMICITY] Both statements succeed together or not at all.
  await db.batch(["DELETE FROM bookings", "UPDATE seats SET status = 'available'"], "write");
}

module.exports = {
  getEvents,
  getSeatsForEvent,
  getBookings,
  bookSeats,
  resetAll,
  ValidationError,
  BookingConflictError,
};
