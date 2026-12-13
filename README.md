# Online Seat Booking System: ACID Demo

A small ticket booking website built for a Web Technologies course. Users pick an event, choose up to 5 seats on a seat map and book them.
The real point of the project is the database: every booking is an **ACID transaction**, so the same seat can never be booked twice, even when many people click "Book" at the same moment.

**Stack:** Node.js + Express + SQLite (`better-sqlite3`) for the API on port 4000, and Next.js + React + TypeScript for the frontend on port 3000.

---

## Setup

You need Node.js 20 or newer.

```bash
npm install      # installs the backend AND the client (via postinstall)
npm start        # starts Express (port 4000) and Next.js (port 3000) together
```

Then open **http://localhost:3000**.

The database file `booking.db` is created and filled with 2 demo events (40 seats each) the first time the server starts.

| Command | What it does |
|---|---|
| `npm start` | Runs the API and the website together |
| `npm run server` | Runs only the API |
| `npm test` | Runs the concurrency test (the server must already be running) |
| `cd client && npx tsc --noEmit` | Type-checks the frontend |

To use a different API port: `API_PORT=5000 npm start`. Express and the Next.js `/api` rewrite both read the same variable.

---

## How the project is organised

```
server.js            Express routes: HTTP in, JSON out
bookingService.js    Booking rules and the ACID transaction (the core)
db.js                Database connection, schema, seed data
tests/concurrency-test.js   Proves there is no double booking
client/              Next.js frontend
  app/page.tsx       Holds the shared state and polls the API every 3 s
  components/        One component per file, each with its own .module.css
  lib/api.ts         Typed fetch functions
  lib/types.ts       TypeScript types for the API data
  next.config.ts     Forwards /api/* to Express, so no CORS is needed
```

### API

| Method | URL | Result |
|---|---|---|
| GET | `/api/events` | All events |
| GET | `/api/events/:id/seats` | All seats of one event, with status |
| POST | `/api/bookings` | Body `{ "seatIds": [1,2], "customerName": "...", "customerEmail": "..." }`. **201** booked, **409** seat taken (includes `conflicts`), **400** invalid input |
| GET | `/api/bookings` | Booking history, with seat and event info |
| POST | `/api/admin/reset` | **Demo helper only:** frees all seats and deletes all bookings |

---

## Where each ACID property is implemented

In the code, search for the tags `[ATOMICITY]`, `[CONSISTENCY]`, `[ISOLATION]` and `[DURABILITY]`.

| Property | Meaning | File | Function / code |
|---|---|---|---|
| **Atomicity** | All or nothing | `bookingService.js` | `bookSeatsTransaction`: the seat update and the booking insert for **all** requested seats run in one `db.transaction(...)`. Any `throw` makes it roll back. |
| **Consistency** | Rules always hold | `bookingService.js` | `validateBookingInput()`: name, email format, 1–5 seats, no duplicate IDs. In `bookSeatsTransaction`, seats must exist and be available. |
| | | `db.js` | Schema: `UNIQUE` on `bookings.seat_id`, `CHECK (status IN ('available','booked'))`, foreign keys, `PRAGMA foreign_keys = ON` |
| **Isolation** | Concurrent users do not interfere | `bookingService.js` | `bookSeats()` calls `bookSeatsTransaction.immediate(...)` (`BEGIN IMMEDIATE`). The conditional `UPDATE ... WHERE id = ? AND status = 'available'` is followed by a `changes === 0` check. |
| **Durability** | Committed data survives | `db.js` | File database `booking.db` (not in memory), `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL` |

### The "check then act" race condition

A naive booking does two separate steps:

1. `SELECT status FROM seats WHERE id = 7` returns `'available'`
2. `UPDATE seats SET status = 'booked' WHERE id = 7`

If two users run step 1 at the same moment, **both** see `'available'` and **both** book the seat. This project fixes it in two ways:

