import type { Operator } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { AirtelPaymentProvider } from '../../../src/clients/airtel/airtelPaymentProvider'
import { MtnPaymentProvider } from '../../../src/clients/mtn/mtnPaymentProvider'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { postCollection } from '../../../src/handlers/payments/postCollection'
import { postPayout } from '../../../src/handlers/payments/postPayout'
import { givenDatabase } from '../givenDatabase'
import { givenAirtelClient, givenAirtelPayoutConfiguration } from '../operatorAuthentication/givenAirtelClient'
import { givenMtnClient, givenMtnClientParams, givenMtnTokenResponse } from '../operatorAuthentication/givenMtnClient'
import { givenMtnProviderRequest } from './givenMtnPaymentProvider'
import {
    expectPaymentHttpError,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpContext,
    givenPaymentHttpInput,
    givenPaymentHttpRepository,
} from './givenPaymentHttp'

function expectPaymentProviderUnavailable(providers: PaymentProviders, operator: Operator) {
    try {
        providers.get(operator)
    } catch (error) {
        expect(error).toBeInstanceOf(ServiceUnavailableError)
        const unavailableError = error as ServiceUnavailableError
        expect({ ...unavailableError, message: unavailableError.message }).toStrictEqual({
            statusCode: 503,
            message: `${operator} provider is not configured`,
        })
        return
    }
    throw new Error('Expected disabled payment provider')
}

describe('PaymentProviders', () => {
    it.each(['collection', 'payout'] as const)(
        'returns a configured Airtel %s provider without live requests',
        (type) => {
            const { client: mtnClient } = givenMtnClient()
            const { client, dependencies } = givenAirtelClient(givenAirtelPayoutConfiguration())
            const { database, payment } = givenDatabase()

            const provider = new PaymentProviders(mtnClient, database, client).get('airtel', type)

            expect(provider).toBeInstanceOf(AirtelPaymentProvider)
            expect(provider.sandbox).toBe(true)
            expect(dependencies.fetch.mock.calls).toStrictEqual([])
            expect(payment.findFirst.mock.calls).toStrictEqual([])
        },
    )

    it('keeps Airtel payout disabled when only collection is configured', () => {
        const { client: mtnClient } = givenMtnClient()
        const { client, dependencies } = givenAirtelClient()
        const { database } = givenDatabase()
        const providers = new PaymentProviders(mtnClient, database, client)

        expect(providers.get('airtel', 'collection')).toBeInstanceOf(AirtelPaymentProvider)
        expect(providers.get('airtel')).toBeInstanceOf(AirtelPaymentProvider)
        expect(() => providers.get('airtel', 'payout')).toThrow(
            new ServiceUnavailableError('airtel provider is not configured'),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('does not enable Airtel without its credentials', () => {
        const { client: mtnClient } = givenMtnClient()
        const { client, dependencies } = givenAirtelClient({ clientSecret: '' })
        const { database } = givenDatabase()

        expectPaymentProviderUnavailable(new PaymentProviders(mtnClient, database, client), 'airtel')
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })
    it.each(['collection', 'payout'] as const)('routes configured %s to MTN without live requests', async (type) => {
        const { client, fetch } = givenMtnClient()
        const { database } = givenDatabase()
        const provider = new PaymentProviders(client, database).get('mtn', type)
        const request = givenMtnProviderRequest({ amount: 125 })
        fetch.mockResolvedValueOnce(givenMtnTokenResponse()).mockResolvedValueOnce(new Response(null, { status: 202 }))

        await expect(
            type === 'collection' ? provider.collect(request) : provider.payout(request),
        ).resolves.toStrictEqual({
            reference: request.paymentId,
            status: 'pending',
        })

        expect(fetch).toHaveBeenCalledTimes(2)
        expect(fetch.mock.calls[1]).toStrictEqual([
            `https://sandbox.momodeveloper.mtn.com/${type === 'collection' ? 'collection/v1_0/requesttopay' : 'disbursement/v1_0/transfer'}`,
            {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    Authorization: 'Bearer access-token',
                    'Ocp-Apim-Subscription-Key': `${type}-subscription-key`,
                    'X-Target-Environment': 'sandbox',
                    'Content-Type': 'application/json',
                    'X-Reference-Id': request.paymentId,
                },
                body: JSON.stringify({
                    amount: '1.25',
                    currency: 'EUR',
                    externalId: request.paymentId,
                    [type === 'collection' ? 'payer' : 'payee']: { partyIdType: 'MSISDN', partyId: '260977123456' },
                    payerMessage: request.paymentId,
                    payeeNote: request.paymentId,
                }),
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ])
    })

    it.each(['collection', 'payout'] as const)('returns configured MTN provider for %s without calling MTN', (type) => {
        const { client, fetch } = givenMtnClient()
        const { database, payment } = givenDatabase()
        const providers = new PaymentProviders(client, database)

        const provider = providers.get('mtn', type)

        expect(provider).toBeInstanceOf(MtnPaymentProvider)
        expect(provider.sandbox).toBe(true)
        expect(fetch.mock.calls).toStrictEqual([])
        expect(payment.findFirst.mock.calls).toStrictEqual([])
    })

    it('returns a production MTN provider without marking records as sandbox', () => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ environment: 'production' }))
        const { database } = givenDatabase()

        expect(new PaymentProviders(client, database).get('mtn').sandbox).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('allows configured collection without enabling unconfigured payout', () => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ payout: undefined }))
        const { database } = givenDatabase()
        const providers = new PaymentProviders(client, database)

        expect(providers.get('mtn', 'collection')).toBeInstanceOf(MtnPaymentProvider)
        expect(() => providers.get('mtn', 'payout')).toThrow(
            new ServiceUnavailableError('mtn provider is not configured'),
        )
        expect(providers.get('mtn')).toBeInstanceOf(MtnPaymentProvider)
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('keeps Airtel unavailable when MTN credentials are configured', () => {
        const { client, fetch } = givenMtnClient()
        const { database } = givenDatabase()

        expectPaymentProviderUnavailable(new PaymentProviders(client, database), 'airtel')
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('rejects unconfigured MTN credentials with a database available', () => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ collection: undefined, payout: undefined }))
        const { database } = givenDatabase()

        expectPaymentProviderUnavailable(new PaymentProviders(client, database), 'mtn')
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each(['airtel', 'mtn'] as const)(
        'always rejects %s lookup with 503 without returning a simulator',
        (operator) => {
            const providers = new PaymentProviders()

            expectPaymentProviderUnavailable(providers, operator)
            expectPaymentProviderUnavailable(providers, operator)
        },
    )
})

describe.each([
    { name: 'postCollection', handler: postCollection, type: 'collection' },
    { name: 'postPayout', handler: postPayout, type: 'payout' },
] as const)('$name with disabled production providers', ({ handler, type }) => {
    it.each(['airtel', 'mtn'] as const)(
        'rejects new %s instructions before create can reserve collateral or write a payment',
        async (operator) => {
            const repository = givenPaymentHttpRepository()
            const context = givenPaymentHttpContext()
            repository.findByIdempotency.mockResolvedValueOnce(null)

            await expectPaymentHttpError(
                handler(
                    context,
                    givenPaymentHttpInput({ operator }),
                    'payment-key-123',
                    repository,
                    new PaymentProviders(),
                ),
                new ServiceUnavailableError(`${operator} provider is not configured`),
            )
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, 'payment-key-123']],
            })
        },
    )
})
