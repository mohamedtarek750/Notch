import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  distDir: process.env.NOTCH_NEXT_DIST_DIR ?? ".next",
  async rewrites() {
    const target = process.env.NOTCH_API_PROXY_TARGET?.replace(/\/$/, "");
    // The liveness view alone uses a final slash upstream. Preserve every
    // business-operation path and method exactly as specified in OpenAPI.
    return target ? [
      { source: "/api/v1/health", destination: `${target}/api/v1/health/` },
      { source: "/api/v1/:path*", destination: `${target}/api/v1/:path*` },
    ] : [];
  },
  cacheComponents: true,
  // The floating dev badge overlaps the sidebar footer in screenshots and demos.
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    // The advisor owner area is a sibling of this single Next application.
    root: path.resolve(__dirname, ".."),
    resolveAlias: {
      react: "./frontend/node_modules/react",
      "react-dom": "./frontend/node_modules/react-dom",
    },
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
