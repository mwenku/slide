import configuration from './jest.config.mjs'

const suites = {
    smoke: ['<rootDir>/apps/partners/test/integration/health.test.ts'],
    partners: ['<rootDir>/apps/partners/test/integration/partners.test.ts'],
    payments: [
        '<rootDir>/apps/partners/test/integration/payments.test.ts',
        '<rootDir>/apps/partners/test/integration/paymentHandlers.test.ts',
        '<rootDir>/apps/partners/test/integration/webhooks.test.ts',
    ],
    users: ['<rootDir>/apps/partners/test/integration/users.test.ts'],
    webhooks: ['<rootDir>/apps/partners/test/integration/webhooks.test.ts'],
    all: ['<rootDir>/apps/partners/test/integration/*.test.ts'],
    mtn: ['<rootDir>/apps/partners/test/integration/mtn/*.test.ts'],
    'mtn-collections': ['<rootDir>/apps/partners/test/integration/mtn/collections.test.ts'],
    'mtn-payouts': ['<rootDir>/apps/partners/test/integration/mtn/payouts.test.ts'],
}

const suite = process.env.INTEGRATION_SUITE ?? 'smoke'
if (!Object.hasOwn(suites, suite)) {
    throw new Error(`Unknown integration suite "${suite}". Choose ${Object.keys(suites).join(', ')}.`)
}

export default {
    ...configuration,
    setupFilesAfterEnv: [],
    testMatch: suites[suite],
    testTimeout: suite.startsWith('mtn') ? 60000 : 30000,
}
