import { ConflictError, ServiceUnavailableError, ValidationError } from '@slide/core'
import {
    expectMtnProviderError,
    givenMtnCanonicalStatus,
    givenMtnPaymentProvider,
    givenMtnProviderRequest,
    givenMtnStoredPayment,
} from './givenMtnPaymentProvider'

describe.each(['collection', 'payout'] as const)('MTN %s submission', (type) => {
    const method = type === 'collection' ? 'collect' : 'payout'

    it('prepares authentication without submitting until the prepared operation is invoked', async () => {
        const { provider, client } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        client.submitPayment.mockResolvedValueOnce(undefined)

        const submit = await provider.prepareSubmission(request, type)

        expect(client.preparePayment.mock.calls).toStrictEqual([
            [
                type,
                {
                    referenceId: request.paymentId,
                    externalId: request.paymentId,
                    amount: '15.00',
                    currency: 'EUR',
                    phoneNumber: '260977123456',
                },
            ],
        ])
        expect(client.submitPayment.mock.calls).toStrictEqual([])
        await expect(submit()).resolves.toStrictEqual({ reference: request.paymentId, status: 'pending' })
        expect(client.submitPayment.mock.calls).toStrictEqual(client.preparePayment.mock.calls)
    })

    it('preserves a preparation failure before any financial submission', async () => {
        const { provider, client } = givenMtnPaymentProvider()
        const error = new ServiceUnavailableError('mtn authentication failed')
        client.preparePayment.mockRejectedValueOnce(error)

        await expect(provider.prepareSubmission(givenMtnProviderRequest(), type)).rejects.toBe(error)

        expect(client.submitPayment.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it.each([
        { sandbox: true, currency: 'EUR' },
        { sandbox: false, currency: 'ZMW' },
    ])('submits exact stable references with sandbox=$sandbox', async ({ sandbox, currency }) => {
        const { provider, client, payment } = givenMtnPaymentProvider(sandbox)
        const request = givenMtnProviderRequest({ amount: 125 })
        client.submitPayment.mockResolvedValueOnce(undefined)

        await expect(provider[method](request)).resolves.toStrictEqual({
            reference: request.paymentId,
            status: 'pending',
        })

        expect(provider.sandbox).toBe(sandbox)
        expect(client.submitPayment.mock.calls).toStrictEqual([
            [
                type,
                {
                    referenceId: request.paymentId,
                    externalId: request.paymentId,
                    amount: '1.25',
                    currency,
                    phoneNumber: '260977123456',
                },
            ],
        ])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
        expect(payment.findFirst.mock.calls).toStrictEqual([])
    })

    it('rejects a different operator without submitting', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()

        await expectMtnProviderError(
            provider[method](givenMtnProviderRequest({ operator: 'airtel' })),
            new ConflictError('mtn payment operator does not match'),
        )

        expect(client.submitPayment.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
        expect(payment.findFirst.mock.calls).toStrictEqual([])
    })

    it('rejects fractional ngwee without submitting', async () => {
        const { provider, client } = givenMtnPaymentProvider()

        await expectMtnProviderError(
            provider[method](givenMtnProviderRequest({ amount: 1.25 })),
            new ValidationError({ amount: ['Invalid input: expected int, received number'] }),
        )

        expect(client.submitPayment.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it('reconciles a duplicate UUID through its original operation without resubmitting', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        client.submitPayment.mockRejectedValueOnce(new ConflictError('MTN payment reference already exists'))
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment({ type }))
        client.getPaymentStatus.mockResolvedValueOnce(givenMtnCanonicalStatus())

        await expect(provider[method](request)).resolves.toStrictEqual({
            reference: request.paymentId,
            status: 'successful',
        })

        expect(client.submitPayment).toHaveBeenCalledTimes(1)
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, request.paymentId]])
        expect(payment.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: request.paymentId, operator: 'mtn', type } }],
        ])
    })

    it('preserves an ambiguous submission failure without retrying', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        client.submitPayment.mockRejectedValueOnce(new ServiceUnavailableError('mtn payment request failed'))

        await expectMtnProviderError(
            provider[method](givenMtnProviderRequest()),
            new ServiceUnavailableError('mtn payment request failed'),
        )

        expect(client.submitPayment).toHaveBeenCalledTimes(1)
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
        expect(payment.findFirst.mock.calls).toStrictEqual([])
    })

    it('preserves an unavailable duplicate status without resubmitting', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        client.submitPayment.mockRejectedValueOnce(new ConflictError('MTN payment reference already exists'))
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment({ type }))
        client.getPaymentStatus.mockRejectedValueOnce(new ServiceUnavailableError('mtn payment status request failed'))

        await expectMtnProviderError(
            provider[method](givenMtnProviderRequest()),
            new ServiceUnavailableError('mtn payment status request failed'),
        )

        expect(client.submitPayment).toHaveBeenCalledTimes(1)
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, givenMtnProviderRequest().paymentId]])
    })
})
