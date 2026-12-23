import type { PaymentType, ProviderNotification } from '@slide/core'
import { ConflictError } from '@slide/core'
import {
    context,
    expectPaymentError,
    givenApplication,
    givenCollectionCredit,
    givenNotification,
    givenNotificationRepository,
    givenPaymentRecord,
    givenPayoutSettlement,
    givenStoredPayment,
    notificationLookup,
    paymentId,
} from './givenPaymentRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))

function givenFeeSettlement(
    type: PaymentType,
    status: ProviderNotification['status'],
    applicationId = context.applicationId,
    feeAmount = 125n,
) {
    const terminal = status === 'successful' || status === 'failed'
    const payment = givenStoredPayment({
        applicationId,
        type,
        feeAmount,
        status: 'pending',
        collateralReserved: type === 'payout',
    })
    const application = givenApplication({
        id: applicationId,
        collectionFee: 9998n,
        payoutFee: 9999n,
        collectionWebhookUrl: null,
        payoutWebhookUrl: null,
    })
    const fixture = givenNotificationRepository(payment, application)
    const update = {
        where: { id: paymentId },
        data: {
            status,
            providerReference: 'provider-123',
            collateralReserved: type === 'payout' && !terminal,
            collateralApplied: status === 'successful',
            feeApplied: status === 'successful',
        },
    }
    const updated = { ...payment, ...update.data }
    fixture.transaction.payment.update.mockResolvedValueOnce(updated)
    if (type === 'payout' && terminal) {
        fixture.transaction.application.updateMany.mockResolvedValueOnce({ count: 1 })
    }
    return { ...fixture, application, payment, updated, update }
}

describe.each(['collection', 'payout'] as const)('PrismaPaymentRepository %s fee settlement', (type) => {
    it.each(['successful', 'failed', 'pending', 'unknown'] as const)(
        'uses the original fee quote for %s despite changed application fees',
        async (status) => {
            const { repository, transaction, update } = givenFeeSettlement(type, status)
            const terminal = status === 'successful' || status === 'failed'

            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, feeAmount: 125, providerReference: 'provider-123' }),
            )

            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([[notificationLookup]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([])
            expect(transaction.application.update.mock.calls).toStrictEqual(
                type === 'collection' && status === 'successful' ? [[givenCollectionCredit(1125n)]] : [],
            )
            expect(transaction.application.updateMany.mock.calls).toStrictEqual(
                type === 'payout' && terminal ? [[givenPayoutSettlement(status, 1375n)]] : [],
            )
            expect(transaction.payment.update.mock.calls).toStrictEqual([[update]])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([
                [{ data: { applicationId: context.applicationId, paymentId, action: `${type}.${status}` } }],
            ])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
            expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        },
    )

    it.each(['successful', 'failed'] as const)(
        'applies a %s quote only once across duplicate callbacks',
        async (status) => {
            const { repository, transaction, application, updated, update } = givenFeeSettlement(type, status)
            transaction.payment.findUnique.mockResolvedValueOnce({ ...updated, application })

            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, feeAmount: 125, providerReference: 'provider-123' }),
            )
            await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
                givenPaymentRecord({ type, status, feeAmount: 125, providerReference: 'provider-123' }),
            )

            expect(transaction.payment.findUnique.mock.calls).toStrictEqual([
                [notificationLookup],
                [notificationLookup],
            ])
            expect(transaction.payment.update.mock.calls).toStrictEqual([[update]])
            expect(transaction.application.update.mock.calls).toStrictEqual(
                type === 'collection' && status === 'successful' ? [[givenCollectionCredit(1125n)]] : [],
            )
            expect(transaction.application.updateMany.mock.calls).toStrictEqual(
                type === 'payout' ? [[givenPayoutSettlement(status, 1375n)]] : [],
            )
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([
                [{ data: { applicationId: context.applicationId, paymentId, action: `${type}.${status}` } }],
            ])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        },
    )
})

