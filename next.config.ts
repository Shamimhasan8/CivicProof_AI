import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Expose the deploying Git commit (provided by Vercel at build time) as
    // non-sensitive public release metadata. No secrets belong here.
    NEXT_PUBLIC_GIT_COMMIT_SHA:
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_GIT_COMMIT_SHA ||
      "unavailable",
  },
};

export default nextConfig;
