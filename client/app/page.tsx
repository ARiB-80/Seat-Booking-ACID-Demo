"use client";
// app/page.tsx
// The only page. It owns the shared state (events, seats, selection,
// message, history) and passes it down to the components as props.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiRequestError, createBooking, fetchBookings, fetchEvents, fetchSeats } from "@/lib/api";
import type { Booking, EventItem, SeatItem, StatusInfo } from "@/lib/types";
import AcidInfoPanel from "@/components/AcidInfoPanel";
import BookingForm from "@/components/BookingForm";
import BookingHistory from "@/components/BookingHistory";
import EventSelector from "@/components/EventSelector";
import SeatLegend from "@/components/SeatLegend";
import SeatMap from "@/components/SeatMap";
import StatusMessage from "@/components/StatusMessage";
import styles from "./page.module.css";

const MAX_SEATS = 5;
const POLL_INTERVAL_MS = 3000;
const OFFLINE_TEXT = "Cannot reach the booking server. It may be starting up, so try again in a moment.";

// ["B3"] -> "Seat B3 was"   ["B3", "B4"] -> "Seats B3, B4 were"
function seatPhrase(seatNumbers: string[]): string {
  return seatNumbers.length === 1
    ? `Seat ${seatNumbers[0]} was`
    : `Seats ${seatNumbers.join(", ")} were`;
}

export default function HomePage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventId, setEventId] = useState<number | null>(null);
  const [seats, setSeats] = useState<SeatItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isBooking, setIsBooking] = useState(false);

  // Remembers the current event, so a slow reply for an old event is ignored.
  const eventIdRef = useRef<number | null>(null);

  // Loads the seat map and the booking history from the API.
  const refresh = useCallback(async (id: number) => {
    try {
      const [seatData, bookingData] = await Promise.all([fetchSeats(id), fetchBookings()]);
      if (id !== eventIdRef.current) return;
      setSeats(seatData);
      setBookings(bookingData);
      setStatus((prev) => (prev?.text === OFFLINE_TEXT ? null : prev));
    } catch {
      setStatus((prev) => (prev?.text === OFFLINE_TEXT ? prev : { kind: "error", text: OFFLINE_TEXT }));
    }
  }, []);

  // Load the list of events once, and pick the first one.
  useEffect(() => {
    fetchEvents()
      .then((data) => {
        setEvents(data);
        if (data.length > 0) setEventId(data[0].id);
      })
      .catch(() => setStatus({ kind: "error", text: OFFLINE_TEXT }));
  }, []);

  // Poll every 3 seconds, so a second browser tab sees new bookings.
  // The cleanup function stops the timer when the event changes or the
  // page closes.
  useEffect(() => {
    eventIdRef.current = eventId;
    if (eventId === null) return;
    refresh(eventId);
    const timer = setInterval(() => refresh(eventId), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [eventId, refresh]);

  // If someone else books a seat we had selected, drop it from the
  // selection and say which seat it was (never drop it silently).
  useEffect(() => {
    if (isBooking) return; // our own booking is in progress, not "someone else"
    const lost = seats.filter((s) => s.status === "booked" && selectedIds.includes(s.id));
    if (lost.length === 0) return;
    const lostIds = lost.map((s) => s.id);
    setSelectedIds((prev) => prev.filter((id) => !lostIds.includes(id)));
    setStatus({
      kind: "error",
      text: `${seatPhrase(lost.map((s) => s.seat_number))} just booked by someone else and removed from your selection.`,
    });
  }, [seats, selectedIds, isBooking]);

  function handleEventChange(id: number) {
    setEventId(id);
    setSeats([]);
    setSelectedIds([]);
    setStatus(null);
  }

  function handleToggleSeat(seat: SeatItem) {
    if (seat.status === "booked") return;
    if (!selectedIds.includes(seat.id) && selectedIds.length >= MAX_SEATS) {
      setStatus({ kind: "info", text: `You can book at most ${MAX_SEATS} seats at once.` });
      return;
    }
    // The updater form always works on the latest selection.
    setSelectedIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      return prev.length >= MAX_SEATS ? prev : [...prev, seat.id];
    });
  }

  async function handleBook(customerName: string, customerEmail: string) {
    if (eventId === null || selectedIds.length === 0) return;
    setIsBooking(true);
    setStatus(null);
    try {
      const result = await createBooking({ seatIds: selectedIds, customerName, customerEmail });
      const numbers = result.bookings.map((b) => b.seat_number);
      setSelectedIds([]);
      setStatus({
        kind: "success",
        text: `Booking confirmed! ${numbers.length === 1 ? "Seat" : "Seats"} ${numbers.join(", ")} for ${result.bookings[0].event_name}.`,
      });
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        // The whole transaction was rolled back: nothing was booked.
        // Deselect only the seats that were taken, so the user can retry.
        const takenIds = seats.filter((s) => err.conflicts.includes(s.seat_number)).map((s) => s.id);
        setSelectedIds((prev) => prev.filter((id) => !takenIds.includes(id)));
        setStatus({
          kind: "error",
          text: `${seatPhrase(err.conflicts)} just booked by someone else. Your booking was cancelled, no seats were charged.`,
        });
      } else if (err instanceof ApiRequestError) {
        setStatus({ kind: "error", text: err.message });
      } else {
        setStatus({ kind: "error", text: OFFLINE_TEXT });
      }
    } finally {
      await refresh(eventId);
      setIsBooking(false);
    }
  }

  const selectedSeats = selectedIds
    .map((id) => seats.find((s) => s.id === id))
    .filter((s): s is SeatItem => s !== undefined);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.kicker}>ACID transactions demo</p>
        <h1>Book your seat.</h1>
        <p className={styles.lead}>
          One seat, one person. Even when two people click at the same moment.
        </p>
      </header>

      <div className={styles.layout}>
        <section className={styles.mapColumn} aria-label="Choose seats">
          <EventSelector events={events} selectedId={eventId} onChange={handleEventChange} />
          <SeatMap seats={seats} selectedIds={selectedIds} onToggle={handleToggleSeat} />
          <SeatLegend />
        </section>

        <aside className={styles.formColumn}>
          <BookingForm
            selectedSeats={selectedSeats}
            maxSeats={MAX_SEATS}
            isBooking={isBooking}
            onSubmit={handleBook}
            onClearSelection={() => setSelectedIds([])}
          />
          <StatusMessage status={status} onDismiss={() => setStatus(null)} />
        </aside>
      </div>

      <BookingHistory bookings={bookings} />
      <AcidInfoPanel />
    </main>
  );
}
