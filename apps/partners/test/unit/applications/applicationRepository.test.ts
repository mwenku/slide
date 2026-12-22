import { Prisma } from '@prisma/client'
import type { PartnerApplication, UpdatePartnerApplicationWebhookConfiguration } from '@slide/core'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import type { Database } from '../../../src/database'
import { logger } from '../../../src/logger'
import { PrismaPartnerApplicationRepository } from '../../../src/repositories/applicationRepository'
import { expectAdminError } from '../admin/givenAdmin'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../../../src/clients/webhookSecrets', () => ({
    encryptWebhookSecret: (secret: string) => `encrypted:${secret}`,
}))

beforeEach(() => jest.resetAllMocks())

const partnerId = '00000000-0000-4000-8000-000000000001'
const applicationId = '00000000-0000-4000-8000-000000000002'
const context = { partnerId, applicationId }
const applicationAttributes = { id: true, partnerId: true, name: true, active: true, createdAt: true }
const applicationAccessAttributes = {
    ...applicationAttributes,
    collectionWebhookUrl: true,
    payoutWebhookUrl: true,
    webhookSecretEncrypted: true,
}
const configurationAttributes = {
    ...applicationAccessAttributes,
    partner: { select: { collateral: true, reservedCollateral: true } },
}
const transactionOptions = { isolationLevel: 'Serializable' }
const parentLookup = { where: { id: partnerId }, select: { active: true } }
const applicationLookup = { where: { id: applicationId, partnerId }, select: applicationAccessAttributes }
const disableKeys = { where: { partnerId, applicationId, active: true }, data: { active: false } }

