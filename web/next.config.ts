import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repo root also holds a Python project; keep Next's file tracing inside web/.
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  // brain.json is read at runtime (lib/brain.ts), so tell the bundler to ship it when it exists.
  outputFileTracingIncludes: { "/**": ["./data/brain.json"] },
};

export default nextConfig;
