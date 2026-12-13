// next.config.ts
// Forwards every /api/* request from the browser to the Express server.
// The browser only ever talks to this site, so CORS is not needed.
//
// Locally the API is http://localhost:4000 (or API_PORT).
// When deployed, set API_URL to the backend address, for example
// API_URL=https://seat-booking-api.onrender.com
// Vercel reads this at BUILD time: after changing it, redeploy.
import type { NextConfig } from "next";

const API_URL = (
  process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? "4000"}`
).replace(/\/+$/, ""); // drop a trailing slash if someone adds one

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${API_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
