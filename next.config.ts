/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.EUNG_DIST_DIR || '.next',
};

export default nextConfig;