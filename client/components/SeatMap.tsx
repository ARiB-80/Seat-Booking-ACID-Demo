"use client";
// components/SeatMap.tsx
// Draws the stage marker and one row of seats per row letter (A, B, C ...).
import type { SeatItem } from "@/lib/types";
import Seat from "./Seat";
import styles from "./SeatMap.module.css";

interface SeatMapProps {
  seats: SeatItem[];
  selectedIds: number[];
  onToggle: (seat: SeatItem) => void;
}

// "B3" -> "B"
function rowOf(seatNumber: string): string {
  return seatNumber.replace(/\d+$/, "");
}

// Groups seats into rows, keeping the order the API sent them in.
function groupByRow(seats: SeatItem[]): [string, SeatItem[]][] {
  const rows = new Map<string, SeatItem[]>();
  for (const seat of seats) {
    const row = rowOf(seat.seat_number);
    rows.set(row, [...(rows.get(row) ?? []), seat]);
  }
  return Array.from(rows.entries());
}

export default function SeatMap({ seats, selectedIds, onToggle }: SeatMapProps) {
  if (seats.length === 0) {
    return <p className={styles.empty}>Loading seats…</p>;
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.stage} aria-hidden="true">
        Stage
      </div>
      <div className={styles.rows} role="group" aria-label="Seat map">
        {groupByRow(seats).map(([row, rowSeats]) => (
          <div key={row} className={styles.row}>
            <span className={styles.rowLabel} aria-hidden="true">
              {row}
            </span>
            {rowSeats.map((seat) => (
              <Seat
                key={seat.id}
                seat={seat}
                isSelected={selectedIds.includes(seat.id)}
                onToggle={onToggle}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
