import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    headers: {
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'Strict-Transport-Security': "max-age=63072000; includeSubDomains; preload",
      'X-Content-Type-Options': "nosniff",
      'X-Frame-Options': "DENY",
      'Referrer-Policy': "strict-origin-when-cross-origin",
      'Permissions-Policy': "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      'Cross-Origin-Opener-Policy': "same-origin",
      'Cross-Origin-Resource-Policy': "same-origin",
    }
  },
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: { manualChunks: { phaser: ['phaser'] } }
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
});
