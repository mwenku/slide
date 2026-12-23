import type { PaymentType } from '@slide/core'
import { paymentRecord } from '../../../src/repositories/paymentRepository'
import {
    context,
    expectNoPaymentWrites,
    givenPaymentRecord,
    givenPaymentRepository,
    givenStoredPayment,
    givenStoredTransaction,
    idempotencyKey,
    paymentId,
    requestDigest,
    transactionId,
} from './givenPaymentRepository'

jest.mock('../../../src/database', () => ({ Database: class {} }))

const paymentTypes: PaymentType[] = ['collection', 'payout']
const cursor = { id: paymentId, createdAt: '2026-12-21T00:00:00.000Z' }
const cursorPredicate = {
    OR: [
        { createdAt: { lt: new Date(cursor.createdAt) } },
        { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
    ],
}

describe('paymentRecord', () => {
    it.each([1n, BigInt(Number.MAX_SAFE_INTEGER)])('projects the exact principal %s as integer ngwee', (amount) => {
        expect(paymentRecord(givenStoredPayment({ amount }))).toStrictEqual(
            givenPaymentRecord({ amount: Number(amount) }),
        )
    })

    it.each([0n, 125n, BigInt(Number.MAX_SAFE_INTEGER)])('projects the exact fee quote %s as ngwee', (feeAmount) => {
        const payment = givenStoredPayment({ feeAmount, feeApplied: false })

        expect(paymentRecord(payment)).toStrictEqual(givenPaymentRecord({ feeAmount: Number(feeAmount) }))
    })

    it.each([
        { amount: -1n },
        { amount: BigInt(Number.MAX_SAFE_INTEGER) + 1n },
        { feeAmount: -1n },
        { feeAmount: BigInt(Number.MAX_SAFE_INTEGER) + 1n },
    ])('rejects negative or unsafe stored money %j', (changes) => {
        expect(() => paymentRecord(givenStoredPayment(changes))).toThrow(
            new Error('Money amount must be nonnegative safe integer ngwee'),
        )
    })

    it('projects complete public payment fields without internal idempotency or collateral flags', () => {
        const payment = givenStoredPayment({
            status: 'successful',
            providerReference: 'provider-123',
            sandbox: true,
            collateralApplied: true,
            submissionAttempted: true,
        })

        expect(paymentRecord(payment)).toStrictEqual(
            givenPaymentRecord({ status: 'successful', providerReference: 'provider-123', sandbox: true }),
        )
    })
})

describe.each(paymentTypes)('PrismaPaymentRepository %s reads', (type) => {
    it.each(['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000009'])(
        'scopes idempotency lookup to application %s and type',
        async (applicationId) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.payment.findUnique.mockResolvedValueOnce(givenStoredPayment({ type, applicationId }))

            await expect(repository.findByIdempotency(applicationId, type, idempotencyKey)).resolves.toStrictEqual({
                payment: givenPaymentRecord({ type, applicationId }),
                requestDigest,
            })
            expect(database.payment.findUnique.mock.calls).toStrictEqual([
                [{ where: { applicationId_type_idempotencyKey: { applicationId, type, idempotencyKey } } }],
            ])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it('returns null for an unused scoped idempotency key', async () => {
        const { repository, database } = givenPaymentRepository()
        database.payment.findUnique.mockResolvedValueOnce(null)

        await expect(repository.findByIdempotency(context.applicationId, type, idempotencyKey)).resolves.toBeNull()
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
    })

    it.each([givenStoredPayment(), null])(
        'returns only the requested application and payment type for %j',
        async (payment) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.payment.findFirst.mockResolvedValueOnce(payment && { ...payment, type })

            await expect(repository.get(context.applicationId, type, paymentId)).resolves.toStrictEqual(
                payment && givenPaymentRecord({ type }),
            )
            expect(database.payment.findFirst.mock.calls).toStrictEqual([
                [{ where: { id: paymentId, applicationId: context.applicationId, type } }],
            ])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it.each([undefined, cursor])(
        'lists the exact descending application/type keyset with cursor %j',
        async (incomingCursor) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.payment.findMany.mockResolvedValueOnce([givenStoredPayment({ type, status: 'pending' })])

            await expect(repository.list(context.applicationId, type, 21, incomingCursor)).resolves.toStrictEqual([
                givenPaymentRecord({ type, status: 'pending' }),
            ])
            expect(database.payment.findMany.mock.calls).toStrictEqual([
                [
                    {
                        where: { applicationId: context.applicationId, type, ...(incomingCursor && cursorPredicate) },
                        take: 21,
                        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    },
                ],
            ])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it('returns an empty application/type keyset', async () => {
        const { repository, database } = givenPaymentRepository()
        database.payment.findMany.mockResolvedValueOnce([])

        await expect(repository.list(context.applicationId, type, 21)).resolves.toStrictEqual([])
        expect(database.payment.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: { applicationId: context.applicationId, type },
                    take: 21,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                },
            ],
        ])
    })

    it.each(['idempotency', 'get', 'list'])('preserves %s read failure', async (operation) => {
        const { repository, database } = givenPaymentRepository()
        const error = new Error('Payment lookup failed')
        if (operation === 'idempotency') {
            database.payment.findUnique.mockRejectedValueOnce(error)
            await expect(repository.findByIdempotency(context.applicationId, type, idempotencyKey)).rejects.toBe(error)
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
            return
        }
        if (operation === 'get') {
            database.payment.findFirst.mockRejectedValueOnce(error)
            await expect(repository.get(context.applicationId, type, paymentId)).rejects.toBe(error)
            expect(database.payment.findFirst.mock.calls).toStrictEqual([
                [{ where: { id: paymentId, applicationId: context.applicationId, type } }],
            ])
            return
        }
        database.payment.findMany.mockRejectedValueOnce(error)
        await expect(repository.list(context.applicationId, type, 21)).rejects.toBe(error)
        expect(database.payment.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: { applicationId: context.applicationId, type },
                    take: 21,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                },
            ],
        ])
    })
})

