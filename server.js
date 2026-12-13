// server.js
// The Express API. Each route is small: it reads the request, calls
// bookingService.js and sends back JSON with the right status code.

const fs = require("fs");
const path = require("path");

// Load settings from .env if the file exists (built into Node, no package).
// Must run before bookingService/db.js are loaded, because db.js reads DB_PATH.
const ENV_FILE = path.join(__dirname, ".env");
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const express = require("express");
const {
  getEvents,
  getSeatsForEvent,
  getBookings,
  bookSeats,
  resetAll,
  ValidationError,
  BookingConflictError,
} = require("./bookingService");

// Hosts such as Render tell the app which port to use through PORT.
const PORT = Number(process.env.PORT || process.env.API_PORT) || 4000;
const app = express();

app.use(express.json());

// GET /api/events: list every event.
app.get("/api/events", (req, res) => {
  try {
    res.json(getEvents());
  } catch (err) {
    sendServerError(res, err);
  }
});

// GET /api/events/:id/seats: every seat of one event, with its status.
app.get("/api/events/:id/seats", (req, res) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ error: "Event id must be a positive whole number." });
    }
    const seats = getSeatsForEvent(eventId);
    if (seats === null) {
      return res.status(404).json({ error: `Event ${eventId} not found.` });
    }
    res.json(seats);
  } catch (err) {
    sendServerError(res, err);
  }
});

// POST /api/bookings: book one or more seats in ONE transaction.
// Body: { "seatIds": [1, 2], "customerName": "Ana", "customerEmail": "ana@example.com" }
app.post("/api/bookings", (req, res) => {
  try {
    const bookings = bookSeats(req.body);
    res.status(201).json({
      message: `Booked ${bookings.length} seat(s) successfully.`,
      bookings,
    });
  } catch (err) {
    if (err instanceof ValidationError) {
      return res.status(400).json({ error: err.message });
    }
    if (err instanceof BookingConflictError) {
      // 409 Conflict: the seat(s) were taken. The transaction rolled back.
      return res.status(409).json({ error: err.message, conflicts: err.conflicts });
    }
    // [CONSISTENCY] Last safety net: if the UNIQUE or CHECK rules in the
    // schema stop a write, report it as a conflict instead of crashing.
    if (err && typeof err.code === "string" && err.code.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({
        error: "The database refused this booking (seat already taken).",
        conflicts: [],
      });
    }
    sendServerError(res, err);
  }
});

// GET /api/bookings: booking history, joined with seat and event info.
app.get("/api/bookings", (req, res) => {
  try {
    res.json(getBookings());
  } catch (err) {
    sendServerError(res, err);
  }
});

// POST /api/admin/reset
// DEMO HELPER ONLY. Clears every booking and frees every seat.
// A real system would never expose this without authentication.
app.post("/api/admin/reset", (req, res) => {
  try {
    resetAll();
    res.json({ message: "All seats are available again. Bookings cleared." });
  } catch (err) {
    sendServerError(res, err);
  }
});

// Unknown /api route: answer with JSON instead of an HTML page.
app.use((req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
});

// Errors Express catches itself, e.g. a request body that is not valid JSON.
// (Express knows this is an error handler because it has 4 parameters.)
app.use((err, req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body must be valid JSON." });
  }
  sendServerError(res, err);
});

function sendServerError(res, err) {
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
}

app.listen(PORT, () => {
  console.log(`Booking API running on http://localhost:${PORT}`);
});
