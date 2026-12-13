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

### Settings (.env)

All settings are optional. They live in a `.env` file in the project folder, which Express, the test and the Next.js rewrite all read (using Node's built-in `process.loadEnvFile`, no extra package). To create it:

```bash
cp .env.example .env
```

| Variable | Default | Used for |
|---|---|---|
| `API_PORT` | `4000` | Port Express listens on locally |
| `DB_PATH` | `booking.db` | Location of the SQLite file (relative to the project folder) |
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

## Deploying (frontend on Vercel, backend on Render)

The Next.js site goes to **Vercel** and the Express API + SQLite go to **Render**. The browser only talks to the Vercel site: Vercel forwards `/api/*` to Render (the rewrite in `client/next.config.ts`), so there is still no CORS.

Why not put the backend on Vercel too? Vercel runs code as short-lived serverless functions with a temporary disk that is not shared between instances. `booking.db` would keep disappearing (no Durability), and two instances with two separate copies could each sell the same seat.

### 1. Push the project to GitHub

Create an empty repository on GitHub, then:

```bash
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

### 2. Backend on Render

1. On https://dashboard.render.com choose **New → Blueprint** and pick your repository. Render reads `render.yaml` and creates the `seat-booking-api` web service.
2. When it is live, copy its URL (for example `https://seat-booking-api.onrender.com`) and open `https://seat-booking-api.onrender.com/api/events`. You should see the two events as JSON.

`render.yaml` uses Render's **free plan**, with the build command `npm install` and the start command `node server.js`. Express listens on the `PORT` that Render provides.

> **Free plan and Durability:** free Render services have no persistent disk. The database starts empty again (with fresh seed data) after every redeploy and every time the service goes to sleep (after 15 idle minutes). Bookings are still ACID-safe while it runs (one server, one database file), but show the restart demo (step 6) **locally**.
>
> To make bookings survive restarts on Render, upgrade to the Starter plan (about $7/month). In `render.yaml`:
> 1. set `plan: starter`;
> 2. add the env var `DB_PATH=/var/data/booking.db`;
> 3. add a 1 GB `disk` mounted at `/var/data`.
>
> The comment at the top of `render.yaml` shows the exact lines.

### 3. Frontend on Vercel

1. On https://vercel.com choose **Add New → Project** and import the same repository.
2. Set **Root Directory** to `client`. The framework is detected as Next.js.
3. Under **Environment Variables** add `API_URL` = your Render URL, for example `https://seat-booking-api.onrender.com` (no `/api`, no trailing slash).
4. Click **Deploy**.

`API_URL` is read when the site is **built**. If you change it later, redeploy the Vercel project.

### Before a live demo on the deployed site

- Free Render services sleep. Open the Render URL a minute before you present so it is awake (the first request can take about 50 seconds).
- Run the concurrency test against the live backend:

```bash
API_URL=https://seat-booking-api.onrender.com npm test
```

- `POST /api/admin/reset` is public on the deployed site. It is a demo helper, so anyone with the URL can clear the bookings.

---

## What would break without transactions?

- **Double booking:** two users check "is the seat free?" at the same time, both get "yes", and both pay for the same seat.
- **Half-finished bookings:** if the server crashed after marking the seat as booked but before saving the booking row, the seat would be "booked" by nobody, lost forever. The reverse is also possible: a booking row for a seat that still shows as free.
- **Partial multi-seat bookings:** a family wants seats 1, 2 and 3 together. Without atomicity they might get seats 1 and 3 but not 2, and be charged for seats they cannot use together.
- **Lost bookings:** without a durable commit, a user could see "Booking confirmed" and the booking would disappear after a power cut.

## ACID vs BASE (optional)

Large distributed systems (for example many NoSQL databases) often choose **BASE** instead: *Basically Available, Soft state, Eventually consistent*. They stay online and fast across many servers, but for a short time different users may see different data, and conflicts are fixed later. That is fine for likes or view counters, but not for selling a seat that exists only once. Seat booking needs one correct answer immediately, which is why this project uses ACID transactions.
