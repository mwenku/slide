import type { PaymentStatus, PaymentType } from '@slide/core'
import { ConflictError, NotFoundError } from '@slide/core'
import { z } from 'zod'
import { logger } from '../../../src/logger'
import {
    context,
    expectNoPaymentWrites,
    expectPaymentError,
    givenApplication,
    givenNotification,
    givenNotificationRepository,
    givenPaymentRecord,
    givenPaymentRepository,
    givenPrismaError,
    givenStoredPayment,
    notificationLookup,
    paymentId,
    transactionOptions,
} from './givenPaymentRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const paymentTypes: PaymentType[] = ['collection', 'payout']
const notificationStatuses: Exclude<PaymentStatus, 'created'>[] = ['pending', 'unknown', 'successful', 'failed']

function givenPaymentUpdate(type: PaymentType, status: Exclude<PaymentStatus, 'created'>) {
    const terminal = status === 'successful' || status === 'failed'
    return {
        where: { id: paymentId },
        data: {
            status,
            providerReference: 'provider-123',
            collateralReserved: type === 'payout' && !terminal,
            collateralApplied: status === 'successful',
        },
    }
}

function givenAudit(type: PaymentType, status: PaymentStatus) {
    return { data: { applicationId: context.applicationId, paymentId, action: `${type}.${status}` } }
}

function givenWebhook(type: PaymentType, status: PaymentStatus) {
    return {
        data: {
            paymentId,
            type: 'deliverWebhook',
            destination: `https://example.com/${type === 'collection' ? 'collections' : 'payouts'}`,
            secretEncrypted: 'encrypted-secret',
            payload: {
                type: `${type}.${status}`,
                payment: {
                    ...givenPaymentRecord({ type, status, providerReference: 'provider-123' }),
                    createdAt: '2026-12-21T00:00:00.000Z',
                    updatedAt: '2026-12-21T00:00:00.000Z',
                },
            },
        },
    }
}

