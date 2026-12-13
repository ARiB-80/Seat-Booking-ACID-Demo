// tests/concurrency-test.js
// Proves the booking rules hold under pressure. Start the server first
// (npm start, or node server.js), then run: npm test
// To test the deployed backend: API_URL=https://your-backend.vercel.app npm test

const fs = require("fs");
const path = require("path");

// Same settings as the server: read .env if it exists.
const ENV_FILE = path.join(__dirname, "..", ".env");
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const BASE_URL = process.env.API_URL || `http://localhost:${Number(process.env.API_PORT) || 4000}`;
const API = `${BASE_URL.replace(/\/+$/, "")}/api`;
const PARALLEL_REQUESTS = 20;

let failures = 0;

function report(testName, passed, details) {
  console.log(`${passed ? "PASS" : "FAIL"}  ${testName}`);
  for (const line of details) console.log(`      ${line}`);
  if (!passed) failures++;
}

async function resetDatabase() {
  const res = await fetch(`${API}/admin/reset`, { method: "POST" });
  if (!res.ok) throw new Error(`Reset failed with HTTP ${res.status}`);
}

async function getSeatMap(eventId) {
  const res = await fetch(`${API}/events/${eventId}/seats`);
  const seats = await res.json();
  // Turn the list into { "A1": seat, "A2": seat, ... } for easy lookups.
  return Object.fromEntries(seats.map((seat) => [seat.seat_number, seat]));
}

function book(seatIds, customerName) {
  return fetch(`${API}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      seatIds,
      customerName,
      customerEmail: `${customerName.toLowerCase().replace(/\s+/g, ".")}@example.com`,
    }),
  });
}

// Test 1 [ISOLATION]: 20 users try to book the same seat at the same moment.
async function testSimultaneousBookings(eventId) {
  await resetDatabase();
  const seat = (await getSeatMap(eventId))["C4"];

  // Promise.all sends all 20 requests at once, without waiting in between.
  const responses = await Promise.all(
    Array.from({ length: PARALLEL_REQUESTS }, (_, i) => book([seat.id], `User ${i + 1}`))
  );

  const succeeded = responses.filter((r) => r.status === 201).length;
  const conflicted = responses.filter((r) => r.status === 409).length;
  const other = responses.length - succeeded - conflicted;

  const bookings = await (await fetch(`${API}/bookings`)).json();
  const rowsForSeat = bookings.filter((b) => b.seat_id === seat.id).length;

  report(
    `${PARALLEL_REQUESTS} simultaneous bookings of seat C4: exactly 1 succeeds`,
    succeeded === 1 && conflicted === PARALLEL_REQUESTS - 1 && other === 0 && rowsForSeat === 1,
    [
      `succeeded: ${succeeded}`,
      `failed with 409 Conflict: ${conflicted}`,
      `other responses: ${other}`,
      `booking rows in database for C4: ${rowsForSeat}`,
    ]
  );
}

// Test 2 [ATOMICITY]: book [A1, A2, A3] when A2 is already taken.
async function testMultiSeatAtomicity(eventId) {
  await resetDatabase();
  const before = await getSeatMap(eventId);

  const first = await book([before.A2.id], "Early Bird");
  if (first.status !== 201) throw new Error(`Setup failed: could not book A2 (HTTP ${first.status})`);

  const res = await book([before.A1.id, before.A2.id, before.A3.id], "Late Comer");
  const body = await res.json();
  const after = await getSeatMap(eventId);

  report(
    "Multi-seat booking [A1, A2, A3] with A2 taken books nothing",
    res.status === 409 &&
      after.A1.status === "available" &&
      after.A3.status === "available" &&
      after.A2.status === "booked",
    [
      `response: HTTP ${res.status}, conflicts = ${JSON.stringify(body.conflicts)}`,
      `A1 is ${after.A1.status}, A2 is ${after.A2.status}, A3 is ${after.A3.status}`,
    ]
  );
}

async function main() {
  console.log(`Running booking tests against ${API}\n`);
  try {
    const events = await (await fetch(`${API}/events`)).json();
    const eventId = events[0].id;
    await testSimultaneousBookings(eventId);
    await testMultiSeatAtomicity(eventId);
  } catch (err) {
    console.error(`\nFAIL  Could not run the tests: ${err.message}`);
    console.error("      Is the server running? Start it with: npm start");
    process.exit(1);
  }

  console.log(failures === 0 ? "\nAll tests PASSED." : `\n${failures} test(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
