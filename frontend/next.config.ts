import type { NextConfig } from "next";
import { resolve } from "node:path";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    if (process.env.NODE_ENV !== "development") return [];

    // Use the same local origin for Next.js, the signup API, and Turnstile.
    return [{
      source: "/:path*",
      has: [{ type: "header", key: "host", value: "127\\.0\\.0\\.1:3001" }],
      destination: "http://localhost:3001/:path*",
      permanent: false,
    }];
  },
  turbopack: {
    root: resolve(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
