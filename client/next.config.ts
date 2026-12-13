// next.config.ts
// Forwards every /api/* request from the browser to the Express server.
// The browser only ever talks to port 3000, so CORS is not needed.
import type { NextConfig } from "next";

const API_PORT = process.env.API_PORT ?? "4000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `http://localhost:${API_PORT}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
