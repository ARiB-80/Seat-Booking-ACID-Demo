"use client";
// components/Seat.tsx
// One seat: a <button> with a seat icon. Colour AND aria-label show the
// state, so it does not depend on colour alone.
import { MdEventSeat, MdOutlineEventSeat } from "react-icons/md";
import type { SeatItem } from "@/lib/types";
import styles from "./Seat.module.css";

interface SeatProps {
  seat: SeatItem;
  isSelected: boolean;
  onToggle: (seat: SeatItem) => void;
}

export default function Seat({ seat, isSelected, onToggle }: SeatProps) {
  const isBooked = seat.status === "booked";
  const state = isBooked ? "booked" : isSelected ? "selected" : "available";
  const Icon = state === "available" ? MdOutlineEventSeat : MdEventSeat;

  return (
    <button
      type="button"
      className={`${styles.seat} ${styles[state]}`}
      onClick={() => onToggle(seat)}
      disabled={isBooked}
      aria-pressed={isBooked ? undefined : isSelected}
      aria-label={`Seat ${seat.seat_number}, ${state}`}
      title={`${seat.seat_number}: ${state}`}
    >
      <Icon aria-hidden="true" className={styles.icon} />
    </button>
  );
}
