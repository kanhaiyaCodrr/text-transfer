/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Consume the shared workspace package as raw TypeScript.
  transpilePackages: ['@text-transfer/shared'],
};

module.exports = nextConfig;
