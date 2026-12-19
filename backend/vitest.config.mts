import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
      MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017/mess_test_unused',
      CORS_ORIGINS: 'http://localhost:5173',
    },
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