- **One statement does the check and the action:** `UPDATE seats SET status='booked' WHERE id = ? AND status = 'available'`. If someone was faster, it changes **0 rows**, and we throw "Seat already booked".
- **`BEGIN IMMEDIATE`** takes the write lock at the start of the transaction, so booking transactions run one after another and never interleave.

---

## Live demo script (for the presentation)

Before you start, run `npm start` and reset the data:

```bash
curl -X POST http://localhost:4000/api/admin/reset
```

**1. Open the app in two browser tabs:** http://localhost:3000 in both. Put them side by side.

**2. Select the same seat in both tabs,** for example **B3**. Both tabs show it in blue (selected). Fill in a name and email in both.

**3. Click "Book Now" in both tabs.**
- The first tab shows: *"Booking confirmed! Seat B3 for Rock Night Live."*
- The second tab shows: *"Seat B3 was just booked by someone else. Your booking was cancelled, no seats were charged."*

The seat turns red in both tabs. The second tab updates within 3 seconds thanks to polling. If you wait instead of clicking, the second tab removes B3 from its selection and tells you which seat was taken. → **Isolation + Consistency**

**4. Multi-seat booking with a taken seat.**
- In **tab 1**, select **C4, C5 and C6**.
- In **tab 2**, select only **C5**.
- Click "Book Now" in tab 2, then **straight away** (within 3 seconds) in tab 1.

Tab 1 gets: *"Seat C5 was just booked by someone else. Your booking was cancelled, no seats were charged."* **C4 and C6 stay green**, so not a single seat of tab 1's request was booked, and the history has no row for them. They stay selected, so tab 1 can simply click "Book Now" again for the two free seats. → **Atomicity**

Simpler version from the terminal (A2 is booked first, then A1 + A2 + A3 are requested together):

```bash
curl -X POST http://localhost:4000/api/admin/reset
curl -X POST http://localhost:4000/api/bookings -H "Content-Type: application/json" \
  -d '{"seatIds":[2],"customerName":"Early Bird","customerEmail":"early@example.com"}'
curl -X POST http://localhost:4000/api/bookings -H "Content-Type: application/json" \
  -d '{"seatIds":[1,2,3],"customerName":"Late Comer","customerEmail":"late@example.com"}'
# -> 409 {"error":"Seat A2 already booked. Nothing was booked.","conflicts":["A2"]}
```

The seat map shows A1 and A3 still green.

**5. Run the concurrency test** in a second terminal while the server is running:

```bash
npm test
```

```
PASS  20 simultaneous bookings of seat C4: exactly 1 succeeds
      succeeded: 1
      failed with 409 Conflict: 19
      ...
PASS  Multi-seat booking [A1, A2, A3] with A2 taken books nothing
All tests PASSED.
```

20 requests fire at the exact same time and only 1 wins. → **Isolation**

(The test resets the database first, so run it after steps 1–4.)

**6. Restart the server.** Book a seat in the browser, then press `Ctrl + C` in the `npm start` terminal and run `npm start` again. Reload the page: the seat is still red and the booking is still in the history table. → **Durability**

---

## What would break without transactions?

- **Double booking:** two users check "is the seat free?" at the same time, both get "yes", and both pay for the same seat.
- **Half-finished bookings:** if the server crashed after marking the seat as booked but before saving the booking row, the seat would be "booked" by nobody, lost forever. The reverse is also possible: a booking row for a seat that still shows as free.
- **Partial multi-seat bookings:** a family wants seats 1, 2 and 3 together. Without atomicity they might get seats 1 and 3 but not 2, and be charged for seats they cannot use together.
- **Lost bookings:** without a durable commit, a user could see "Booking confirmed" and the booking would disappear after a power cut.

## ACID vs BASE (optional)

Large distributed systems (for example many NoSQL databases) often choose **BASE** instead: *Basically Available, Soft state, Eventually consistent*. They stay online and fast across many servers, but for a short time different users may see different data, and conflicts are fixed later. That is fine for likes or view counters, but not for selling a seat that exists only once. Seat booking needs one correct answer immediately, which is why this project uses ACID transactions.
