import type { PaymentType } from '@slide/core'
import { ApplicationError, ConflictError, ForbiddenError, ServiceUnavailableError } from '@slide/core'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { postCollection } from '../../../src/handlers/payments/postCollection'
import { postPayout } from '../../../src/handlers/payments/postPayout'
import { logger } from '../../../src/logger'
import {
    applicationLookup,
    context,
    expectNoPaymentWrites,
    expectPaymentError,
    givenAcceptedCreation,
    givenApplication,
    givenPaymentInput,
    givenPaymentRecord,
    givenPaymentRepository,
    givenPrismaError,
    givenStoredPayment,
    idempotencyKey,
    paymentId,
    requestDigest,
    transactionOptions,
} from './givenPaymentRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const paymentTypes: PaymentType[] = ['collection', 'payout']
const reservation = {
    where: {
        id: context.applicationId,
        partnerId: context.partnerId,
        active: true,
        partner: { active: true },
        collateral: { gte: 1250n },
    },
    data: { collateral: { decrement: 1250n }, reservedCollateral: { increment: 1250n } },
}
const idempotencyLookup = {
    where: {
        applicationId_type_idempotencyKey: { applicationId: context.applicationId, type: 'payout', idempotencyKey },
    },
}

describe.each(paymentTypes)('PrismaPaymentRepository.create %s', (type) => {
    it.each([false, true])(
        'creates one payment, immutable transaction, outbox job and audit with sandbox %p',
        async (sandbox) => {
            const { repository, database, transaction } = givenAcceptedCreation(type, sandbox)

            await expect(
                repository.create(context, type, givenPaymentInput(), idempotencyKey, requestDigest, sandbox),
            ).resolves.toStrictEqual(givenPaymentRecord({ type, sandbox }))

            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
            expect(transaction.application.updateMany.mock.calls).toStrictEqual(
                type === 'payout' ? [[reservation]] : [],
            )
            expect(transaction.payment.create.mock.calls).toStrictEqual([
                [
                    {
                        data: {
                            ...context,
                            ...givenPaymentInput(),
                            type,
                            amount: 1250n,
                            feeAmount: 0n,
                            idempotencyKey,
                            requestDigest,
                            sandbox,
                            collateralReserved: type === 'payout',
                        },
                    },
                ],
            ])
            expect(transaction.transaction.create.mock.calls).toStrictEqual([
                [
                    {
                        data: {
                            id: expect.stringMatching(
                                /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
                            ),
                            paymentId,
                            ...context,
                            type,
                            amount: 1250n,
                            feeAmount: 0n,
                            currency: 'ZMW',
                            reference: 'invoice-123',
                            operator: 'mtn',
                            createdAt: expect.any(Date),
                        },
                    },
                ],
            ])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([
                [{ data: { paymentId, type: 'submitPayment' } }],
            ])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([
                [{ data: { applicationId: context.applicationId, paymentId, action: `${type}.created` } }],
            ])
            expect(transaction.application.update.mock.calls).toStrictEqual([])
            expect(transaction.payment.update.mock.calls).toStrictEqual([])
            expect(transaction.transaction.create.mock.invocationCallOrder[0]).toBeLessThan(
                transaction.outboxJob.create.mock.invocationCallOrder[0],
            )
            expect(transaction.outboxJob.create.mock.invocationCallOrder[0]).toBeLessThan(
                transaction.auditLog.create.mock.invocationCallOrder[0],
            )
            expect(database.payment.findUnique.mock.calls).toStrictEqual([])
        },
    )

    it('persists only ownership identifiers from an Express-like context', async () => {
        const { repository, transaction } = givenAcceptedCreation(type)
        const request = {
            ...context,
            headers: { 'x-api-key': 'private-credential' },
            socket: { remoteAddress: '127.0.0.1' },
            apiKeyId: 'private-key-id',
        }

        await expect(
            repository.create(request, type, givenPaymentInput(), idempotencyKey, requestDigest, false),
        ).resolves.toStrictEqual(givenPaymentRecord({ type }))
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            ...(type === 'payout' ? [[{ message: 'Reserving payout collateral', ...context, type }]] : []),
            ...(type === 'payout' ? [[{ message: 'Payout collateral reservation accepted', ...context, type }]] : []),
            [{ message: 'Creating payment', ...context, type }],
            [{ message: 'Enqueuing payment submission', paymentId, type }],
        ])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.log).mock.invocationCallOrder[type === 'payout' ? 2 : 0]).toBeLessThan(
            transaction.payment.create.mock.invocationCallOrder[0],
        )
        expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
        expect(transaction.payment.create.mock.calls).toStrictEqual([
            [
                {
                    data: {
                        ...context,
                        ...givenPaymentInput(),
                        type,
                        amount: 1250n,
                        feeAmount: 0n,
                        idempotencyKey,
                        requestDigest,
                        sandbox: false,
                        collateralReserved: type === 'payout',
                    },
                },
            ],
        ])
        expect(transaction.transaction.create.mock.calls).toStrictEqual([
            [
                {
                    data: {
                        id: expect.any(String),
                        paymentId,
                        ...context,
                        type,
                        amount: 1250n,
                        feeAmount: 0n,
                        currency: 'ZMW',
                        reference: 'invoice-123',
                        operator: 'mtn',
                        createdAt: expect.any(Date),
                    },
                },
            ],
        ])
    })

    it('rejects an inactive, foreign or missing application before any reservation or creation', async () => {
        const { repository, database, transaction } = givenPaymentRepository()
        transaction.application.findFirst.mockResolvedValueOnce(null)

        await expectPaymentError(
            repository.create(context, type, givenPaymentInput(), idempotencyKey, requestDigest, false),
            new ForbiddenError(),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Payment creation rejected for unavailable application', ...context, type }],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
        expectNoPaymentWrites(transaction)
    })
})

