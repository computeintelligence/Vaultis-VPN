import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The preview proxy forwards the sandbox hostname, which rotates, so the
 * allowlist is built from the environment instead of being hardcoded.
 */
const sandboxDomain = process.env.BASE44_SANDBOX_HOST_DOMAIN;
const additionalHosts = process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS;
const allowedHosts = [additionalHosts, sandboxDomain ? `.${sandboxDomain}` : null, 'localhost', '127.0.0.1']
  .filter((host): host is string => Boolean(host));

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
    watch: { usePolling: true },
    proxy: {
      '/api': {
        target: process.env.API_URL ?? 'http://api:8787',
        changeOrigin: false,
        ws: true,
      },
    },
  },
});
