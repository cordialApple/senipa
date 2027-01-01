import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Bundling `ws` breaks its optional native add-on, which crashes every Neon
  // query with "b.mask is not a function".
  serverExternalPackages: ['ws'],
};

export default nextConfig;
