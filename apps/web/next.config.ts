import type { NextConfig } from "next";

const INTERNAL_WORKER_URL =
  process.env.INTERNAL_WORKER_URL || "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${INTERNAL_WORKER_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
