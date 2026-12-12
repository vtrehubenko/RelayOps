import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@relayops/shared'],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.API_URL ?? 'http://127.0.0.1:3001'}/:path*`,
      },
    ];
  },
};
export default config;