describe.each(paymentTypes)('PrismaPaymentRepository %s notifications', (type) => {
    it.each(notificationStatuses)(
        'applies %s with the exact collateral transition and optional terminal webhook',
        async (status) => {
            const payment = givenStoredPayment({ type, status: 'pending', collateralReserved: type === 'payout' })
            const { repository, database, transaction } = givenNotificationRepository(payment)
            const update = givenPaymentUpdate(type, status)
            transaction.payment.update.mockResolvedValueOnce({ ...payment, ...update.data })
            if (type === 'payout' && (status === 'successful' || status === 'failed')) {
                transaction.partner.updateMany.mockResolvedValueOnce({ count: 1 })
            }

            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, providerReference: 'provider-123' }),
            )
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                ...(type === 'collection' && status === 'successful'
                    ? [
                          [
                              {
                                  message: 'Crediting collateral for successful collection',
                                  partnerId: context.partnerId,
                                  paymentId,
                                  type,
                                  status,
                              },
                          ],
                      ]
                    : []),
                ...(type === 'collection' && status === 'successful'
                    ? [
                          [
                              {
                                  message: 'Collection collateral credit accepted',
                                  partnerId: context.partnerId,
                                  paymentId,
                                  type,
                                  status,
                              },
                          ],
                      ]
                    : []),
                ...(type === 'payout' && (status === 'successful' || status === 'failed')
                    ? [
                          [
                              {
                                  message:
                                      status === 'failed'
                                          ? 'Releasing payout collateral'
                                          : 'Settling payout collateral',
                                  partnerId: context.partnerId,
                                  paymentId,
                                  status,
                              },
                          ],
                      ]
                    : []),
                ...(type === 'payout' && (status === 'successful' || status === 'failed')
                    ? [
                          [
                              {
                                  message: 'Payout collateral settlement accepted',
                                  partnerId: context.partnerId,
                                  paymentId,
                                  status,
                              },
                          ],
                      ]
                    : []),
                [{ message: 'Updating payment from provider notification', paymentId, type, status }],
                ...(status === 'successful' || status === 'failed'
                    ? [
                          [
                              {
                                  message: 'Enqueuing payment webhook delivery',
                                  paymentId,
                                  applicationId: context.applicationId,
                                  type,
                                  status,
                              },
                          ],
                      ]
                    : []),
            ])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual(
                status === 'successful' || status === 'failed'
                    ? []
                    : [
                          [
                              {
                                  message: 'Skipping payment webhook for nonterminal status',
                                  paymentId,
                                  applicationId: context.applicationId,
                                  type,
                                  status,
                              },
                          ],
                      ],
            )
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
            expect(transaction.partner.update.mock.calls).toStrictEqual(
                type === 'collection' && status === 'successful'
                    ? [[{ where: { id: context.partnerId }, data: { collateral: { increment: 1250n } } }]]
                    : [],
            )
            expect(transaction.partner.updateMany.mock.calls).toStrictEqual(
                type === 'payout' && (status === 'successful' || status === 'failed')
                    ? [
                          [
                              {
                                  where: { id: context.partnerId, reservedCollateral: { gte: 1250n } },
                                  data: {
                                      reservedCollateral: { decrement: 1250n },
                                      ...(status === 'failed' && { collateral: { increment: 1250n } }),
                                  },
                              },
                          ],
                      ]
                    : [],
            )
            expect(transaction.payment.update.mock.calls).toStrictEqual([[update]])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([[givenAudit(type, status)]])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual(
                status === 'successful' || status === 'failed' ? [[givenWebhook(type, status)]] : [],
            )
            expect(transaction.transaction.create.mock.calls).toStrictEqual([])
            expect(transaction.payment.create.mock.calls).toStrictEqual([])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([])
        },
    )

    it.each(['successful', 'failed'] as const)(
        'keeps an existing final %s stable for duplicate and contradictory events',
        async (status) => {
            const payment = givenStoredPayment({
                type,
                status,
                providerReference: 'provider-123',
                collateralReserved: false,
                collateralApplied: status === 'successful',
            })
            const { repository, database, transaction } = givenNotificationRepository(payment)
            transaction.payment.findUnique.mockResolvedValueOnce({ ...payment, application: givenApplication() })

            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, providerReference: 'provider-123' }),
            )
            await expect(
                repository.applyProviderNotification(
                    givenNotification({ status: status === 'successful' ? 'failed' : 'successful' }),
                ),
            ).resolves.toStrictEqual(givenPaymentRecord({ type, status, providerReference: 'provider-123' }))
            expect(database.$transaction.mock.calls).toStrictEqual([
                [expect.any(Function), transactionOptions],
                [expect.any(Function), transactionOptions],
            ])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([
                [notificationLookup],
                [notificationLookup],
            ])
            expectNoPaymentWrites(transaction)
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [{ message: 'Ignoring provider notification for terminal payment', paymentId, type, status }],
                [{ message: 'Ignoring provider notification for terminal payment', paymentId, type, status }],
            ])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        },
    )

    it.each(['successful', 'failed'] as const)(
        'does not apply collateral, audit or webhook changes twice after a %s transition',
        async (status) => {
            const payment = givenStoredPayment({ type, status: 'pending', collateralReserved: type === 'payout' })
            const updated = { ...payment, ...givenPaymentUpdate(type, status).data }
            const { repository, transaction } = givenNotificationRepository(payment)
            transaction.payment.update.mockResolvedValueOnce(updated)
            transaction.payment.findUnique.mockResolvedValueOnce({ ...updated, application: givenApplication() })
            if (type === 'payout') {
                transaction.partner.updateMany.mockResolvedValueOnce({ count: 1 })
            }

            await repository.applyProviderNotification(givenNotification({ status }))
            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, providerReference: 'provider-123' }),
            )
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([
                [notificationLookup],
                [notificationLookup],
            ])
            expect(transaction.payment.update.mock.calls).toStrictEqual([[givenPaymentUpdate(type, status)]])
            expect(transaction.partner.update.mock.calls).toStrictEqual(
                type === 'collection' && status === 'successful'
                    ? [[{ where: { id: context.partnerId }, data: { collateral: { increment: 1250n } } }]]
                    : [],
            )
            expect(transaction.partner.updateMany.mock.calls).toStrictEqual(
                type === 'payout'
                    ? [
                          [
                              {
                                  where: { id: context.partnerId, reservedCollateral: { gte: 1250n } },
                                  data: {
                                      reservedCollateral: { decrement: 1250n },
                                      ...(status === 'failed' && { collateral: { increment: 1250n } }),
                                  },
                              },
                          ],
                      ]
                    : [],
            )
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([[givenAudit(type, status)]])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([[givenWebhook(type, status)]])
            expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        },
    )

    it.each([{ collectionWebhookUrl: null, payoutWebhookUrl: null }, { webhookSecretEncrypted: null }])(
        'settles without creating an unsigned or unconfigured webhook for %j',
        async (configuration) => {
            const payment = givenStoredPayment({ type, collateralReserved: type === 'payout' })
            const { repository, transaction } = givenNotificationRepository(payment, givenApplication(configuration))
            transaction.payment.update.mockResolvedValueOnce({ ...payment, ...givenPaymentUpdate(type, 'failed').data })
            if (type === 'payout') {
                transaction.partner.updateMany.mockResolvedValueOnce({ count: 1 })
            }

            await expect(
                repository.applyProviderNotification(givenNotification({ status: 'failed' })),
            ).resolves.toStrictEqual(givenPaymentRecord({ type, status: 'failed', providerReference: 'provider-123' }))
            expect(logger.log).toHaveBeenLastCalledWith({
                message: 'Skipping payment webhook without complete configuration',
                paymentId,
                applicationId: context.applicationId,
                type,
                status: 'failed',
            })
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
            expect(transaction.payment.update.mock.calls).toStrictEqual([[givenPaymentUpdate(type, 'failed')]])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([[givenAudit(type, 'failed')]])
            expect(transaction.partner.update.mock.calls).toStrictEqual([])
            expect(transaction.partner.updateMany.mock.calls).toStrictEqual(
                type === 'payout'
                    ? [
                          [
                              {
                                  where: { id: context.partnerId, reservedCollateral: { gte: 1250n } },
                                  data: { reservedCollateral: { decrement: 1250n }, collateral: { increment: 1250n } },
                              },
                          ],
                      ]
                    : [],
            )
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
            expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        },
    )
})

