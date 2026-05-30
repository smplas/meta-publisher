import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Asset uploads (videos especially) need bigger bodies than the 1MB
    // default. We cap files at 50MB in src/lib/assets.ts, so match that
    // here. Both knobs matter:
    //   - serverActions.bodySizeLimit gates the actual server action call
    //   - proxyClientMaxBodySize stops src/proxy.ts (auth) from truncating
    //     the body before it reaches the action
    serverActions: {
      bodySizeLimit: '50mb',
    },
    proxyClientMaxBodySize: '50mb',
  },
};

export default nextConfig;
