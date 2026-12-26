/** @type {import('next').NextConfig} */
const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Pages behind login render in the browser only (after the session loads), so Next.js can't check them
    // for instant navigation. Only check segments that export `instant` themselves: no dev-overlay insight
    // ("segment dropped from rendering") on every page.
    instantInsights: { validationLevel: "manual-warning" },
  },
  // The dev-only "N" badge sits on top of the mobile bottom bar
  devIndicators: false,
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
