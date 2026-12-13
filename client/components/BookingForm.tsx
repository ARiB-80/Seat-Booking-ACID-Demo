"use client";
// components/BookingForm.tsx
// Name + email inputs, a summary of the selected seats and the Book button.
import { useState, type FormEvent } from "react";
import type { SeatItem } from "@/lib/types";
import styles from "./BookingForm.module.css";

interface BookingFormProps {
  selectedSeats: SeatItem[];
  maxSeats: number;
  isBooking: boolean;
  onSubmit: (customerName: string, customerEmail: string) => void;
  onClearSelection: () => void;
}

export default function BookingForm({
  selectedSeats,
  maxSeats,
  isBooking,
  onSubmit,
  onClearSelection,
}: BookingFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const hasSeats = selectedSeats.length > 0;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); // stop the browser from reloading the page
    onSubmit(name, email);
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <h2>Your booking</h2>

      <div className={styles.summary} aria-live="polite">
        <span className={styles.label}>
          Selected seats ({selectedSeats.length}/{maxSeats})
        </span>
        {hasSeats ? (
          <div className={styles.chips}>
            {selectedSeats.map((seat) => (
              <span key={seat.id} className={styles.chip}>
                {seat.seat_number}
              </span>
            ))}
            <button type="button" className={styles.clear} onClick={onClearSelection}>
              Clear
            </button>
          </div>
        ) : (
          <p className={styles.hint}>Tap seats on the map to select up to {maxSeats}.</p>
        )}
      </div>

      <label className={styles.field}>
        <span className={styles.label}>Name</span>
        <input
          className={styles.input}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          required
        />
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Email</span>
        <input
          className={styles.input}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </label>

      <button type="submit" className={styles.submit} disabled={!hasSeats || isBooking}>
        {isBooking ? "Booking…" : "Book Now"}
      </button>
    </form>
  );
}
