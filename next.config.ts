import type { NextConfig } from "next";

// The Supabase URL and publishable key are public values. Hosts may store them without the
// NEXT_PUBLIC_ prefix (SUPABASE_URL, SUPABASE_ANON_KEY), so expose whichever name is set.
const publicEnv: Record<string, string> = {};
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
if (supabaseUrl) publicEnv.NEXT_PUBLIC_SUPABASE_URL = supabaseUrl;
if (supabaseKey) publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY = supabaseKey;

const nextConfig: NextConfig = {
  env: publicEnv,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Defence in depth: never leak the page URL, never allow framing.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
