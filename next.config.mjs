/** @type {import('next').NextConfig} */
const nextConfig = {
  // Ship the bundled hadith collection (written by scripts/build-data.mjs
  // before each build) inside every API function, so it is read from
  // local disk instead of being downloaded on each cold start.
  outputFileTracingIncludes: {
    "/api/**/*": ["./data/jami/jami.json"],
  },
};
export default nextConfig;
