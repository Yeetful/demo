import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The agent libs run server-side only; keep wallet/x402 deps out of the client bundle.
  serverExternalPackages: ["viem"],
  // This app is the build root even though a parent dir also has a lockfile.
  turbopack: { root: __dirname },
};

export default nextConfig;
