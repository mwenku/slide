import { Prisma } from '@prisma/client'
import type { Partner, PartnerApiKey, UpdatePartner } from '@slide/core'
import { ConflictError } from '@slide/core'
import type { Database } from '../../../src/database'
import { logger } from '../../../src/logger'
import { PrismaPartnerRepository } from '../../../src/repositories/partnerRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const partnerAttributes = { id: true, name: true, email: true, active: true, createdAt: true }
const transactionOptions = { isolationLevel: 'Serializable' }

function givenPartner(changes: Partial<Partner> = {}): Partner {
    return {
        id: '00000000-0000-4000-8000-000000000003',
        name: 'Partner',
        email: 'partner@example.com',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
        ...changes,
    }
}

function givenApiKey(): PartnerApiKey {
    return {
        id: '00000000-0000-4000-8000-000000000005',
        digest: 'stored-api-key-digest',
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
    }
}

function givenRepository() {
    const transaction = {
        partner: { findUnique: jest.fn() },
        apiKey: { updateMany: jest.fn(), create: jest.fn() },
    }
    const transactionResults: Promise<unknown>[] = []
    const database = {
        partner: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), updateManyAndReturn: jest.fn() },
        apiKey: { updateMany: jest.fn(), create: jest.fn() },
        $transaction: jest.fn((callback: (transactionDatabase: typeof transaction) => Promise<unknown>) => {
            const result = callback(transaction)
            transactionResults.push(result)
            return result
        }),
    }

    return {
        repository: new PrismaPartnerRepository(database as unknown as Database),
        database,
        transaction,
        transactionResults,
    }
}

function givenPrismaError(code: string) {
    return new Prisma.PrismaClientKnownRequestError('Database request failed', { code, clientVersion: '6.19.1' })
}

function givenRotationFailure(step: 'read' | 'disable' | 'insert', error: unknown) {
    const fixture = givenRepository()
    if (step === 'read') {
        fixture.transaction.partner.findUnique.mockRejectedValueOnce(error)
        return fixture
    }
    fixture.transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
    if (step === 'disable') {
        fixture.transaction.apiKey.updateMany.mockRejectedValueOnce(error)
        return fixture
    }
    fixture.transaction.apiKey.updateMany.mockResolvedValueOnce({ count: 2 })
    fixture.transaction.apiKey.create.mockRejectedValueOnce(error)
    return fixture
}

describe('PrismaPartnerRepository.create', () => {
    it('creates the partner and nested key in one write with a safe partner projection', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        const apiKey = givenApiKey()
        database.partner.create.mockResolvedValueOnce(partner)

        await expect(repository.create(partner, apiKey)).resolves.toBe(partner)
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Creating partner', partnerId: partner.id }],
        ])
        expect(database.partner.create.mock.calls).toStrictEqual([
            [{ data: { ...partner, apiKeys: { create: apiKey } }, select: partnerAttributes }],
        ])
        expect(database.apiKey.create.mock.calls).toStrictEqual([])
        expect(database.$transaction.mock.calls).toStrictEqual([])
    })

    it('propagates a nested create failure without a separate key write', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        const apiKey = givenApiKey()
        const error = new Error('Nested key creation failed')
        database.partner.create.mockRejectedValueOnce(error)

        await expect(repository.create(partner, apiKey)).rejects.toBe(error)
        expect(database.partner.create.mock.calls).toStrictEqual([
            [{ data: { ...partner, apiKeys: { create: apiKey } }, select: partnerAttributes }],
        ])
        expect(database.apiKey.create.mock.calls).toStrictEqual([])
        expect(database.$transaction.mock.calls).toStrictEqual([])
    })
})

describe('PrismaPartnerRepository.get', () => {
    it.each([true, false])('returns a safely projected partner with active %p', async (active) => {
        const { repository, database } = givenRepository()
        const partner = givenPartner({ active })
        database.partner.findUnique.mockResolvedValueOnce(partner)

        await expect(repository.get(partner.id)).resolves.toBe(partner)
        expect(database.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, select: partnerAttributes }],
        ])
    })

    it('returns null for a missing partner', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        database.partner.findUnique.mockResolvedValueOnce(null)

        await expect(repository.get(partner.id)).resolves.toBeNull()
        expect(database.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, select: partnerAttributes }],
        ])
    })

    it('preserves a partner lookup error', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        const error = new Error('Partner lookup failed')
        database.partner.findUnique.mockRejectedValueOnce(error)

        await expect(repository.get(partner.id)).rejects.toBe(error)
        expect(database.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, select: partnerAttributes }],
        ])
    })
})

