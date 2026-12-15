import type { NextConfig } from "next";

const apiBackendUrl = (process.env.API_BACKEND_URL || "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  images: {
    unoptimized: true
  },
  serverExternalPackages: ["@prisma/client", "bcryptjs", "bullmq", "ioredis"],
  async rewrites() {
    if (!apiBackendUrl) return [];
    return [
      {
        source: "/api/:path*",
        destination: `${apiBackendUrl}/api/:path*`
      }
    ];
  }
};

export default nextConfig;
