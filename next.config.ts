import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  fallbacks: {
    document: "/~offline",
  },
  // Keep next-pwa's HTML/RSC/API caches. A custom runtimeCaching array otherwise
  // replaces those defaults, which blocked offline navigation from a loaded dashboard.
  extendDefaultRuntimeCaching: true,
  cacheOnFrontEndNav: true,
  reloadOnOnline: false,
  workboxOptions: {
    runtimeCaching: [
      {
        urlPattern: /^\/procedures\/.*$/,
        handler: "CacheFirst",
        options: {
          cacheName: "eic-procedures-v2",
          expiration: {
            maxEntries: 100,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 Days
          },
          cacheableResponse: {
            statuses: [0, 200],
          },
        },
      },
      {
        // Authenticated JSON must not be stored in a shared service-worker cache.
        urlPattern: ({ sameOrigin, url }) =>
          sameOrigin && url.pathname.startsWith("/api/"),
        handler: "NetworkOnly",
        method: "GET",
        options: {
          cacheName: "apis",
        },
      },
    ],
  },
});

const nextConfig: NextConfig = {
  output: "standalone",
  async headers() {
    return [
      {
        source: "/procedures/:path*",
        headers: [
          { key: "Content-Disposition", value: "attachment" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Content-Security-Policy",
            value: "sandbox; default-src \'none\'",
          },
        ],
      },
    ];
  },
};

export default withPWA(nextConfig);