describe('PrismaPaymentRepository immutable transaction reads', () => {
    it.each([givenStoredTransaction(), givenStoredTransaction({ feeAmount: 125n }), null])(
        'returns the stored immutable projection or missing transaction %j',
        async (transactionRecord) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.transaction.findFirst.mockResolvedValueOnce(transactionRecord)

            await expect(repository.getTransaction(context.applicationId, transactionId)).resolves.toStrictEqual(
                transactionRecord && {
                    ...transactionRecord,
                    amount: 1250,
                    feeAmount: Number(transactionRecord.feeAmount),
                },
            )
            expect(database.transaction.findFirst.mock.calls).toStrictEqual([
                [{ where: { id: transactionId, applicationId: context.applicationId } }],
            ])
            expect(database.payment.findFirst.mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it.each([undefined, cursor])(
        'lists immutable transactions by application with cursor %j',
        async (incomingCursor) => {
            const { repository, database, transaction } = givenPaymentRepository()
            const storedTransaction = givenStoredTransaction({ type: 'payout', feeAmount: 125n })
            database.transaction.findMany.mockResolvedValueOnce([storedTransaction])

            await expect(repository.listTransactions(context.applicationId, 21, incomingCursor)).resolves.toStrictEqual(
                [{ ...storedTransaction, amount: 1250, feeAmount: 125 }],
            )
            expect(database.transaction.findMany.mock.calls).toStrictEqual([
                [
                    {
                        where: { applicationId: context.applicationId, ...(incomingCursor && cursorPredicate) },
                        take: 21,
                        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    },
                ],
            ])
            expect(database.payment.findMany.mock.calls).toStrictEqual([])
            expect(database.$transaction.mock.calls).toStrictEqual([])
            expectNoPaymentWrites(transaction)
        },
    )

    it('returns an empty immutable transaction list', async () => {
        const { repository, database } = givenPaymentRepository()
        database.transaction.findMany.mockResolvedValueOnce([])

        await expect(repository.listTransactions(context.applicationId, 21)).resolves.toStrictEqual([])
        expect(database.transaction.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: { applicationId: context.applicationId },
                    take: 21,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                },
            ],
        ])
    })

    it.each(['get', 'list'])('preserves transaction %s failure', async (operation) => {
        const { repository, database } = givenPaymentRepository()
        const error = new Error('Transaction lookup failed')
        if (operation === 'get') {
            database.transaction.findFirst.mockRejectedValueOnce(error)
            await expect(repository.getTransaction(context.applicationId, transactionId)).rejects.toBe(error)
            expect(database.transaction.findFirst.mock.calls).toStrictEqual([
                [{ where: { id: transactionId, applicationId: context.applicationId } }],
            ])
            return
        }
        database.transaction.findMany.mockRejectedValueOnce(error)
        await expect(repository.listTransactions(context.applicationId, 21)).rejects.toBe(error)
        expect(database.transaction.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: { applicationId: context.applicationId },
                    take: 21,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                },
            ],
        ])
    })
})

describe('PrismaPaymentRepository.markUnknown', () => {
    it.each([0, 1])(
        'changes only nonfinal payment statuses without collateral writes when %i rows match',
        async (count) => {
            const { repository, database, transaction } = givenPaymentRepository()
            database.payment.updateMany.mockResolvedValueOnce({ count })

            await expect(repository.markUnknown(paymentId)).resolves.toBeUndefined()
            expect(database.payment.updateMany.mock.calls).toStrictEqual([
                [
                    {
                        where: { id: paymentId, status: { in: ['created', 'pending', 'unknown'] } },
                        data: { status: 'unknown' },
                    },
                ],
            ])
            expectNoPaymentWrites(transaction)
        },
    )

    it('preserves an unknown-status persistence failure', async () => {
        const { repository, database } = givenPaymentRepository()
        const error = new Error('Status update failed')
        database.payment.updateMany.mockRejectedValueOnce(error)

        await expect(repository.markUnknown(paymentId)).rejects.toBe(error)
        expect(database.payment.updateMany.mock.calls).toStrictEqual([
            [
                {
                    where: { id: paymentId, status: { in: ['created', 'pending', 'unknown'] } },
                    data: { status: 'unknown' },
                },
            ],
        ])
    })
})