function givenApplication(changes: Partial<PartnerApplication> = {}): PartnerApplication {
    return {
        id: applicationId,
        partnerId,
        name: 'Application',
        active: true,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

function givenStoredConfiguration(changes = {}) {
    return {
        ...givenApplication(),
        collectionWebhookUrl: null,
        payoutWebhookUrl: null,
        webhookSecretEncrypted: null,
        ...changes,
    }
}

function givenConfigurationRecord(changes = {}) {
    return {
        ...givenStoredConfiguration(changes),
        partner: { collateral: 9007199254740993n, reservedCollateral: 123n },
    }
}

function givenPublicConfiguration(changes = {}) {
    return {
        ...givenApplication(),
        collectionWebhookUrl: null,
        payoutWebhookUrl: null,
        webhookSecretConfigured: false,
        collateral: '9007199254740993',
        reservedCollateral: '123',
        currency: 'ZMW',
        ...changes,
    }
}

function givenApiKey() {
    return {
        id: '00000000-0000-4000-8000-000000000003',
        digest: 'stored-digest',
        createdAt: new Date('2026-12-21T01:00:00.000Z'),
    }
}

function givenRepository() {
    const transaction = {
        partner: { findUnique: jest.fn() },
        application: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
        apiKey: { findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    }
    const database = {
        application: { findFirst: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn(async (operation: (transactionDatabase: typeof transaction) => Promise<unknown>) =>
            operation(transaction),
        ),
    }
    const repository = new PrismaPartnerApplicationRepository(database as unknown as Database)
    return { repository, database, transaction }
}

function givenOwnedApplication(changes = {}) {
    const fixture = givenRepository()
    fixture.transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
    fixture.transaction.application.findFirst.mockResolvedValueOnce(givenStoredConfiguration(changes))
    return fixture
}

function expectNoWrites(transaction: ReturnType<typeof givenRepository>['transaction']) {
    expect(transaction.application.create.mock.calls).toStrictEqual([])
    expect(transaction.application.update.mock.calls).toStrictEqual([])
    expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
    expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([])
}

function givenMutation(repository: PrismaPartnerApplicationRepository, operation: string) {
    if (operation === 'create') {
        return repository.create(givenApplication(), givenApiKey())
    }
    if (operation === 'update') {
        return repository.update(context, { active: true })
    }
    if (operation === 'configuration') {
        return repository.updateWebhookConfiguration(context, { webhookSecret: 's'.repeat(32) })
    }
    if (operation === 'rotation') {
        return repository.rotateApiKey(context, givenApiKey())
    }
    return repository.revokeApiKey(context)
}

describe('PrismaPartnerApplicationRepository.create', () => {
    it('creates an application and digest-only runtime key in one serializable transaction', async () => {
        const { repository, database, transaction } = givenRepository()
        const application = givenApplication()
        const apiKey = givenApiKey()
        transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
        transaction.application.create.mockResolvedValueOnce(application)

        await expect(repository.create(application, apiKey)).resolves.toBe(application)
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Creating partner application', partnerId, applicationId }],
        ])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.partner.findUnique.mock.calls).toStrictEqual([[parentLookup]])
        expect(transaction.application.create.mock.calls).toStrictEqual([
            [
                {
                    data: { ...application, apiKeys: { create: { ...apiKey, partnerId } } },
                    select: applicationAttributes,
                },
            ],
        ])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
        expect(transaction.partner.findUnique.mock.invocationCallOrder[0]).toBeLessThan(
            transaction.application.create.mock.invocationCallOrder[0],
        )
    })

    it('preserves nested key creation failure through the transaction', async () => {
        const { repository, transaction } = givenRepository()
        const error = new Error('Application creation failed')
        transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
        transaction.application.create.mockRejectedValueOnce(error)

        await expect(repository.create(givenApplication(), givenApiKey())).rejects.toBe(error)
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
    })
})

describe('PrismaPartnerApplicationRepository reads', () => {
    it.each([true, false])('fetches an owned application with active %p using a safe projection', async (active) => {
        const { repository, database } = givenRepository()
        const application = givenApplication({ active })
        database.application.findFirst.mockResolvedValueOnce(application)

        await expect(repository.get(context)).resolves.toBe(application)
        expect(database.application.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: applicationId, partnerId, partner: { active: true } }, select: applicationAttributes }],
        ])
        expect(database.$transaction.mock.calls).toStrictEqual([])
    })

    it('returns null when no application belongs to the active parent', async () => {
        const { repository, database } = givenRepository()
        database.application.findFirst.mockResolvedValueOnce(null)

        await expect(repository.get(context)).resolves.toBeNull()
        expect(database.application.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: applicationId, partnerId, partner: { active: true } }, select: applicationAttributes }],
        ])
    })

    it.each([null, 'encrypted-secret'])(
        'returns secret presence and exact decimal balances for secret %p',
        async (webhookSecretEncrypted) => {
            const { repository, database } = givenRepository()
            database.application.findFirst.mockResolvedValueOnce(givenConfigurationRecord({ webhookSecretEncrypted }))

            await expect(repository.getConfig(context)).resolves.toStrictEqual(
                givenPublicConfiguration({ webhookSecretConfigured: webhookSecretEncrypted !== null }),
            )
            expect(database.application.findFirst.mock.calls).toStrictEqual([
                [
                    {
                        where: { id: applicationId, partnerId, active: true, partner: { active: true } },
                        select: configurationAttributes,
                    },
                ],
            ])
        },
    )

    it('returns null instead of config for an unavailable runtime application', async () => {
        const { repository, database } = givenRepository()
        database.application.findFirst.mockResolvedValueOnce(null)

        await expect(repository.getConfig(context)).resolves.toBeNull()
        expect(database.application.findFirst.mock.calls).toStrictEqual([
            [
                {
                    where: { id: applicationId, partnerId, active: true, partner: { active: true } },
                    select: configurationAttributes,
                },
            ],
        ])
    })

    it.each(['get', 'getConfig'] as const)('preserves a %s lookup failure', async (operation) => {
        const { repository, database } = givenRepository()
        const error = new Error('Application lookup failed')
        database.application.findFirst.mockRejectedValueOnce(error)

        await expect(repository[operation](context)).rejects.toBe(error)
    })
})

describe('PrismaPartnerApplicationRepository.list', () => {
    it.each([undefined, { id: applicationId, createdAt: '2026-12-21T00:00:00.000Z' }])(
        'scopes the descending keyset to the active parent with cursor %j',
        async (cursor) => {
            const { repository, database } = givenRepository()
            const applications = [givenApplication({ active: false })]
            database.application.findMany.mockResolvedValueOnce(applications)

            await expect(repository.list(partnerId, 21, cursor)).resolves.toBe(applications)
            expect(database.application.findMany.mock.calls).toStrictEqual([
                [
                    {
                        where: {
                            partnerId,
                            partner: { active: true },
                            ...(cursor && {
                                OR: [
                                    { createdAt: { lt: new Date(cursor.createdAt) } },
                                    { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
                                ],
                            }),
                        },
                        take: 21,
                        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                        select: applicationAttributes,
                    },
                ],
            ])
        },
    )

    it('returns an empty owned list', async () => {
        const { repository, database } = givenRepository()
        database.application.findMany.mockResolvedValueOnce([])

        await expect(repository.list(partnerId, 21)).resolves.toStrictEqual([])
        expect(database.application.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: { partnerId, partner: { active: true } },
                    take: 21,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    select: applicationAttributes,
                },
            ],
        ])
    })

    it('preserves a list failure', async () => {
        const { repository, database } = givenRepository()
        const error = new Error('Application list failed')
        database.application.findMany.mockRejectedValueOnce(error)

        await expect(repository.list(partnerId, 21)).rejects.toBe(error)
    })
})

