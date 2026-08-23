import path from 'node:path';
import type { NextConfig } from 'next';

/*
 * Load the single repo-root .env.
 *
 * Next.js only auto-loads .env files from the app directory (apps/web), but this repo
 * deliberately keeps ONE .env at the root so that docker compose, the Prisma CLI and the
 * app all read the same file — three copies of DATABASE_URL is a guaranteed source of
 * "works in dev, broken in Docker" bugs.
 *
 * `process.loadEnvFile` is Node's own --env-file implementation, so real environment
 * variables always win over the file. In Docker the file is absent and every value comes
 * from the container environment, which is why a missing file is not an error.
 */
try {
  process.loadEnvFile(path.join(import.meta.dirname, '../../.env'));
} catch {
  // No .env present — expected in containers and CI.
}

const isDev = process.env.NODE_ENV === 'development';

/**
 * Content Security Policy.
 *
 * Three entries need explaining:
 *
 *  - `connect-src` is deliberately broad across schemes. The LiveKit signalling URL is
 *    chosen at RUNTIME (the token endpoint returns it), so it cannot be enumerated when
 *    these headers are compiled at build time — a Docker image built once and deployed
 *    against three different LiveKit hosts must work in all three. It also has to cover
 *    both the WebSocket and the plain HTTP request livekit-client makes to /rtc/v1/validate
 *    to produce a readable error, and Chrome matches `ws://` URLs against `http:` source
 *    expressions, so `ws:` alone is not sufficient. Omitting `http:` here manifests as a
 *    call that connects, shows both participants, then dies with "lost contact with the
 *    media server" — which is a genuinely miserable thing to debug.
 *
 *    TO TIGHTEN THIS: replace the scheme sources with your own hosts, e.g.
 *      "connect-src 'self' wss://livekit.yourdomain.com https://livekit.yourdomain.com"
 *
 *  - `media-src blob:` is mandatory: MediaStream objects attached to <video> are exposed
 *    as blob: URLs, so screen share and camera go black without it.
 *
 *  - `script-src` needs 'unsafe-inline' for Next's bootstrap payload regardless, so this
 *    policy is defence in depth rather than a complete XSS mitigation on its own.
 */
const csp = [
  "default-src 'self'",
  // Next injects inline bootstrap scripts; dev additionally needs eval for HMR.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob: mediastream:",
  "connect-src 'self' ws: wss: http: https:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Without display-capture=(self) the browser silently refuses getDisplayMedia().
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Next 16 writes AGENTS.md / CLAUDE.md into the repo on first dev run. This project
  // documents itself in README.md and docs/, so opt out rather than carry generated
  // files that drift from the hand-written ones.
  agentRules: false,

  // These workspace packages ship TypeScript source rather than a build artefact.
  transpilePackages: ['@gameroom/config', '@gameroom/database'],

  // Native/heavy Node modules must not be bundled into the server output.
  serverExternalPackages: ['@prisma/client', 'bcryptjs', 'ioredis', 'pino', 'pino-pretty'],

  // Minimal self-contained server bundle for the Docker image.
  output: 'standalone',
  // In a monorepo, tell the tracer where the real root is or it walks up and misses
  // hoisted node_modules.
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),

  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
