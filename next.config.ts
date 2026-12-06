import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The approved Ledgerwise knowledge base is read from disk at run time (src/lib/kb), so it must be
  // shipped with the server code on Vercel.
  outputFileTracingIncludes: {
    "/*": ["./docs/ledgerwise-kb.md"],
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
