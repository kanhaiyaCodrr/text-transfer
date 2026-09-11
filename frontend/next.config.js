/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Consume the shared workspace package as raw TypeScript.
  transpilePackages: ['@text-transfer/shared'],
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'https://text-transfer-backend.onrender.com',
  },
};

module.exports = nextConfig;