describe.each([
    {
        description: 'without a cursor',
        cursor: undefined,
        arguments: { take: 2, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: partnerAttributes },
    },
    {
        description: 'after a cursor',
        cursor: { createdAt: '2026-12-20T00:00:00.000Z', id: '00000000-0000-4000-8000-000000000004' },
        arguments: {
            where: {
                OR: [
                    { createdAt: { lt: new Date('2026-12-20T00:00:00.000Z') } },
                    {
                        createdAt: new Date('2026-12-20T00:00:00.000Z'),
                        id: { lt: '00000000-0000-4000-8000-000000000004' },
                    },
                ],
            },
            take: 2,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: partnerAttributes,
        },
    },
])('PrismaPartnerRepository.list $description', ({ cursor, arguments: expectedArguments }) => {
    it('requests the exact descending createdAt and id keyset with a safe projection', async () => {
        const { repository, database } = givenRepository()
        const partners = [givenPartner(), givenPartner({ id: '00000000-0000-4000-8000-000000000002' })]
        database.partner.findMany.mockResolvedValueOnce(partners)

        await expect(repository.list(2, cursor)).resolves.toBe(partners)
        expect(database.partner.findMany.mock.calls).toStrictEqual([[expectedArguments]])
    })

    it('returns an empty page without changing the requested keyset', async () => {
        const { repository, database } = givenRepository()
        database.partner.findMany.mockResolvedValueOnce([])

        await expect(repository.list(2, cursor)).resolves.toStrictEqual([])
        expect(database.partner.findMany.mock.calls).toStrictEqual([[expectedArguments]])
    })

    it('preserves a list failure', async () => {
        const { repository, database } = givenRepository()
        const error = new Error('Partner list failed')
        database.partner.findMany.mockRejectedValueOnce(error)

        await expect(repository.list(2, cursor)).rejects.toBe(error)
        expect(database.partner.findMany.mock.calls).toStrictEqual([[expectedArguments]])
    })
})

describe('PrismaPartnerRepository.update', () => {
    const updates: UpdatePartner[] = [
        { name: 'Updated partner' },
        { email: 'updated@example.com' },
        { active: true },
        { name: 'Updated partner', email: 'updated@example.com', active: false },
    ]

    it.each(updates)('updates only the requested partner with %j and returns its safe projection', async (input) => {
        const { repository, database } = givenRepository()
        const partner = givenPartner(input)
        database.partner.updateManyAndReturn.mockResolvedValueOnce([partner])

        await expect(repository.update(partner.id, input)).resolves.toBe(partner)
        expect(database.partner.updateManyAndReturn.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, data: input, select: partnerAttributes }],
        ])
    })

    it('returns null when the scoped update matches no partner', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        const input = { active: false }
        database.partner.updateManyAndReturn.mockResolvedValueOnce([])

        await expect(repository.update(partner.id, input)).resolves.toBeNull()
        expect(database.partner.updateManyAndReturn.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, data: input, select: partnerAttributes }],
        ])
    })

    it('preserves a scoped update failure', async () => {
        const { repository, database } = givenRepository()
        const partner = givenPartner()
        const input = { active: false }
        const error = new Error('Partner update failed')
        database.partner.updateManyAndReturn.mockRejectedValueOnce(error)

        await expect(repository.update(partner.id, input)).rejects.toBe(error)
        expect(database.partner.updateManyAndReturn.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, data: input, select: partnerAttributes }],
        ])
    })
})

