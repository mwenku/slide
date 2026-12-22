import configuration from './jest.config.mjs'

export default {
    ...configuration,
    testMatch: ['<rootDir>/apps/partners/test/integration/**/*.test.ts'],
    testTimeout: 30000,
}
