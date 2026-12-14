import { defineConfig } from 'vitest/config'

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgresql://kotona:kotona@localhost:5433/kotona_test'

export default defineConfig({
  test: {
    env: { DATABASE_URL: testDatabaseUrl, NODE_ENV: 'test' },
    globalSetup: './test/global-setup.ts',
    // Tests share one database, so run files one after another.
    fileParallelism: false,
  },
})
