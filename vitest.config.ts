import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer'),
      '@charts': resolve(__dirname, 'src/renderer/charts'),
      '@store': resolve(__dirname, 'src/renderer/store'),
      '@ui': resolve(__dirname, 'src/renderer/ui'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/frontend/**/*.test.ts', 'tests/frontend/**/*.test.tsx'],
  },
});
