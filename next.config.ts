import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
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
        urlPattern: ({ sameOrigin, url }) =>
          sameOrigin &&
          (url.pathname === "/api/dashboard" ||
            url.pathname.startsWith("/api/equipment/")),
        handler: "NetworkFirst",
        method: "GET",
        options: {
          cacheName: "ett-offline-reads",
          expiration: {
            maxEntries: 200,
            maxAgeSeconds: 24 * 60 * 60,
          },
          networkTimeoutSeconds: 5,
          cacheableResponse: {
            statuses: [0, 200],
          },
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