describe('PrismaPartnerRepository.rotateApiKey', () => {
    it.each([0, 2])('rotates serializably after disabling %i active keys for the requested partner', async (count) => {
        const { repository, database, transaction, transactionResults } = givenRepository()
        const partner = givenPartner()
        const apiKey = givenApiKey()
        transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
        transaction.apiKey.updateMany.mockResolvedValueOnce({ count })
        transaction.apiKey.create.mockResolvedValueOnce({ ...apiKey, partnerId: partner.id, active: true })

        await expect(repository.rotateApiKey(partner.id, apiKey)).resolves.toBe('rotated')
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Rotating partner API key', partnerId: partner.id }],
            [{ message: 'Partner API key rotated', partnerId: partner.id }],
        ])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.log).mock.invocationCallOrder[0]).toBeLessThan(
            transaction.apiKey.updateMany.mock.invocationCallOrder[0],
        )
        await expect(transactionResults[0]).resolves.toBe('rotated')
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partner.id }, select: { active: true } }],
        ])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([
            [{ where: { partnerId: partner.id, applicationId: null, active: true }, data: { active: false } }],
        ])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([[{ data: { ...apiKey, partnerId: partner.id } }]])
        expect(transaction.partner.findUnique.mock.invocationCallOrder[0]).toBeLessThan(
            transaction.apiKey.updateMany.mock.invocationCallOrder[0],
        )
        expect(transaction.apiKey.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
            transaction.apiKey.create.mock.invocationCallOrder[0],
        )
        expect(database.partner.findUnique.mock.calls).toStrictEqual([])
        expect(database.apiKey.updateMany.mock.calls).toStrictEqual([])
        expect(database.apiKey.create.mock.calls).toStrictEqual([])
    })

    it.each([
        { description: 'missing', partner: null, result: 'notFound' },
        { description: 'inactive', partner: { active: false }, result: 'inactive' },
    ])('does not change keys for a $description partner', async ({ partner, result }) => {
        const { repository, database, transaction, transactionResults } = givenRepository()
        const partnerId = givenPartner().id
        transaction.partner.findUnique.mockResolvedValueOnce(partner)

        await expect(repository.rotateApiKey(partnerId, givenApiKey())).resolves.toBe(result)
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: `Partner API key rotation rejected for ${partner ? 'inactive' : 'missing'} partner`,
                    partnerId,
                },
            ],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        await expect(transactionResults[0]).resolves.toBe(result)
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partnerId }, select: { active: true } }],
        ])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
        expect(database.partner.findUnique.mock.calls).toStrictEqual([])
        expect(database.apiKey.updateMany.mock.calls).toStrictEqual([])
        expect(database.apiKey.create.mock.calls).toStrictEqual([])
    })

    describe.each(['read', 'disable', 'insert'] as const)('%s failure', (step) => {
        it('lets the original rejection escape the transaction callback and repository', async () => {
            const error = new Error('Key rotation failed')
            const { repository, database, transaction, transactionResults } = givenRotationFailure(step, error)
            const partnerId = givenPartner().id
            const apiKey = givenApiKey()

            await expect(repository.rotateApiKey(partnerId, apiKey)).rejects.toBe(error)
            await expect(transactionResults[0]).rejects.toBe(error)
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.partner.findUnique.mock.calls).toStrictEqual([
                [{ where: { id: partnerId }, select: { active: true } }],
            ])
            expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual(
                step === 'read'
                    ? []
                    : [[{ where: { partnerId, applicationId: null, active: true }, data: { active: false } }]],
            )
            expect(transaction.apiKey.create.mock.calls).toStrictEqual(
                step === 'insert' ? [[{ data: { ...apiKey, partnerId } }]] : [],
            )
            expect(database.apiKey.updateMany.mock.calls).toStrictEqual([])
            expect(database.apiKey.create.mock.calls).toStrictEqual([])
        })

        it('maps a genuine P2034 only after it escapes the transaction callback', async () => {
            const error = givenPrismaError('P2034')
            const { repository, database, transactionResults } = givenRotationFailure(step, error)
            const result = repository.rotateApiKey(givenPartner().id, givenApiKey())

            await expect(result).rejects.toBeInstanceOf(ConflictError)
            await expect(result).rejects.toHaveProperty('statusCode', 409)
            await expect(result).rejects.toHaveProperty('message', 'Concurrent change; retry the request')
            await expect(transactionResults[0]).rejects.toBe(error)
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        })
    })

    it('maps a genuine P2034 raised by the transaction boundary to a conflict', async () => {
        const { repository, database, transaction, transactionResults } = givenRepository()
        database.$transaction.mockRejectedValueOnce(givenPrismaError('P2034'))
        const result = repository.rotateApiKey(givenPartner().id, givenApiKey())

        await expect(result).rejects.toBeInstanceOf(ConflictError)
        await expect(result).rejects.toHaveProperty('statusCode', 409)
        await expect(result).rejects.toHaveProperty('message', 'Concurrent change; retry the request')
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Partner API key rotation transaction conflicted', partnerId: givenPartner().id }],
        ])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transactionResults).toStrictEqual([])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
    })

    it.each([
        givenPrismaError('P2002'),
        givenPrismaError('P2025'),
        Object.assign(new Error('Lookalike conflict'), { name: 'PrismaClientKnownRequestError', code: 'P2034' }),
        { code: 'P2034', message: 'Plain object conflict' },
        new Error('Transaction unavailable'),
        'Transaction unavailable',
        null,
    ])('preserves a transaction rejection that is not a genuine Prisma P2034: %p', async (error) => {
        const { repository, database, transaction, transactionResults } = givenRepository()
        database.$transaction.mockRejectedValueOnce(error)

        await expect(repository.rotateApiKey(givenPartner().id, givenApiKey())).rejects.toBe(error)
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transactionResults).toStrictEqual([])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
    })

    it('propagates a transaction failure after the callback succeeds instead of returning rotated', async () => {
        const { repository, database, transaction } = givenRepository()
        const error = new Error('Transaction commit failed')
        const partnerId = givenPartner().id
        const apiKey = givenApiKey()
        transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
        transaction.apiKey.updateMany.mockResolvedValueOnce({ count: 1 })
        transaction.apiKey.create.mockResolvedValueOnce({ ...apiKey, partnerId, active: true })
        database.$transaction.mockImplementationOnce(async (callback) => {
            expect(await callback(transaction)).toBe('rotated')
            throw error
        })

        await expect(repository.rotateApiKey(partnerId, apiKey)).rejects.toBe(error)
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([[{ message: 'Rotating partner API key', partnerId }]])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: partnerId }, select: { active: true } }],
        ])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([
            [{ where: { partnerId, applicationId: null, active: true }, data: { active: false } }],
        ])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([[{ data: { ...apiKey, partnerId } }]])
    })
})
