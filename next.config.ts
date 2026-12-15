import type { NextConfig } from "next";

const apiBackendUrl = (process.env.API_BACKEND_URL || "").replace(/\/+$/, "");
const parsedUploadMaxBytes = Number(process.env.UPLOAD_MAX_BYTES || 524288000);
const middlewareClientMaxBodySize =
  Number.isFinite(parsedUploadMaxBytes) && parsedUploadMaxBytes > 0
    ? parsedUploadMaxBytes
    : 524288000;

const nextConfig: NextConfig = {
  images: {
    unoptimized: true
  },
  experimental: {
    middlewareClientMaxBodySize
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
