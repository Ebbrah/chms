import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseHostname = supabaseUrl ? new URL(supabaseUrl).hostname : undefined;

const nextConfig: NextConfig = {
  // Client screens (pledge dialog, weekly grid) need the same mode as the server.
  // The VM already sets DEPLOYMENT_MODE=single-parish; this publishes it at build time.
  env: {
    NEXT_PUBLIC_DEPLOYMENT_MODE:
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE ?? process.env.DEPLOYMENT_MODE ?? "platform",
  },
  experimental: {
    // Poster/flier uploads send base64 through server actions.
    serverActions: {
      // Seed import sends the parsed congregation list (up to 7,000 rows) through a server action.
      bodySizeLimit: "12mb",
    },
    optimizePackageImports: ["lucide-react", "date-fns"],
  },
  images: {
    remotePatterns: supabaseHostname
      ? [
          {
            protocol: "https",
            hostname: supabaseHostname,
            pathname: "/storage/v1/object/public/**",
          },
        ]
      : [],
  },
};

export default nextConfig;