describe('PrismaPaymentRepository fee ownership and reservation guards', () => {
    it('keeps returned money in ngwee and serializes webhook principal and fee in kwacha', async () => {
        const payment = givenStoredPayment({ feeAmount: 125n })
        const { repository, transaction } = givenNotificationRepository(payment)
        transaction.payment.update.mockResolvedValueOnce({
            ...payment,
            status: 'successful',
            providerReference: 'provider-123',
            collateralApplied: true,
            feeApplied: true,
        })

        await expect(repository.applyProviderNotification(givenNotification())).resolves.toStrictEqual(
            givenPaymentRecord({ status: 'successful', feeAmount: 125, providerReference: 'provider-123' }),
        )

        expect(transaction.application.update.mock.calls).toStrictEqual([[givenCollectionCredit(1125n)]])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([
            [
                {
                    data: {
                        paymentId,
                        type: 'deliverWebhook',
                        destination: 'https://example.com/collections',
                        secretEncrypted: 'encrypted-secret',
                        payload: {
                            type: 'collection.successful',
                            payment: {
                                ...givenPaymentRecord({
                                    status: 'successful',
                                    feeAmount: 125,
                                    providerReference: 'provider-123',
                                }),
                                amount: 12.5,
                                feeAmount: 1.25,
                                createdAt: '2026-12-21T00:00:00.000Z',
                                updatedAt: '2026-12-21T00:00:00.000Z',
                            },
                        },
                    },
                },
            ],
        ])
    })

    it('credits zero collateral when the successful collection fee equals principal', async () => {
        const { repository, transaction } = givenFeeSettlement('collection', 'successful', context.applicationId, 1250n)

        await expect(repository.applyProviderNotification(givenNotification())).resolves.toStrictEqual(
            givenPaymentRecord({ status: 'successful', feeAmount: 1250, providerReference: 'provider-123' }),
        )

        expect(transaction.application.update.mock.calls).toStrictEqual([[givenCollectionCredit(0n)]])
        expect(transaction.application.updateMany.mock.calls).toStrictEqual([])
    })

    it.each([
        { type: 'collection', status: 'successful' },
        { type: 'payout', status: 'successful' },
        { type: 'payout', status: 'failed' },
    ] as const)('settles only the stored application for $type $status', async ({ type, status }) => {
        const applicationId = '00000000-0000-4000-8000-000000000009'
        const { repository, transaction } = givenFeeSettlement(type, status, applicationId)

        await expect(repository.applyProviderNotification(givenNotification({ status }))).resolves.toStrictEqual(
            givenPaymentRecord({ applicationId, type, status, feeAmount: 125, providerReference: 'provider-123' }),
        )

        expect(transaction.application.update.mock.calls).toStrictEqual(
            type === 'collection' ? [[givenCollectionCredit(1125n, applicationId)]] : [],
        )
        expect(transaction.application.updateMany.mock.calls).toStrictEqual(
            type === 'payout' ? [[givenPayoutSettlement(status, 1375n, applicationId)]] : [],
        )
    })

    it.each(['successful', 'failed'] as const)(
        'rejects %s settlement when principal plus fee is not reserved',
        async (status) => {
            const payment = givenStoredPayment({ type: 'payout', feeAmount: 125n, collateralReserved: true })
            const { repository, transaction } = givenNotificationRepository(payment)
            transaction.application.updateMany.mockResolvedValueOnce({ count: 0 })

            await expectPaymentError(
                repository.applyProviderNotification(givenNotification({ status })),
                new ConflictError('Payout collateral does not match the reservation'),
            )

            expect(transaction.application.updateMany.mock.calls).toStrictEqual([
                [givenPayoutSettlement(status, 1375n)],
            ])
            expect(transaction.application.update.mock.calls).toStrictEqual([])
            expect(transaction.payment.update.mock.calls).toStrictEqual([])
            expect(transaction.auditLog.create.mock.calls).toStrictEqual([])
            expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        },
    )
})