describe('PrismaPaymentRepository notification identity', () => {
    it('returns not found before writes for an unknown payment', async () => {
        const { repository, database, transaction } = givenPaymentRepository()
        transaction.payment.findUnique.mockResolvedValueOnce(null)

        await expectPaymentError(repository.applyProviderNotification(givenNotification()), new NotFoundError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Provider notification rejected for missing payment', paymentId }],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expectNoPaymentWrites(transaction)
    })

    it.each([
        { operator: 'airtel' as const },
        { amount: 1251n },
        { currency: 'USD' },
        { providerReference: 'another-provider-reference' },
    ])('rejects mismatched stored identity %j before any mutation', async (mismatch) => {
        const { repository, transaction } = givenNotificationRepository(givenStoredPayment(mismatch))

        await expectPaymentError(
            repository.applyProviderNotification(givenNotification()),
            new ConflictError('Provider notification does not match payment'),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Provider notification rejected for mismatched payment instructions',
                    paymentId,
                    type: 'collection',
                    status: 'successful',
                },
            ],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expectNoPaymentWrites(transaction)
    })

    it('checks provider identity even after the payment is already final', async () => {
        const { repository, transaction } = givenNotificationRepository(
            givenStoredPayment({ status: 'successful', providerReference: 'another-provider-reference' }),
        )

        await expectPaymentError(
            repository.applyProviderNotification(givenNotification()),
            new ConflictError('Provider notification does not match payment'),
        )
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expectNoPaymentWrites(transaction)
    })

    it('accepts the already bound matching reference for a pending payment', async () => {
        const payment = givenStoredPayment({ status: 'pending', providerReference: 'provider-123' })
        const { repository, transaction } = givenNotificationRepository(payment)
        transaction.payment.update.mockResolvedValueOnce({
            ...payment,
            ...givenPaymentUpdate('collection', 'unknown').data,
        })

        await expect(
            repository.applyProviderNotification(givenNotification({ status: 'unknown' })),
        ).resolves.toStrictEqual(givenPaymentRecord({ status: 'unknown', providerReference: 'provider-123' }))
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expect(transaction.payment.update.mock.calls).toStrictEqual([[givenPaymentUpdate('collection', 'unknown')]])
        expect(transaction.auditLog.create.mock.calls).toStrictEqual([[givenAudit('collection', 'unknown')]])
        expect(transaction.partner.update.mock.calls).toStrictEqual([])
        expect(transaction.partner.updateMany.mock.calls).toStrictEqual([])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })
})

