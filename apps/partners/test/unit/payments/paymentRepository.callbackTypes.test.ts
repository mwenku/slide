import { ConflictError } from '@slide/core'
import { logger } from '../../../src/logger'
import {
    context,
    expectNoPaymentWrites,
    expectPaymentError,
    givenApplication,
    givenNotification,
    givenNotificationRepository,
    givenPaymentRecord,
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

const notificationStatuses = ['pending', 'unknown', 'successful', 'failed'] as const

describe.each([
    { type: 'collection', wrongType: 'payout' },
    { type: 'payout', wrongType: 'collection' },
] as const)('PrismaPaymentRepository $type callback type', ({ type, wrongType }) => {
    describe.each(['created', 'pending', 'unknown', 'successful', 'failed'] as const)(
        'with a stored %s payment',
        (storedStatus) => {
            it.each(notificationStatuses)(
                'rejects a %s notification for the wrong endpoint type before any writes or terminal return',
                async (status) => {
                    const payment = givenStoredPayment({
                        type,
                        operator: 'airtel',
                        status: storedStatus,
                        providerReference: 'provider-123',
                        collateralReserved:
                            type === 'payout' && storedStatus !== 'successful' && storedStatus !== 'failed',
                        collateralApplied: storedStatus === 'successful',
                    })
                    const { repository, database, transaction } = givenNotificationRepository(payment)

                    await expectPaymentError(
                        repository.applyProviderNotification(
                            givenNotification({ operator: 'airtel', status }),
                            wrongType,
                        ),
                        new ConflictError('Provider notification does not match payment'),
                    )
                    expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
                    expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
                    expectNoPaymentWrites(transaction)
                    expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                        [
                            {
                                message: 'Provider notification rejected for mismatched payment instructions',
                                paymentId,
                                type,
                                status,
                            },
                        ],
                    ])
                    expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
                    expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
                },
            )
        },
    )

    it.each(notificationStatuses)('applies a matching type for a %s notification', async (status) => {
        const terminal = status === 'successful' || status === 'failed'
        const payment = givenStoredPayment({
            type,
            operator: 'airtel',
            status: 'pending',
            collateralReserved: type === 'payout',
        })
        const { repository, database, transaction } = givenNotificationRepository(
            payment,
            givenApplication({ collectionWebhookUrl: null, payoutWebhookUrl: null }),
        )
        const paymentUpdate = {
            where: { id: paymentId },
            data: {
                status,
                providerReference: 'provider-123',
                collateralReserved: type === 'payout' && !terminal,
                collateralApplied: status === 'successful',
            },
        }
        transaction.payment.update.mockResolvedValueOnce({ ...payment, ...paymentUpdate.data })
        if (type === 'payout' && terminal) {
            transaction.partner.updateMany.mockResolvedValueOnce({ count: 1 })
        }

        await expect(
            repository.applyProviderNotification(givenNotification({ operator: 'airtel', status }), type),
        ).resolves.toStrictEqual(
            givenPaymentRecord({ type, operator: 'airtel', status, providerReference: 'provider-123' }),
        )
        expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
        expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
        expect(transaction.payment.update.mock.calls).toStrictEqual([[paymentUpdate]])
        expect(transaction.partner.update.mock.calls).toStrictEqual(
            type === 'collection' && status === 'successful'
                ? [[{ where: { id: context.partnerId }, data: { collateral: { increment: 1250n } } }]]
                : [],
        )
        expect(transaction.partner.updateMany.mock.calls).toStrictEqual(
            type === 'payout' && terminal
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
        expect(transaction.auditLog.create.mock.calls).toStrictEqual([
            [{ data: { applicationId: context.applicationId, paymentId, action: `${type}.${status}` } }],
        ])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        expect(transaction.payment.create.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
    })

    it.each(['successful', 'failed'] as const)(
        'returns a matching terminal %s payment without writes',
        async (status) => {
            const payment = givenStoredPayment({
                type,
                operator: 'airtel',
                status,
                providerReference: 'provider-123',
                collateralApplied: status === 'successful',
            })
            const { repository, database, transaction } = givenNotificationRepository(payment)

            await expect(
                repository.applyProviderNotification(givenNotification({ operator: 'airtel', status }), type),
            ).resolves.toStrictEqual(
                givenPaymentRecord({ type, operator: 'airtel', status, providerReference: 'provider-123' }),
            )
            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
            expectNoPaymentWrites(transaction)
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [{ message: 'Ignoring provider notification for terminal payment', paymentId, type, status }],
            ])
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
        },
    )
})
