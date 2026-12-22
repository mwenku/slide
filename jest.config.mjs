export default {
    testEnvironment: 'node',
    testMatch: ['<rootDir>/**/test/unit/**/*.test.ts'],
    transform: {
        '^.+\\.ts$': 'ts-jest',
    },
    moduleNameMapper: {
        '^@slide/core$': '<rootDir>/packages/core/src/index.ts',
        '^(\\.{1,2}/.*)\\.js$': '$1',
    },
}