describe('PrismaPaymentRepository payout settlement guards', () => {
    it.each(['successful', 'failed'] as const)('rejects %s when no payout reservation exists', async (status) => {
        const { repository, transaction } = givenNotificationRepository(
            givenStoredPayment({ type: 'payout', collateralReserved: false }),
        )

        await expectPaymentError(
            repository.applyProviderNotification(givenNotification({ status })),
            new ConflictError('Payout collateral is not reserved'),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Payout settlement rejected without reserved collateral',
                    partnerId: context.partnerId,
                    paymentId,
                    status,
                },
            ],
        ])
        expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expectNoPaymentWrites(transaction)
    })

    it.each(['successful', 'failed'] as const)(
        'rejects %s when the conditional reservation settlement misses',
        async (status) => {
            const { repository, transaction } = givenNotificationRepository(
                givenStoredPayment({ type: 'payout', collateralReserved: true }),
            )
            transaction.partner.updateMany.mockResolvedValueOnce({ count: 0 })

            await expectPaymentError(
                repository.applyProviderNotification(givenNotification({ status })),
                new ConflictError('Payout collateral does not match the reservation'),
            )
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [
                    {
                        message: status === 'failed' ? 'Releasing payout collateral' : 'Settling payout collateral',
                        partnerId: context.partnerId,
                        paymentId,
                        status,
                    },
                ],
            ])
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                [
                    {
                        message: 'Payout settlement rejected for collateral reservation mismatch',
                        partnerId: context.partnerId,
                        paymentId,
                        status,
                    },
                ],
            ])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
            expect(transaction.partner.updateMany.mock.calls).toStrictEqual([
                [
                    {
                        where: { id: context.partnerId, reservedCollateral: { gte: 1250n } },
                        data: {
                            reservedCollateral: { decrement: 1250n },
                            ...(status === 'failed' && { collateral: { increment: 1250n } }),
                        },
                    },
                ],
            ])
            expect(transaction.payment.update.mock.calls).toStrictEqual([])
            expect(transaction.partner.update.mock.calls).toStrictEqual([])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
            expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        },
    )
})

describe('PrismaPaymentRepository notification failures', () => {
    it.each([
        { amount: BigInt(Number.MAX_SAFE_INTEGER) + 1n },
        { phoneNumber: 'invalid' },
        { status: 'pending' as const },
    ])('does not enqueue a terminal event whose payment violates the webhook contract: %j', async (changes) => {
        const payment = givenStoredPayment({ status: 'pending' })
        const { repository, transaction } = givenNotificationRepository(payment)
        transaction.payment.update.mockResolvedValueOnce({ ...payment, status: 'successful', ...changes })

        await expect(repository.applyProviderNotification(givenNotification())).rejects.toBeInstanceOf(z.ZodError)
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })

    it.each(['P2034', 'P2002'])('maps genuine %s transaction conflicts without retrying mutations', async (code) => {
        const { repository, database, transaction } = givenPaymentRepository()
        database.$transaction.mockRejectedValueOnce(givenPrismaError(code))

        await expectPaymentError(repository.applyProviderNotification(givenNotification()), new ConflictError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Provider notification transaction conflicted', paymentId, status: 'successful' }],
        ])
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([])
        expectNoPaymentWrites(transaction)
    })

    it.each([givenPrismaError('P2025'), Object.assign(new Error('Unrelated failure'), { code: 'P2034' })])(
        'preserves unrelated notification transaction failure %p',
        async (error) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.$transaction.mockRejectedValueOnce(error)

            await expect(repository.applyProviderNotification(givenNotification())).rejects.toBe(error)
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it('propagates audit failure after a collection credit and skips webhook creation', async () => {
        const payment = givenStoredPayment()
        const { repository, database, transaction } = givenNotificationRepository(payment)
        const error = new Error('Audit creation failed')
        transaction.payment.update.mockResolvedValueOnce({
            ...payment,
            ...givenPaymentUpdate('collection', 'successful').data,
        })
        transaction.auditLog.create.mockRejectedValueOnce(error)

        await expect(repository.applyProviderNotification(givenNotification())).rejects.toBe(error)
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.partner.update.mock.calls).toStrictEqual([
            [{ where: { id: context.partnerId }, data: { collateral: { increment: 1250n } } }],
        ])
        expect(transaction.payment.update.mock.calls).toStrictEqual([[givenPaymentUpdate('collection', 'successful')]])
        expect(transaction.auditLog.create.mock.calls).toStrictEqual([[givenAudit('collection', 'successful')]])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        expect(transaction.transaction.create.mock.calls).toStrictEqual([])
    })
})
