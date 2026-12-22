import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep Turbopack scoped to this project so a lockfile in a parent directory
  // cannot widen the workspace root.
  turbopack: { root: process.cwd() },
  async headers() {
    return [
      { source: "/((?!_next/static).*)", headers: [
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ] },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
};

export default nextConfig;
