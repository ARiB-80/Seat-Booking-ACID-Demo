// components/BookingHistory.tsx
// Table of every booking, newest first (one row per booked seat).
import type { Booking } from "@/lib/types";
import styles from "./BookingHistory.module.css";

interface BookingHistoryProps {
  bookings: Booking[];
}

// SQLite stores "2026-12-13 16:02:16" in UTC. Show it in the user's local time.
function formatTime(sqliteUtc: string): string {
  const date = new Date(`${sqliteUtc.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? sqliteUtc : date.toLocaleString();
}

export default function BookingHistory({ bookings }: BookingHistoryProps) {
  return (
    <section className={styles.section} aria-labelledby="history-heading">
      <h2 id="history-heading">Booking history</h2>
      {bookings.length === 0 ? (
        <p className={styles.empty}>No bookings yet.</p>
      ) : (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Event</th>
                <th scope="col">Seat</th>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Booked at</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td>{b.id}</td>
                  <td>{b.event_name}</td>
                  <td className={styles.seat}>{b.seat_number}</td>
                  <td>{b.customer_name}</td>
                  <td>{b.customer_email}</td>
                  <td>{formatTime(b.booked_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
