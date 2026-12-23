import type { Payment } from '@prisma/client'
import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import {
    expectAirtelProviderError,
    givenAirtelCallback,
    givenAirtelCanonicalStatus,
    givenAirtelPaymentProvider,
    givenAirtelProviderRequest,
    givenAirtelStoredPayment,
} from './givenAirtelPaymentProvider'

describe.each(['collection', 'payout'] as const)('Airtel %s provider', (type) => {
    const method = type === 'collection' ? 'collect' : 'payout'

    it('prepares authentication without submitting until the prepared operation is invoked', async () => {
        const { provider, client } = givenAirtelPaymentProvider()
        const request = givenAirtelProviderRequest()
        client.submitPayment.mockResolvedValueOnce(undefined)

        const submit = await provider.prepareSubmission(request, type)

        expect(client.preparePayment.mock.calls).toStrictEqual([
            [
                type,
                {
                    paymentId: request.paymentId,
                    reference: request.reference,
                    amount: request.amount,
                    phoneNumber: request.phoneNumber,
                },
            ],
        ])
        expect(client.submitPayment.mock.calls).toStrictEqual([])
        await expect(submit()).resolves.toStrictEqual({ reference: request.paymentId, status: 'pending' })
        expect(client.submitPayment.mock.calls).toStrictEqual(client.preparePayment.mock.calls)
    })

    it('preserves a preparation failure before any financial submission', async () => {
        const { provider, client } = givenAirtelPaymentProvider()
        const error = new ServiceUnavailableError('airtel authentication failed')
        client.preparePayment.mockRejectedValueOnce(error)

        await expect(provider.prepareSubmission(givenAirtelProviderRequest(), type)).rejects.toBe(error)

        expect(client.submitPayment.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it('submits internal ngwee instructions and keeps accepted payments pending', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        const request = givenAirtelProviderRequest({ amount: 125 })
        client.submitPayment.mockResolvedValueOnce(undefined)

        await expect(provider[method](request)).resolves.toStrictEqual({
            reference: request.paymentId,
            status: 'pending',
        })
        expect(client.submitPayment.mock.calls).toStrictEqual([
            [
                type,
                {
                    paymentId: request.paymentId,
                    reference: 'order-123',
                    amount: 125,
                    phoneNumber: '+260977123456',
                },
            ],
        ])
        expect(provider.pollIntervalMs).toBe(180000)
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
        expect(payment.findFirst).not.toHaveBeenCalled()
    })

    it('rejects another operator before submission', async () => {
        const { provider, client } = givenAirtelPaymentProvider()

        await expectAirtelProviderError(
            provider[method](givenAirtelProviderRequest({ operator: 'mtn' })),
            new ConflictError('airtel payment operator does not match'),
        )
        expect(client.submitPayment).not.toHaveBeenCalled()
    })

    it('rejects a precision-losing amount before submission', async () => {
        const { provider, client } = givenAirtelPaymentProvider()

        await expectAirtelProviderError(
            provider[method](givenAirtelProviderRequest({ amount: Number.MAX_SAFE_INTEGER })),
            new ServiceUnavailableError('airtel payment amount is invalid'),
        )
        expect(client.submitPayment).not.toHaveBeenCalled()
    })

    it('preserves an uncertain submission failure without a terminal result', async () => {
        const { provider, client } = givenAirtelPaymentProvider()
        const error = new ServiceUnavailableError('airtel payment request failed')
        client.submitPayment.mockRejectedValueOnce(error)

        await expectAirtelProviderError(provider[method](givenAirtelProviderRequest()), error)
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })

    it.each([
        { canonical: 'TS', status: 'successful' },
        { canonical: 'TF', status: 'failed' },
        { canonical: 'TE', status: 'failed' },
        { canonical: 'TA', status: 'unknown' },
        { canonical: 'TIP', status: 'pending' },
    ] as const)('maps canonical $canonical for a known payment', async ({ canonical, status }) => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        const stored = givenAirtelStoredPayment({ type })
        payment.findFirst.mockResolvedValueOnce(stored)
        client.getPaymentStatus.mockResolvedValueOnce(givenAirtelCanonicalStatus({ status: canonical }))

        await expect(provider.getStatus(stored.id, type)).resolves.toStrictEqual({ reference: stored.id, status })
        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: stored.id, operator: 'airtel', type } }]])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, stored.id]])
    })

    it('checks callback status canonically and ignores posted status, amounts and hashes', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        const stored = givenAirtelStoredPayment({ type })
        payment.findFirst.mockResolvedValueOnce(stored)
        client.getPaymentStatus.mockResolvedValueOnce(givenAirtelCanonicalStatus({ status: 'TF' }))
        const callback = givenAirtelCallback({
            transaction: { id: stored.id, status_code: 'TS', airtel_money_id: 'forged-provider-id', amount: 99999 },
            hash: 'forged-hash',
        })

        await expect(provider.parseNotification(callback, { authorization: 'forged' }, type)).resolves.toStrictEqual({
            paymentId: stored.id,
            operator: 'airtel',
            reference: stored.id,
            amount: 1500,
            currency: 'ZMW',
            status: 'failed',
        })
        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: stored.id, operator: 'airtel', type } }]])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, stored.id]])
    })

    it('rejects a callback from the wrong product before canonical enquiries', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        const paymentId = givenAirtelProviderRequest().paymentId
        payment.findFirst.mockResolvedValueOnce(null)

        await expectAirtelProviderError(
            provider.parseNotification(givenAirtelCallback(), {}, type),
            new NotFoundError(),
        )
        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: paymentId, operator: 'airtel', type } }]])
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })
})

