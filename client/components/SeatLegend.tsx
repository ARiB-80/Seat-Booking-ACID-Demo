// components/SeatLegend.tsx
// Explains the three seat states using the same icons as the seat map.
import { MdEventSeat, MdOutlineEventSeat } from "react-icons/md";
import styles from "./SeatLegend.module.css";

export default function SeatLegend() {
  return (
    <ul className={styles.legend} aria-label="Seat legend">
      <li>
        <MdOutlineEventSeat aria-hidden="true" className={`${styles.icon} ${styles.available}`} />
        Available
      </li>
      <li>
        <MdEventSeat aria-hidden="true" className={`${styles.icon} ${styles.selected}`} />
        Selected
      </li>
      <li>
        <MdEventSeat aria-hidden="true" className={`${styles.icon} ${styles.booked}`} />
        Booked
      </li>
    </ul>
  );
}
