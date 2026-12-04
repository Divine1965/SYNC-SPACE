import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (command === 'build') {
    let apiUrl;
    try {
      apiUrl = new URL(env.VITE_API_BASE_URL);
    } catch {
      throw new Error('Set VITE_API_BASE_URL to an absolute HTTPS API URL before building.');
    }
    if (
      apiUrl.protocol !== 'https:'
      || !apiUrl.pathname.replace(/\/+$/, '').endsWith('/api')
      || apiUrl.username
      || apiUrl.password
      || apiUrl.search
      || apiUrl.hash
    ) {
      throw new Error('VITE_API_BASE_URL must be an HTTPS URL ending in /api, without embedded credentials.');
    }
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.js',
      restoreMocks: true,
    },
  };
});

