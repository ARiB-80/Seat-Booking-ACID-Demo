# Online Seat Booking System: ACID Demo

A small ticket booking website built for a Web Technologies course. Users pick an event, choose up to 5 seats on a seat map and book them.
The real point of the project is the database: every booking is an **ACID transaction**, so the same seat can never be booked twice, even when many people click "Book" at the same moment.

**Stack:** Node.js + Express + SQLite (through `@libsql/client`) for the API on port 4000, and Next.js + React + TypeScript for the frontend on port 3000.

The database is SQLite in both cases: a local file (`booking.db`) on your computer, and a free hosted [Turso](https://turso.tech) database when deployed on Vercel. The same code talks to both, and only the settings differ. (The project first used `better-sqlite3`, which can only open a local file, and a Vercel Function has no lasting disk to keep that file on.)

---

## Setup

You need Node.js 22.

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

### Settings (.env)

All settings are optional. They live in a `.env` file in the project folder, which Express, the test and the Next.js rewrite all read (using Node's built-in `process.loadEnvFile`, no extra package). To create it:

```bash
cp .env.example .env
```

| Variable | Default | Used for |
|---|---|---|
| `API_PORT` | `4000` | Port Express listens on locally |
| `DB_PATH` | `booking.db` | Location of the local SQLite file (relative to the project folder) |
| `TURSO_DATABASE_URL` | *(empty)* | When set, use this Turso database instead of the local file |
| `TURSO_AUTH_TOKEN` | *(empty)* | Access token for that Turso database |
| `API_URL` | `http://localhost:<API_PORT>` | Backend address for the `/api` rewrite and `npm test` |

`.env` is not committed to git; `.env.example` is the documented template. A value typed in the terminal wins over the file, for example `API_PORT=5000 npm start`.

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
| POST | `/api/bookings` | Body `{ "seatIds": [1,2], "customerName": "...", "customerEmail": "..." }`. **201** booked, **409** seat taken (includes `conflicts`), **400** invalid input, **503** still busy after many retries (very rare) |
| GET | `/api/bookings` | Booking history, with seat and event info |
| POST | `/api/admin/reset` | **Demo helper only:** frees all seats and deletes all bookings |

---

## Where each ACID property is implemented

In the code, search for the tags `[ATOMICITY]`, `[CONSISTENCY]`, `[ISOLATION]` and `[DURABILITY]`.

| Property | Meaning | File | Function / code |
|---|---|---|---|
| **Atomicity** | All or nothing | `bookingService.js` | `bookSeatsOnce()`: the seat update and the booking insert for **all** requested seats run in one `db.transaction("write")`. Any `throw` jumps to `catch`, which calls `tx.rollback()`. |
| **Consistency** | Rules always hold | `bookingService.js` | `validateBookingInput()`: name, email format, 1–5 seats, no duplicate IDs. In `bookSeatsOnce()`, seats must exist and be available. |
| | | `db.js` | Schema: `UNIQUE` on `bookings.seat_id`, `CHECK (status IN ('available','booked'))`, foreign keys (libSQL turns `foreign_keys` on for every connection) |
| **Isolation** | Concurrent users do not interfere | `bookingService.js` | `db.transaction("write")` = `BEGIN IMMEDIATE`. The conditional `UPDATE ... WHERE id = ? AND status = 'available'` is followed by a `rowsAffected === 0` check. `bookSeats()` retries when the write lock is busy. |
| **Durability** | Committed data survives | `db.js`, `bookingService.js` | `tx.commit()` happens before the 201 reply. Locally: file `booking.db`, `journal_mode = WAL`, `synchronous = FULL` (libSQL default). On Vercel: Turso's durable cloud storage. |

### The "check then act" race condition

A naive booking does two separate steps:

1. `SELECT status FROM seats WHERE id = 7` returns `'available'`
2. `UPDATE seats SET status = 'booked' WHERE id = 7`

If two users run step 1 at the same moment, **both** see `'available'` and **both** book the seat. This project fixes it in two ways:

- **One statement does the check and the action:** `UPDATE seats SET status='booked' WHERE id = ? AND status = 'available'`. If someone was faster, it changes **0 rows**, and we throw "Seat already booked".
- **`BEGIN IMMEDIATE`** (`db.transaction("write")`) takes the write lock at the start of the transaction, so booking transactions run one after another and never interleave. A booking that arrives while another holds the lock gets "database is busy". `bookSeats()` then waits a few random milliseconds and tries again, until it is its turn. In the 20-request test, 19 requests wait their turn this way, then each sees the seat is already booked and gets a 409.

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

## Deploying on Vercel (frontend + backend) with Turso

Everything here is free and needs no credit card: Vercel's Hobby plan and Turso's free plan. Both let you sign in with GitHub.

You create **two Vercel projects from the same GitHub repository**:

| Vercel project | Root Directory | What it runs |
|---|---|---|
| backend | `.` (the project folder) | `server.js`, the Express API (Vercel detects Express by itself) |
| frontend | `client` | The Next.js site. Its `/api/*` requests are forwarded to the backend. |

Why not keep `booking.db` on Vercel? A Vercel Function has no lasting, shared disk: the file would keep disappearing (no Durability), and two copies on two machines could each sell the same seat. So the deployed backend uses Turso, a hosted SQLite database.

### 1. Push the project to GitHub

Create an empty repository on GitHub, then:

```bash
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

### 2. Create the Turso database

1. Sign up at https://turso.tech (GitHub login works).
2. In the dashboard, create a database, for example `seat-booking`. Pick the location closest to Vercel's default region (Washington, D.C., USA: `iad1`) if you can.
3. Copy the database **URL**. It looks like `libsql://seat-booking-<you>.turso.io`.
4. Create a **token** for it and copy it.

You do not need to create tables: the backend creates them and adds the demo events on its first request.

### 3. Backend on Vercel

1. On https://vercel.com choose **Add New → Project** and import the repository.
2. Leave **Root Directory** as the project root (`./`). Vercel detects Express from `server.js`.
3. Under **Environment Variables** add:
   - `TURSO_DATABASE_URL` = the URL from step 2
   - `TURSO_AUTH_TOKEN` = the token from step 2
4. Click **Deploy**. When it finishes, copy the address, for example `https://seat-booking-api.vercel.app`, and open `https://seat-booking-api.vercel.app/api/events`. You should see the two events as JSON.

`vercel.json` sets the install command to `npm install --ignore-scripts`. Without it, the `postinstall` script would also install the whole Next.js client into the backend.

### 4. Frontend on Vercel

1. **Add New → Project** again and import the **same** repository.
2. Set **Root Directory** to `client`. The framework is detected as Next.js.
3. Under **Environment Variables** add `API_URL` = the backend address from step 3, for example `https://seat-booking-api.vercel.app` (no `/api`, no trailing slash).
4. Click **Deploy** and open the site.

`API_URL` is read when the site is **built**. If you change it later, redeploy the frontend project.

### Check the deployed backend

```bash
API_URL=https://seat-booking-api.vercel.app npm test
```

Note that `POST /api/admin/reset` is public on the deployed site. It is a demo helper, so anyone with the URL can clear the bookings.

---

## What would break without transactions?

- **Double booking:** two users check "is the seat free?" at the same time, both get "yes", and both pay for the same seat.
- **Half-finished bookings:** if the server crashed after marking the seat as booked but before saving the booking row, the seat would be "booked" by nobody, lost forever. The reverse is also possible: a booking row for a seat that still shows as free.
- **Partial multi-seat bookings:** a family wants seats 1, 2 and 3 together. Without atomicity they might get seats 1 and 3 but not 2, and be charged for seats they cannot use together.
- **Lost bookings:** without a durable commit, a user could see "Booking confirmed" and the booking would disappear after a power cut.

## ACID vs BASE (optional)

Large distributed systems (for example many NoSQL databases) often choose **BASE** instead: *Basically Available, Soft state, Eventually consistent*. They stay online and fast across many servers, but for a short time different users may see different data, and conflicts are fixed later. That is fine for likes or view counters, but not for selling a seat that exists only once. Seat booking needs one correct answer immediately, which is why this project uses ACID transactions.
