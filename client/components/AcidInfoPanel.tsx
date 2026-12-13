// components/AcidInfoPanel.tsx
// Collapsible plain-language explanation of ACID and where this app shows it.
// <details>/<summary> give us open/close for free, with no React state.
import styles from "./AcidInfoPanel.module.css";

const PROPERTIES = [
  {
    letter: "A",
    name: "Atomicity",
    meaning: "A transaction is all or nothing.",
    demo: "Booking 3 seats is one transaction. If even one seat is taken, none of the 3 are booked.",
  },
  {
    letter: "C",
    name: "Consistency",
    meaning: "The data always follows the rules.",
    demo: "Input is validated, and the database itself refuses a second booking for the same seat (UNIQUE) or an unknown seat status (CHECK).",
  },
  {
    letter: "I",
    name: "Isolation",
    meaning: "Users working at the same time do not interfere.",
    demo: "Each booking is a write transaction (BEGIN IMMEDIATE), so bookings run one after another. 20 people clicking at once: exactly 1 gets the seat.",
  },
  {
    letter: "D",
    name: "Durability",
    meaning: "Once confirmed, data is never lost.",
    demo: "A booking is confirmed only after COMMIT has saved it: to the booking.db file locally, or to the Turso cloud database when deployed. Restart the server and it is still there.",
  },
];

export default function AcidInfoPanel() {
  return (
    <details className={styles.panel}>
      <summary className={styles.summary}>
        <h2>How this app shows ACID</h2>
      </summary>
      <dl className={styles.grid}>
        {PROPERTIES.map((p) => (
          <div key={p.name} className={styles.item}>
            <span className={styles.letter} aria-hidden="true">
              {p.letter}
            </span>
            <dt className={styles.name}>{p.name}</dt>
            <dd className={styles.meaning}>{p.meaning}</dd>
            <dd className={styles.demo}>{p.demo}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
