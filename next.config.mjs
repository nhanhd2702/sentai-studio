/** @type {import('next').NextConfig} */
const distDir = process.env.SENTAI_DIST_DIR?.trim();

const nextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  ...(distDir ? { distDir } : {}),
};

export default nextConfig;
