import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { Buffer } from 'node:buffer'
import {
    expectMtnProviderError,
    givenMtnCallback,
    givenMtnCanonicalStatus,
    givenMtnPaymentProvider,
    givenMtnProviderRequest,
    givenMtnStoredPayment,
} from './givenMtnPaymentProvider'

describe('MTN callback reconciliation', () => {
    it.each(['collection', 'payout'] as const)('authenticates canonical %s status from stored type', async (type) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const storedPayment = givenMtnStoredPayment({ type })
        payment.findFirst.mockResolvedValueOnce(storedPayment)
        client.getPaymentStatus.mockResolvedValueOnce(givenMtnCanonicalStatus())

        await expect(provider.parseNotification(givenMtnCallback(), {})).resolves.toStrictEqual({
            paymentId: storedPayment.id,
            operator: 'mtn',
            reference: storedPayment.id,
            amount: 1500,
            currency: 'ZMW',
            status: 'successful',
        })

        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: storedPayment.id, operator: 'mtn' } }]])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, storedPayment.id]])
        expect(client.submitPayment.mock.calls).toStrictEqual([])
    })

    it.each([
        { canonical: 'PENDING', status: 'pending' },
        { canonical: 'FAILED', status: 'failed' },
    ] as const)('uses canonical $canonical despite forged successful callback', async ({ canonical, status }) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
        client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), status: canonical })

        const callback = givenMtnCallback({
            externalId: request.paymentId,
            status: 'SUCCESSFUL',
            amount: '999999.99',
            currency: 'USD',
        })

        await expect(provider.parseNotification(callback, { authorization: 'forged' })).resolves.toStrictEqual({
            paymentId: request.paymentId,
            operator: 'mtn',
            reference: request.paymentId,
            amount: 1500,
            currency: 'ZMW',
            status,
        })

        expect(client.getPaymentStatus.mock.calls).toStrictEqual([['collection', request.paymentId]])
    })

    it('allows a pending status without terminal money fields', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
        client.getPaymentStatus.mockResolvedValueOnce({ status: 'PENDING' })

        await expect(provider.parseNotification(givenMtnCallback(), {})).resolves.toStrictEqual({
            paymentId: request.paymentId,
            operator: 'mtn',
            reference: request.paymentId,
            amount: 1500,
            currency: 'ZMW',
            status: 'pending',
        })
    })

    it('rejects malformed callback JSON before reading any payment', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()

        await expectMtnProviderError(
            provider.parseNotification(Buffer.from('{'), {}),
            new ValidationError({ body: ['Invalid MTN callback'] }),
        )

        expect(payment.findFirst.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it.each([
        { body: {}, message: 'Invalid input: expected string, received undefined' },
        { body: { externalId: 'invalid' }, message: 'Invalid UUID' },
        { body: { externalId: 123 }, message: 'Invalid input: expected string, received number' },
    ])('rejects invalid callback external ID case %#', async ({ body, message }) => {
        const { provider, client, payment } = givenMtnPaymentProvider()

        await expectMtnProviderError(
            provider.parseNotification(givenMtnCallback(body), {}),
            new ValidationError({ externalId: [message] }),
        )

        expect(payment.findFirst.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it.each(['collection', 'payout'] as const)('checks the expected callback %s product', async (type) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        payment.findFirst.mockResolvedValueOnce(null)

        await expectMtnProviderError(provider.parseNotification(givenMtnCallback(), {}, type), new NotFoundError())

        expect(payment.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: request.paymentId, operator: 'mtn', type } }],
        ])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it('rejects an unknown payment before an authenticated status request', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(null)

        await expectMtnProviderError(provider.parseNotification(givenMtnCallback(), {}), new NotFoundError())

        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it('preserves unavailable canonical status without trusting the callback', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
        client.getPaymentStatus.mockRejectedValueOnce(new ServiceUnavailableError('mtn payment status request failed'))
        const callback = givenMtnCallback({ externalId: givenMtnProviderRequest().paymentId, status: 'SUCCESSFUL' })

        await expectMtnProviderError(
            provider.parseNotification(callback, {}),
            new ServiceUnavailableError('mtn payment status request failed'),
        )

        expect(client.submitPayment.mock.calls).toStrictEqual([])
    })

    it('rejects a canonical terminal amount mismatch', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
        client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), amount: '15.01' })

        await expectMtnProviderError(
            provider.parseNotification(givenMtnCallback(), {}),
            new ConflictError('mtn payment status does not match payment'),
        )

        expect(client.submitPayment.mock.calls).toStrictEqual([])
    })
})