describe('PrismaPartnerApplicationRepository.update', () => {
    it.each([{ name: 'Updated' }, { active: true }, { name: 'Updated', active: false }])(
        'allows management to update an inactive owned application with %j',
        async (input) => {
            const { repository, database, transaction } = givenOwnedApplication({ active: false })
            const application = givenApplication(input)
            transaction.application.update.mockResolvedValueOnce(application)

            await expect(repository.update(context, input)).resolves.toBe(application)
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.partner.findUnique.mock.calls).toStrictEqual([[parentLookup]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
            expect(transaction.application.update.mock.calls).toStrictEqual([
                [{ where: { id: applicationId, partnerId }, data: input, select: applicationAttributes }],
            ])
        },
    )

    it('preserves an owned update failure', async () => {
        const { repository, transaction } = givenOwnedApplication()
        const error = new Error('Application update failed')
        transaction.application.update.mockRejectedValueOnce(error)

        await expect(repository.update(context, { active: false })).rejects.toBe(error)
    })
})

describe('PrismaPartnerApplicationRepository.updateWebhookConfiguration', () => {
    it('encrypts a provided secret and returns only its presence with the safe configuration', async () => {
        const { repository, database, transaction } = givenOwnedApplication()
        const input = {
            collectionWebhookUrl: 'https://example.com/collection',
            payoutWebhookUrl: 'https://example.com/payout',
            webhookSecret: 's'.repeat(32),
        }
        transaction.application.update.mockResolvedValueOnce(
            givenConfigurationRecord({
                collectionWebhookUrl: input.collectionWebhookUrl,
                payoutWebhookUrl: input.payoutWebhookUrl,
                webhookSecretEncrypted: `encrypted:${input.webhookSecret}`,
            }),
        )

        const result = await repository.updateWebhookConfiguration(context, input)

        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Updating application webhook configuration', partnerId, applicationId }],
        ])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.log).mock.invocationCallOrder[0]).toBeLessThan(
            transaction.application.update.mock.invocationCallOrder[0],
        )
        expect(result).toStrictEqual(
            givenPublicConfiguration({
                collectionWebhookUrl: input.collectionWebhookUrl,
                payoutWebhookUrl: input.payoutWebhookUrl,
                webhookSecretConfigured: true,
            }),
        )
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
        expect(transaction.application.update.mock.calls).toStrictEqual([
            [
                {
                    where: { id: applicationId, partnerId },
                    data: {
                        collectionWebhookUrl: input.collectionWebhookUrl,
                        payoutWebhookUrl: input.payoutWebhookUrl,
                        webhookSecretEncrypted: `encrypted:${input.webhookSecret}`,
                    },
                    select: configurationAttributes,
                },
            ],
        ])
    })

    it.each<UpdatePartnerApplicationWebhookConfiguration>([
        { collectionWebhookUrl: 'https://example.com/new' },
        { payoutWebhookUrl: 'https://example.com/new' },
        { collectionWebhookUrl: null, payoutWebhookUrl: null },
    ])('preserves the stored secret while updating URLs with %j', async (input) => {
        const { repository, transaction } = givenOwnedApplication({
            webhookSecretEncrypted: 'existing-encrypted-secret',
        })
        transaction.application.update.mockResolvedValueOnce(
            givenConfigurationRecord({ ...input, webhookSecretEncrypted: 'existing-encrypted-secret' }),
        )

        await expect(repository.updateWebhookConfiguration(context, input)).resolves.toStrictEqual(
            givenPublicConfiguration({ ...input, webhookSecretConfigured: true }),
        )
        expect(transaction.application.update.mock.calls).toStrictEqual([
            [{ where: { id: applicationId, partnerId }, data: input, select: configurationAttributes }],
        ])
    })

    it('allows clearing both URLs when no secret has been configured', async () => {
        const { repository, transaction } = givenOwnedApplication({
            collectionWebhookUrl: 'https://example.com/old',
            payoutWebhookUrl: 'https://example.com/old',
        })
        const input = { collectionWebhookUrl: null, payoutWebhookUrl: null }
        transaction.application.update.mockResolvedValueOnce(givenConfigurationRecord())

        await expect(repository.updateWebhookConfiguration(context, input)).resolves.toStrictEqual(
            givenPublicConfiguration(),
        )
        expect(transaction.application.update.mock.calls).toStrictEqual([
            [{ where: { id: applicationId, partnerId }, data: input, select: configurationAttributes }],
        ])
    })

    it.each<UpdatePartnerApplicationWebhookConfiguration>([
        { collectionWebhookUrl: 'https://example.com/collection' },
        { payoutWebhookUrl: 'https://example.com/payout' },
    ])('rejects enabling unsigned webhooks with %j before changing config', async (input) => {
        const { repository, transaction } = givenOwnedApplication()

        await expectAdminError(
            repository.updateWebhookConfiguration(context, input),
            new ValidationError({ webhookSecret: ['Webhook secret is required when a webhook URL is configured'] }),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Application webhook configuration rejected without a signing secret',
                    partnerId,
                    applicationId,
                },
            ],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expectNoWrites(transaction)
    })

    it('rejects a partial clear that leaves an unsigned webhook enabled', async () => {
        const { repository, transaction } = givenOwnedApplication({ payoutWebhookUrl: 'https://example.com/payout' })

        await expectAdminError(
            repository.updateWebhookConfiguration(context, { collectionWebhookUrl: null }),
            new ValidationError({ webhookSecret: ['Webhook secret is required when a webhook URL is configured'] }),
        )
        expectNoWrites(transaction)
    })

    it('rejects config mutation for an inactive application', async () => {
        const { repository, transaction } = givenOwnedApplication({ active: false })

        await expectAdminError(
            repository.updateWebhookConfiguration(context, { webhookSecret: 's'.repeat(32) }),
            new ForbiddenError(),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Application action rejected for inactive application', partnerId, applicationId }],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expectNoWrites(transaction)
    })
})

