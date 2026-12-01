import type { NextConfig } from "next";

const rawBackendUrl = process.env.BACKEND_URL?.trim();
if (!rawBackendUrl) {
  throw new Error(
    'FATAL: Required environment variable "BACKEND_URL" is missing or empty.'
  );
}
const backendUrl = rawBackendUrl.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
