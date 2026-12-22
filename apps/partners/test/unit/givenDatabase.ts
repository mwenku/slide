import type { Database } from '../../src/database'

export function givenDatabase() {
    const mocks = {
        partner: { create: jest.fn() },
        apiKey: { findUnique: jest.fn() },
        application: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
        payment: { create: jest.fn(), update: jest.fn(), upsert: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
        auditLog: { create: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn(),
    }
    return { database: mocks as unknown as Database, ...mocks }
}