describe('PrismaPartnerApplicationRepository key operations', () => {
    it.each([true, false])(
        'rotates only the owned application keys using management access with active %p',
        async (active) => {
            const { repository, database, transaction } = givenOwnedApplication({ active })
            transaction.apiKey.updateMany.mockResolvedValueOnce({ count: 1 })
            transaction.apiKey.create.mockResolvedValueOnce(givenApiKey())

            await expect(repository.rotateApiKey(context, givenApiKey())).resolves.toBeUndefined()
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
            expect(transaction.apiKey.findFirst.mock.calls).toStrictEqual([])
            expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([[disableKeys]])
            expect(transaction.apiKey.create.mock.calls).toStrictEqual([
                [{ data: { ...givenApiKey(), partnerId, applicationId } }],
            ])
            expect(transaction.apiKey.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
                transaction.apiKey.create.mock.invocationCallOrder[0],
            )
        },
    )

    it('requires the supplied runtime key to remain active and scoped inside self-rotation', async () => {
        const { repository, transaction } = givenOwnedApplication()
        const currentApiKeyId = 'current-key-id'
        transaction.apiKey.findFirst.mockResolvedValueOnce({ id: currentApiKeyId })
        transaction.apiKey.updateMany.mockResolvedValueOnce({ count: 1 })
        transaction.apiKey.create.mockResolvedValueOnce(givenApiKey())

        await expect(repository.rotateApiKey(context, givenApiKey(), currentApiKeyId)).resolves.toBeUndefined()
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Rotating application API key', partnerId, applicationId }],
            [{ message: 'Application API key rotated', partnerId, applicationId }],
        ])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(transaction.apiKey.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: currentApiKeyId, partnerId, applicationId, active: true }, select: { id: true } }],
        ])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([[disableKeys]])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([
            [{ data: { ...givenApiKey(), partnerId, applicationId } }],
        ])
    })

    it('rejects self-rotation after the current key was revoked or replaced', async () => {
        const { repository, transaction } = givenOwnedApplication()
        transaction.apiKey.findFirst.mockResolvedValueOnce(null)

        await expectAdminError(repository.rotateApiKey(context, givenApiKey(), 'old-key-id'), new ForbiddenError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Application API key rotation rejected for an unavailable current key',
                    partnerId,
                    applicationId,
                },
            ],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expect(transaction.apiKey.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: 'old-key-id', partnerId, applicationId, active: true }, select: { id: true } }],
        ])
        expectNoWrites(transaction)
    })

    it('rejects self-rotation for an inactive application before reading the key', async () => {
        const { repository, transaction } = givenOwnedApplication({ active: false })

        await expectAdminError(repository.rotateApiKey(context, givenApiKey(), 'current-key-id'), new ForbiddenError())
        expect(transaction.apiKey.findFirst.mock.calls).toStrictEqual([])
        expectNoWrites(transaction)
    })

    it.each([0, 1])(
        'revokes idempotently when %i active keys exist on an inactive owned application',
        async (count) => {
            const { repository, database, transaction } = givenOwnedApplication({ active: false })
            transaction.apiKey.updateMany.mockResolvedValueOnce({ count })

            await expect(repository.revokeApiKey(context)).resolves.toBeUndefined()
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [{ message: 'Revoking application API keys', partnerId, applicationId }],
                [{ message: 'Application API key revocation completed', partnerId, applicationId }],
            ])
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([[disableKeys]])
            expect(transaction.apiKey.create.mock.calls).toStrictEqual([])
        },
    )

    it('lets an insert failure escape after disabling keys so the transaction rolls back', async () => {
        const { repository, transaction } = givenOwnedApplication()
        const error = new Error('Replacement key creation failed')
        transaction.apiKey.updateMany.mockResolvedValueOnce({ count: 1 })
        transaction.apiKey.create.mockRejectedValueOnce(error)

        await expect(repository.rotateApiKey(context, givenApiKey())).rejects.toBe(error)
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Rotating application API key', partnerId, applicationId }],
        ])
        expect(transaction.apiKey.updateMany.mock.calls).toStrictEqual([[disableKeys]])
        expect(transaction.apiKey.create.mock.calls).toStrictEqual([
            [{ data: { ...givenApiKey(), partnerId, applicationId } }],
        ])
    })
})

