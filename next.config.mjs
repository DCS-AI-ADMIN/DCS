/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['@react-pdf/renderer'],
  // Document routes + closing/documents pages (server actions) need Noto fonts on Vercel.
  outputFileTracingIncludes: {
    '/[yard]/documents/**': ['./fonts/**'],
    '/[yard]/closing': ['./fonts/**'],
    '/[yard]/closing/**': ['./fonts/**'],
    '/[yard]/documents': ['./fonts/**'],
  },
  experimental: {
    agentUpgrade: 'security',
    serverActions: {
      bodySizeLimit: '8mb',
    },
  },
}

export default nextConfig
