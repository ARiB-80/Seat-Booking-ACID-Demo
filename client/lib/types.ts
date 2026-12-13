// lib/types.ts
// The shapes of the data the Express API sends back.
// Field names match the database columns (snake_case).

export type SeatStatus = "available" | "booked";

export interface EventItem {
  id: number;
  name: string;
  venue: string | null;
  event_date: string | null;
}

export interface SeatItem {
  id: number;
  event_id: number;
  seat_number: string; // e.g. "B3"
  status: SeatStatus;
}

export interface Booking {
  id: number;
  customer_name: string;
  customer_email: string;
  booked_at: string;
  seat_id: number;
  seat_number: string;
  event_id: number;
  event_name: string;
}

// Body of POST /api/bookings
export interface BookingRequest {
  seatIds: number[];
  customerName: string;
  customerEmail: string;
}

// 201 response of POST /api/bookings
export interface BookingSuccessResponse {
  message: string;
  bookings: Booking[];
}

// Every error response: 409 responses also list the taken seats.
export interface ApiErrorResponse {
  error: string;
  conflicts?: string[];
}

// What the status message area shows.
export interface StatusInfo {
  kind: "success" | "error" | "info";
  text: string;
}
