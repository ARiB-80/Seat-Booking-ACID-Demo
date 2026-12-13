// lib/api.ts
// Small typed wrappers around fetch. URLs are relative (/api/...), and
// next.config.ts forwards them to the Express server.

import type {
  ApiErrorResponse,
  Booking,
  BookingRequest,
  BookingSuccessResponse,
  EventItem,
  SeatItem,
} from "./types";

// Thrown for any non-2xx response, so callers can check the status code.
export class ApiRequestError extends Error {
  status: number;
  conflicts: string[];

  constructor(status: number, body: ApiErrorResponse) {
    super(body.error);
    this.name = "ApiRequestError";
    this.status = status;
    this.conflicts = body.conflicts ?? [];
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const errorBody = isApiError(body)
      ? body
      : { error: `Request failed (HTTP ${res.status}). Is the API server running?` };
    throw new ApiRequestError(res.status, errorBody);
  }
  return body as T;
}

function isApiError(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { error?: unknown }).error === "string"
  );
}

export function fetchEvents(): Promise<EventItem[]> {
  return request<EventItem[]>("/api/events");
}

export function fetchSeats(eventId: number): Promise<SeatItem[]> {
  return request<SeatItem[]>(`/api/events/${eventId}/seats`);
}

export function fetchBookings(): Promise<Booking[]> {
  return request<Booking[]>("/api/bookings");
}

export function createBooking(data: BookingRequest): Promise<BookingSuccessResponse> {
  return request<BookingSuccessResponse>("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
