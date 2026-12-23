import { ApplicationError, ServiceUnavailableError } from '@slide/core'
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
    givenPayoutReservation,
    givenStoredPayment,
    givenStoredTransaction,
    idempotencyKey,
    paymentId,
    requestDigest,
    transactionOptions,
} from './givenPaymentRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))

describe('PrismaPaymentRepository application fee quotation', () => {
    describe.each(['collection', 'payout'] as const)('%s quoted fee validation', (type) => {
        it.each([0n, 1n, BigInt(Number.MAX_SAFE_INTEGER) - 1n])(
            'accepts a fee of %p ngwee that is exactly representable in public kwacha',
            async (feeAmount) => {
                const input = { ...givenPaymentInput(), amount: Number.MAX_SAFE_INTEGER - 1 }
                const { repository, transaction } = givenAcceptedCreation(
                    type,
                    false,
                    givenApplication({ collectionFee: feeAmount, payoutFee: feeAmount }),
                    input,
                )

                await expect(
                    repository.create(context, type, input, idempotencyKey, requestDigest, false),
                ).resolves.toStrictEqual(
                    givenPaymentRecord({ type, amount: input.amount, feeAmount: Number(feeAmount) }),
                )
                expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
                expect(transaction.application.updateMany.mock.calls).toStrictEqual(
                    type === 'payout' ? [[givenPayoutReservation(BigInt(input.amount) + feeAmount)]] : [],
                )
                expect(transaction.application.update.mock.calls).toStrictEqual([])
            },
        )

        it.each([-1n, BigInt(Number.MAX_SAFE_INTEGER), BigInt(Number.MAX_SAFE_INTEGER) + 1n, 1.5, undefined, null])(
            'rejects an invalid quoted fee %p before any writes',
            async (feeAmount) => {
                const { repository, database, transaction } = givenPaymentRepository()
                transaction.application.findFirst.mockResolvedValueOnce(
                    givenApplication({ collectionFee: feeAmount, payoutFee: feeAmount }),
                )

                await expectPaymentError(
                    repository.create(context, type, givenPaymentInput(), idempotencyKey, requestDigest, false),
                    new ServiceUnavailableError('Application fee configuration is invalid'),
                )
                expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
                expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
                expect(database.payment.findUnique.mock.calls).toStrictEqual([])
                expectNoPaymentWrites(transaction)
            },
        )
    })

    it.each([
        { type: 'collection', feeAmount: 50n },
        { type: 'payout', feeAmount: 125n },
    ] as const)(
        'snapshots the configured $type fee on payment and immutable transaction',
        async ({ type, feeAmount }) => {
            const application = givenApplication({ collectionFee: 50n, payoutFee: 125n })
            const { repository, database, transaction } = givenAcceptedCreation(type, false, application)

            await expect(
                repository.create(context, type, givenPaymentInput(), idempotencyKey, requestDigest, false),
            ).resolves.toStrictEqual(givenPaymentRecord({ type, feeAmount: Number(feeAmount) }))

            expect(database.$transaction.mock.calls).toStrictEqual([[expect.any(Function), transactionOptions]])
            expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
            expect(transaction.application.update.mock.calls).toStrictEqual([])
            expect(transaction.application.updateMany.mock.calls).toStrictEqual(
                type === 'payout' ? [[givenPayoutReservation(1375n)]] : [],
            )
            expect(transaction.payment.create.mock.calls).toStrictEqual([
                [
                    {
                        data: {
                            ...context,
                            ...givenPaymentInput(),
                            type,
                            amount: 1250n,
                            feeAmount,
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
                            ...givenStoredTransaction({ type, feeAmount }),
                            id: expect.stringMatching(
                                /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
                            ),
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
        },
    )

    it('allows a collection fee equal to its principal', async () => {
        const { repository, transaction } = givenAcceptedCreation(
            'collection',
            false,
            givenApplication({ collectionFee: 1250n }),
        )

        await expect(
            repository.create(context, 'collection', givenPaymentInput(), idempotencyKey, requestDigest, false),
        ).resolves.toStrictEqual(givenPaymentRecord({ feeAmount: 1250 }))

        expect(transaction.application.update.mock.calls).toStrictEqual([])
        expect(transaction.application.updateMany.mock.calls).toStrictEqual([])
    })

    it('rejects a collection fee greater than principal before any writes', async () => {
        const { repository, transaction } = givenPaymentRepository()
        transaction.application.findFirst.mockResolvedValueOnce(givenApplication({ collectionFee: 1251n }))

        await expectPaymentError(
            repository.create(context, 'collection', givenPaymentInput(), idempotencyKey, requestDigest, false),
            new ApplicationError(409, 'Collection fee exceeds the collection amount'),
        )

        expect(transaction.application.findFirst.mock.calls).toStrictEqual([[applicationLookup]])
        expectNoPaymentWrites(transaction)
    })

    it('rejects payout funds that cover principal but not the quoted fee', async () => {
        const { repository, transaction } = givenPaymentRepository()
        transaction.application.findFirst.mockResolvedValueOnce(
            givenApplication({ collateral: 1250n, payoutFee: 125n }),
        )
        transaction.application.updateMany.mockResolvedValueOnce({ count: 0 })

        await expectPaymentError(
            repository.create(context, 'payout', givenPaymentInput(), idempotencyKey, requestDigest, false),
            new ApplicationError(409, 'Insufficient collateral'),
        )

        expect(transaction.application.updateMany.mock.calls).toStrictEqual([[givenPayoutReservation(1375n)]])
        expect(transaction.application.update.mock.calls).toStrictEqual([])
        expect(transaction.payment.create.mock.calls).toStrictEqual([])
        expect(transaction.transaction.create.mock.calls).toStrictEqual([])
        expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
        expect(transaction.auditLog.create.mock.calls).toStrictEqual([])
    })

    it.each([context.applicationId, '00000000-0000-4000-8000-000000000009'])(
        'reserves principal and fee exclusively against requested application %s',
        async (applicationId) => {
            const { repository, transaction } = givenPaymentRepository()
            const applicationContext = { ...context, applicationId }
            transaction.application.findFirst.mockResolvedValueOnce(
                givenApplication({ id: applicationId, payoutFee: 100n }),
            )
            transaction.application.updateMany.mockResolvedValueOnce({ count: 1 })
            transaction.payment.create.mockResolvedValueOnce(
                givenStoredPayment({ applicationId, type: 'payout', feeAmount: 100n, collateralReserved: true }),
            )

            await expect(
                repository.create(
                    applicationContext,
                    'payout',
                    givenPaymentInput(),
                    idempotencyKey,
                    requestDigest,
                    false,
                ),
            ).resolves.toStrictEqual(givenPaymentRecord({ applicationId, type: 'payout', feeAmount: 100 }))

            expect(transaction.application.findFirst.mock.calls).toStrictEqual([
                [
                    {
                        where: {
                            id: applicationId,
                            partnerId: context.partnerId,
                            active: true,
                            partner: { active: true },
                        },
                    },
                ],
            ])
            expect(transaction.application.updateMany.mock.calls).toStrictEqual([
                [givenPayoutReservation(1350n, applicationId)],
            ])
            expect(transaction.application.update.mock.calls).toStrictEqual([])
        },
    )
})