describe.each(['create', 'update', 'configuration', 'rotation', 'revocation'])(
    'PrismaPartnerApplicationRepository %s access and conflicts',
    (operation) => {
        it.each([
            { parent: null, error: new NotFoundError() },
            { parent: { active: false }, error: new ForbiddenError() },
        ])('rejects an unavailable parent %j before app access or writes', async ({ parent, error }) => {
            const { repository, database, transaction } = givenRepository()
            transaction.partner.findUnique.mockResolvedValueOnce(parent)

            await expectAdminError(givenMutation(repository, operation), error)
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                [{ message: `Application action rejected for ${parent ? 'inactive' : 'missing'} partner`, partnerId }],
            ])
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.partner.findUnique.mock.calls).toStrictEqual([[parentLookup]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([])
            expectNoWrites(transaction)
        })

        it.each(['P2034', 'P2002'])(
            'maps genuine %s transaction conflicts to the complete conflict error',
            async (code) => {
                const { repository, database, transaction } = givenRepository()
                database.$transaction.mockRejectedValueOnce(
                    new Prisma.PrismaClientKnownRequestError('Database conflict', { code, clientVersion: '6.19.1' }),
                )

                await expectAdminError(givenMutation(repository, operation), new ConflictError())
                expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                    [{ message: 'Application transaction conflicted' }],
                ])
                expect(transaction.partner.findUnique.mock.calls).toStrictEqual([])
                expectNoWrites(transaction)
            },
        )

        it('preserves unrelated transaction errors', async () => {
            const { repository, database, transaction } = givenRepository()
            const error = Object.assign(new Error('Unrelated failure'), { code: 'P2034' })
            database.$transaction.mockRejectedValueOnce(error)

            await expect(givenMutation(repository, operation)).rejects.toBe(error)
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expectNoWrites(transaction)
        })
    },
)

describe.each(['update', 'configuration', 'rotation', 'revocation'])(
    'PrismaPartnerApplicationRepository %s ownership',
    (operation) => {
        it('rejects a missing or foreign application inside the serializable transaction', async () => {
            const { repository, transaction } = givenRepository()
            transaction.partner.findUnique.mockResolvedValueOnce({ active: true })
            transaction.application.findFirst.mockResolvedValueOnce(null)

            await expectAdminError(givenMutation(repository, operation), new NotFoundError())
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                [
                    {
                        message: 'Application action rejected for missing or unowned application',
                        partnerId,
                        applicationId,
                    },
                ],
            ])
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
            expectNoWrites(transaction)
        })
    },
)