describe('PrismaPaymentRepository payout reservation', () => {
    it.each([0, 2])('requires exactly one conditional reservation, received count %i', async (count) => {
        const { repository, transaction } = givenPaymentRepository()
        transaction.application.findFirst.mockResolvedValueOnce(givenApplication())
        transaction.application.updateMany.mockResolvedValueOnce({ count })

        await expectPaymentError(
            repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
            new ApplicationError(409, 'Insufficient collateral'),
        )
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [{ message: 'Reserving payout collateral', ...context, type: 'payout' }],
        ])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Payout rejected for insufficient collateral', ...context, type: 'payout' }],
        ])
        expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
        expect(transaction.application.updateMany.mock.calls).toStrictEqual([[reservation]])
        expect(transaction.application.update.mock.calls).toStrictEqual([])
        expect(transaction.payment.create.mock.calls).toStrictEqual([])
        expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        expect(transaction.auditLog.create.mock.calls).toStrictEqual([])
    })
})

describe('PrismaPaymentRepository creation failure propagation', () => {
    it.each(['application', 'reservation', 'payment', 'transaction', 'outbox', 'audit'])(
        'lets %s failure escape the single transaction callback',
        async (stage) => {
            const { repository, database, transaction } = givenPaymentRepository()
            const error = new Error(`${stage} creation failed`)
            const operations = [
                {
                    stage: 'application',
                    method: transaction.application.findFirst,
                    value: givenApplication(),
                    arguments: applicationLookup,
                },
                {
                    stage: 'reservation',
                    method: transaction.application.updateMany,
                    value: { count: 1 },
                    arguments: reservation,
                },
                {
                    stage: 'payment',
                    method: transaction.payment.create,
                    value: givenStoredPayment({ type: 'payout', collateralReserved: true }),
                    arguments: {
                        data: {
                            ...context,
                            ...givenPaymentInput(),
                            type: 'payout',
                            amount: 1250n,
                            feeAmount: 0n,
                            idempotencyKey,
                            requestDigest,
                            sandbox: false,
                            collateralReserved: true,
                        },
                    },
                },
                {
                    stage: 'transaction',
                    method: transaction.transaction.create,
                    value: {},
                    arguments: {
                        data: {
                            id: expect.any(String),
                            paymentId,
                            ...context,
                            type: 'payout',
                            amount: 1250n,
                            feeAmount: 0n,
                            currency: 'ZMW',
                            reference: 'invoice-123',
                            operator: 'mtn',
                            createdAt: expect.any(Date),
                        },
                    },
                },
                {
                    stage: 'outbox',
                    method: transaction.outboxJob.create,
                    value: {},
                    arguments: { data: { paymentId, type: 'submitPayment' } },
                },
                {
                    stage: 'audit',
                    method: transaction.auditLog.create,
                    value: {},
                    arguments: { data: { applicationId: context.applicationId, paymentId, action: 'payout.created' } },
                },
            ]
            const failedIndex = operations.findIndex((operation) => operation.stage === stage)
            for (const [index, operation] of operations.entries()) {
                if (index === failedIndex) {
                    operation.method.mockRejectedValueOnce(error)
                } else if (index < failedIndex) {
                    operation.method.mockResolvedValueOnce(operation.value)
                }
            }

            await expect(
                repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
            ).rejects.toBe(error)
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            for (const [index, operation] of operations.entries()) {
                expect(operation.method.mock.calls).toStrictEqual(index <= failedIndex ? [[operation.arguments]] : [])
            }
            expect(transaction.application.update.mock.calls).toStrictEqual([])
            expect(transaction.payment.update.mock.calls).toStrictEqual([])
            expect(database.payment.findUnique.mock.calls).toStrictEqual([])
        },
    )
})