describe('Airtel known payment validation', () => {
    it.each([true, false])('uses sandbox=%p from the client', async (sandbox) => {
        const { provider, client, payment } = givenAirtelPaymentProvider(sandbox)
        const stored = givenAirtelStoredPayment({ sandbox, type: 'payout' })
        payment.findFirst.mockResolvedValueOnce(stored)
        client.getPaymentStatus.mockResolvedValueOnce(givenAirtelCanonicalStatus())

        await expect(provider.getStatus(stored.id)).resolves.toStrictEqual({
            reference: stored.id,
            status: 'successful',
        })
        expect(provider.sandbox).toBe(sandbox)
        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: stored.id, operator: 'airtel' } }]])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([['payout', stored.id]])
    })

    it.each<Partial<Payment>>([
        { sandbox: false },
        { currency: 'USD' },
        { amount: 0n },
        { amount: 9007199254740992n },
        { providerReference: '00000000-0000-4000-8000-000000000004' },
    ])('rejects stored instruction mismatch %j', async (changes) => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(givenAirtelStoredPayment(changes))

        await expectAirtelProviderError(
            provider.getStatus(givenAirtelProviderRequest().paymentId),
            new ServiceUnavailableError('airtel payment does not match environment'),
        )
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })

    it('rejects a status for a different transaction', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(givenAirtelStoredPayment())
        client.getPaymentStatus.mockResolvedValueOnce(
            givenAirtelCanonicalStatus({ id: '00000000-0000-4000-8000-000000000004' }),
        )

        await expectAirtelProviderError(
            provider.getStatus(givenAirtelProviderRequest().paymentId),
            new ConflictError('airtel payment status does not match payment'),
        )
    })

    it('rejects an unknown payment before canonical enquiries', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(null)

        await expectAirtelProviderError(provider.getStatus(givenAirtelProviderRequest().paymentId), new NotFoundError())
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })

    it('rejects malformed callback JSON before database reads', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()

        await expectAirtelProviderError(
            provider.parseNotification(Buffer.from('{'), {}),
            new ValidationError({ body: ['Invalid Airtel callback'] }),
        )
        expect(payment.findFirst).not.toHaveBeenCalled()
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })

    it('rejects malformed callback transaction IDs before database reads', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()

        await expectAirtelProviderError(
            provider.parseNotification(givenAirtelCallback({ transaction: { id: 'invalid' } }), {}),
            new ValidationError({ 'transaction.id': ['Invalid UUID'] }),
        )
        expect(payment.findFirst).not.toHaveBeenCalled()
        expect(client.getPaymentStatus).not.toHaveBeenCalled()
    })

    it('keeps failed canonical enquiries unresolved despite a successful callback', async () => {
        const { provider, client, payment } = givenAirtelPaymentProvider()
        const stored = givenAirtelStoredPayment()
        payment.findFirst.mockResolvedValueOnce(stored)
        client.getPaymentStatus.mockRejectedValueOnce(
            new ServiceUnavailableError('airtel payment status request failed'),
        )

        await expectAirtelProviderError(
            provider.parseNotification(givenAirtelCallback({ transaction: { id: stored.id, status_code: 'TS' } }), {}),
            new ServiceUnavailableError('airtel payment status request failed'),
        )
    })
})
