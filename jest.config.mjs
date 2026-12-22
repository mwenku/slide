export default {
    testEnvironment: 'node',
    testMatch: ['<rootDir>/**/test/unit/**/*.test.ts'],
    setupFilesAfterEnv: ['<rootDir>/apps/partners/test/unit/setupLogger.ts'],
    transform: {
        '^.+\\.ts$': 'ts-jest',
    },
    moduleNameMapper: {
        '^@slide/core$': '<rootDir>/packages/core/src/index.ts',
        '^(\\.{1,2}/.*)\\.js$': '$1',
    },
}