describe('PrismaPaymentRepository creation conflicts', () => {
    it('replays a concurrent identical insert without a second reservation or transaction', async () => {
        const { repository, database, transaction } = givenPaymentRepository()
        database.$transaction.mockRejectedValueOnce(givenPrismaError('P2002'))
        database.payment.findUnique.mockResolvedValueOnce(
            givenStoredPayment({ type: 'payout', collateralReserved: true }),
        )

        await expect(
            repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
        ).resolves.toStrictEqual(givenPaymentRecord({ type: 'payout' }))
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
            [
                {
                    message: 'Replaying concurrent payment creation',
                    applicationId: context.applicationId,
                    paymentId,
                    type: 'payout',
                },
            ],
        ])
        expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(database.payment.findUnique.mock.calls).toStrictEqual([[idempotencyLookup]])
        expectNoPaymentWrites(transaction)
    })

    it.each([null, givenStoredPayment({ requestDigest: 'different-digest' })])(
        'rejects a concurrent insert with mismatched or missing replay %j',
        async (payment) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.$transaction.mockRejectedValueOnce(givenPrismaError('P2002'))
            database.payment.findUnique.mockResolvedValueOnce(payment)

            await expectPaymentError(
                repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
                new ConflictError('Idempotency key is already used for different payment instructions'),
            )
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                [
                    {
                        message: 'Concurrent payment creation rejected for idempotency conflict',
                        applicationId: context.applicationId,
                        type: 'payout',
                    },
                ],
            ])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
            expect(database.payment.findUnique.mock.calls).toStrictEqual([[idempotencyLookup]])
            expectNoPaymentWrites(transaction)
        },
    )

    it('maps a serializable write conflict to a retryable conflict without retrying creation', async () => {
        const { repository, database, transaction } = givenPaymentRepository()
        database.$transaction.mockRejectedValueOnce(givenPrismaError('P2034'))

        await expectPaymentError(
            repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
            new ConflictError(),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Payment creation transaction conflicted',
                    applicationId: context.applicationId,
                    type: 'payout',
                },
            ],
        ])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(database.payment.findUnique.mock.calls).toStrictEqual([])
        expectNoPaymentWrites(transaction)
    })

    it.each([givenPrismaError('P2025'), Object.assign(new Error('Unrelated failure'), { code: 'P2034' })])(
        'preserves unrelated transaction failure %p',
        async (error) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.$transaction.mockRejectedValueOnce(error)

            await expect(
                repository.create(context, 'collection', givenPaymentInput(), idempotencyKey, requestDigest, false),
            ).rejects.toBe(error)
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(database.payment.findUnique.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )
})

describe.each([
    { type: 'collection', handler: postCollection },
    { type: 'payout', handler: postPayout },
] as const)('$type with the disabled provider factory and Prisma repository', ({ type, handler }) => {
    it.each(['airtel', 'mtn'] as const)(
        'rejects %s without opening a transaction or reserving collateral',
        async (operator) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.payment.findUnique.mockResolvedValueOnce(null)

            await expectPaymentError(
                handler(
                    context,
                    { ...givenPaymentInput(), operator },
                    idempotencyKey,
                    repository,
                    new PaymentProviders(),
                ),
                new ServiceUnavailableError(`${operator} provider is not configured`),
            )
            expect(database.payment.findUnique.mock.calls).toStrictEqual([
                [
                    {
                        where: {
                            applicationId_type_idempotencyKey: {
                                applicationId: context.applicationId,
                                type,
                                idempotencyKey,
                            },
                        },
                    },
                ],
            ])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expect(database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )
})
