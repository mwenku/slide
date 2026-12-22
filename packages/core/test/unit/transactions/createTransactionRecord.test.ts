import type { PaymentRecord } from '../../../src/entities/Payment'
import { createTransactionRecord } from '../../../src/entities/Transaction'
import { givenPayment, paymentTypes } from '../payments/givenPayment'
import { givenStoredTransaction } from './givenTransaction'

describe.each(paymentTypes)('createTransactionRecord %s', (type) => {
    it.each<Partial<PaymentRecord>>([
        {},
        {
            partnerId: '10000000-0000-4000-8000-000000000002',
            applicationId: '20000000-0000-4000-8000-000000000002',
            id: '30000000-0000-4000-8000-000000000004',
            amount: Number.MAX_SAFE_INTEGER,
            reference: 'Invoice 456',
            operator: 'mtn',
        },
    ])('maps only transaction fields for %j without changing the payment', (input) => {
        const payment = Object.freeze(
            givenPayment({
                type,
                status: 'successful',
                providerReference: 'provider-reference',
                sandbox: true,
                updatedAt: new Date('2026-12-21T00:00:00.000Z'),
                ...input,
            }),
        )
        const expectedPayment = {
            ...payment,
            createdAt: new Date(payment.createdAt),
            updatedAt: new Date(payment.updatedAt),
        }
        const startedAt = Date.now()

        const transaction = createTransactionRecord(payment)

        const finishedAt = Date.now()
        expect(transaction).toStrictEqual(givenStoredTransaction(payment))
        expect(transaction.id).not.toBe(payment.id)
        expect(transaction.createdAt).not.toBe(payment.createdAt)
        expect(transaction.createdAt.getTime()).toBeGreaterThanOrEqual(startedAt)
        expect(transaction.createdAt.getTime()).toBeLessThanOrEqual(finishedAt)
        expect(payment).toStrictEqual(expectedPayment)
    })
})

it('allocates a fresh transaction identifier and date for each record', () => {
    const payment = givenPayment()

    const firstTransaction = createTransactionRecord(payment)
    const secondTransaction = createTransactionRecord(payment)

    expect(firstTransaction).toStrictEqual(givenStoredTransaction(payment))
    expect(secondTransaction).toStrictEqual(givenStoredTransaction(payment))
    expect(firstTransaction.id).not.toBe(secondTransaction.id)
    expect(firstTransaction.createdAt).not.toBe(secondTransaction.createdAt)
})

it('preserves the transaction snapshot when the payment changes', () => {
    const payment = givenPayment()
    const transaction = createTransactionRecord(payment)
    const expectedTransaction = { ...transaction }

    Object.assign(
        payment,
        givenPayment({
            id: '30000000-0000-4000-8000-000000000004',
            partnerId: '10000000-0000-4000-8000-000000000002',
            applicationId: '20000000-0000-4000-8000-000000000002',
            type: 'payout',
            amount: 1,
            reference: 'Changed reference',
            operator: 'mtn',
            createdAt: new Date('2026-12-22T00:00:00.000Z'),
        }),
    )

    expect(transaction).toStrictEqual(expectedTransaction)
    expect(transaction).toStrictEqual(givenStoredTransaction(givenPayment()))
})
