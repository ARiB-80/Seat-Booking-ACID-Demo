"use client";
// components/EventSelector.tsx
// Dropdown to choose which event's seat map to show.
import type { EventItem } from "@/lib/types";
import styles from "./EventSelector.module.css";

interface EventSelectorProps {
  events: EventItem[];
  selectedId: number | null;
  onChange: (eventId: number) => void;
}

export default function EventSelector({ events, selectedId, onChange }: EventSelectorProps) {
  const selected = events.find((e) => e.id === selectedId);

  return (
    <div className={styles.field}>
      <label htmlFor="event-select" className={styles.label}>
        Event
      </label>
      <select
        id="event-select"
        className={styles.select}
        value={selectedId ?? ""}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={events.length === 0}
      >
        {events.length === 0 && <option value="">Loading events…</option>}
        {events.map((event) => (
          <option key={event.id} value={event.id}>
            {event.name}
          </option>
        ))}
      </select>
      {selected && (
        <p className={styles.meta}>
          {[selected.venue, selected.event_date].filter(Boolean).join(" · ")}
        </p>
      )}
    </div>
  );
}
