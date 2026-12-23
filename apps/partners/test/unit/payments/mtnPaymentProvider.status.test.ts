import type { Payment } from '@prisma/client'
import type { PaymentType } from '@slide/core'
import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import type { MtnPaymentStatus } from '../../../src/clients/mtn/mtnClient'
import {
    expectMtnProviderError,
    givenMtnCanonicalStatus,
    givenMtnPaymentProvider,
    givenMtnProviderRequest,
    givenMtnStoredPayment,
} from './givenMtnPaymentProvider'

describe('MTN payment status', () => {
    it.each([
        { type: 'collection', sandbox: true, currency: 'EUR' },
        { type: 'payout', sandbox: true, currency: 'EUR' },
        { type: 'collection', sandbox: false, currency: 'ZMW' },
        { type: 'payout', sandbox: false, currency: 'ZMW' },
    ] as const)('queries exact $type status with sandbox=$sandbox', async ({ type, sandbox, currency }) => {
        const { provider, client, payment } = givenMtnPaymentProvider(sandbox)
        const storedPayment = givenMtnStoredPayment({ type, sandbox })
        payment.findFirst.mockResolvedValueOnce(storedPayment)
        client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), currency })

        await expect(provider.getStatus(storedPayment.id, type)).resolves.toStrictEqual({
            reference: storedPayment.id,
            status: 'successful',
        })

        expect(payment.findFirst.mock.calls).toStrictEqual([
            [{ where: { id: storedPayment.id, operator: 'mtn', type } }],
        ])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, storedPayment.id]])
        expect(client.submitPayment.mock.calls).toStrictEqual([])
    })

    it.each(['collection', 'payout'] as const)('resolves stored %s type when omitted', async (type) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const storedPayment = givenMtnStoredPayment({ type })
        payment.findFirst.mockResolvedValueOnce(storedPayment)
        client.getPaymentStatus.mockResolvedValueOnce({ status: 'PENDING' })

        await expect(provider.getStatus(storedPayment.id)).resolves.toStrictEqual({
            reference: storedPayment.id,
            status: 'pending',
        })

        expect(payment.findFirst.mock.calls).toStrictEqual([[{ where: { id: storedPayment.id, operator: 'mtn' } }]])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([[type, storedPayment.id]])
    })

    it.each([
        { providerStatus: 'SUCCESSFUL', status: 'successful' },
        { providerStatus: 'FAILED', status: 'failed' },
        { providerStatus: 'PENDING', status: 'pending' },
    ] as const)('maps canonical $providerStatus status', async ({ providerStatus, status }) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        const request = givenMtnProviderRequest()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
        client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), status: providerStatus })

        await expect(provider.getStatus(request.paymentId)).resolves.toStrictEqual({
            reference: request.paymentId,
            status,
        })
    })

    it('rejects an invalid UUID before database or MTN calls', async () => {
        const { provider, client, payment } = givenMtnPaymentProvider()

        await expectMtnProviderError(
            provider.getStatus('invalid'),
            new ValidationError({ apiUserId: ['Invalid UUID'] }),
        )

        expect(payment.findFirst.mock.calls).toStrictEqual([])
        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    it.each<PaymentType | undefined>([undefined, 'collection', 'payout'])(
        'rejects unknown or wrong-product payment with type=%s before MTN calls',
        async (type) => {
            const { provider, client, payment } = givenMtnPaymentProvider()
            payment.findFirst.mockResolvedValueOnce(null)

            await expectMtnProviderError(
                provider.getStatus(givenMtnProviderRequest().paymentId, type),
                new NotFoundError(),
            )

            expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
            expect(client.submitPayment.mock.calls).toStrictEqual([])
        },
    )

    it.each<Partial<Payment>>([
        { sandbox: false },
        { currency: 'EUR' },
        { amount: 0n },
        { amount: 9007199254740992n },
        { providerReference: '00000000-0000-4000-8000-000000000004' },
    ])('rejects inconsistent stored instructions case %#', async (changes) => {
        const { provider, client, payment } = givenMtnPaymentProvider()
        payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment(changes))

        await expectMtnProviderError(
            provider.getStatus(givenMtnProviderRequest().paymentId),
            new ServiceUnavailableError('mtn payment does not match environment'),
        )

        expect(client.getPaymentStatus.mock.calls).toStrictEqual([])
    })

    describe.each(['SUCCESSFUL', 'FAILED', 'PENDING'] as const)('%s response', (status) => {
        it.each<Partial<MtnPaymentStatus>>([
            { externalId: '00000000-0000-4000-8000-000000000004' },
            { currency: 'ZMW' },
            { amount: '15.01' },
        ])('rejects mismatched canonical instructions case %#', async (changes) => {
            const { provider, client, payment } = givenMtnPaymentProvider()
            payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
            client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), status, ...changes })

            await expectMtnProviderError(
                provider.getStatus(givenMtnProviderRequest().paymentId),
                new ConflictError('mtn payment status does not match payment'),
            )
        })

        it.each(['1.234', '90071992547409.92', '1e2', '-15', '15\n'])(
            'rejects malformed canonical amount %j',
            async (amount) => {
                const { provider, client, payment } = givenMtnPaymentProvider()
                payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
                client.getPaymentStatus.mockResolvedValueOnce({ ...givenMtnCanonicalStatus(), status, amount })

                await expectMtnProviderError(
                    provider.getStatus(givenMtnProviderRequest().paymentId),
                    new ServiceUnavailableError('mtn payment amount is invalid'),
                )
            },
        )
    })

    describe.each(['SUCCESSFUL', 'FAILED'] as const)('%s terminal response', (status) => {
        it.each<'externalId' | 'currency' | 'amount'>(['externalId', 'currency', 'amount'])(
            'rejects missing canonical %s',
            async (field) => {
                const { provider, client, payment } = givenMtnPaymentProvider()
                payment.findFirst.mockResolvedValueOnce(givenMtnStoredPayment())
                client.getPaymentStatus.mockResolvedValueOnce({
                    ...givenMtnCanonicalStatus(),
                    status,
                    [field]: undefined,
                })

                await expectMtnProviderError(
                    provider.getStatus(givenMtnProviderRequest().paymentId),
                    new ConflictError('mtn payment status does not match payment'),
                )
            },
        )
    })
})
