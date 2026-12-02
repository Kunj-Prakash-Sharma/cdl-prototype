import type { NextConfig } from "next";

const devTunnelHosts = process.env.NODE_ENV === "production" ? [] : ["*.trycloudflare.com"];

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  // The test server (`npm run dev:test`, Playwright) uses its own build folder, because Next 16 allows only one
  // dev server per build folder. That lets it run next to your normal `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Dev over a Cloudflare quick tunnel (testing Razorpay webhooks). Next blocks its dev assets for any hostname other
  // than localhost, so without this the page renders but never hydrates and buttons do nothing.
  allowedDevOrigins: devTunnelHosts,
  experimental: {
    // Server actions reject a request whose Origin differs from the host. This check also runs in production, so the
    // tunnel is allowed only in development (never widen CSRF protection in prod).
    serverActions: { allowedOrigins: devTunnelHosts },
  },
  cacheComponents: true,
  partialPrefetching: true,
  // /admin has no page of its own: Users is the only admin section so far. A config redirect (not a page that
  // calls redirect()) keeps Next's dev-time instant-navigation validation quiet. Logged-out visitors continue to
  // /login through proxy.ts.
  async redirects() {
    return [{ source: "/admin", destination: "/admin/users", permanent: false }];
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
