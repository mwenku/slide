import type { PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { MtnClient, type MtnClientParams, type MtnPaymentInput } from '../../../src/clients/mtn/mtnClient'
import { expectPaymentHttpError } from '../payments/givenPaymentHttp'
import { givenMtnClient, givenMtnClientParams, givenMtnTokenResponse } from './givenMtnClient'

function givenMtnCallbackPayment(): MtnPaymentInput {
    return {
        referenceId: '00000000-0000-4000-8000-000000000001',
        externalId: '00000000-0000-4000-8000-000000000001',
        amount: '1.25',
        currency: 'EUR',
        phoneNumber: '260961234567',
    }
}

describe('MTN payment configuration', () => {
    it.each(['sandbox', 'production'])('recognizes complete %s configuration without network calls', (environment) => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ environment }))

        expect(client.isConfigured()).toBe(true)
        expect(client.isConfigured('collection')).toBe(true)
        expect(client.isConfigured('payout')).toBe(true)
        expect(client.sandbox).toBe(environment === 'sandbox')
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each<Partial<MtnClientParams>>([
        { environment: '' },
        { environment: 'live' },
        { collection: undefined },
        { payout: undefined },
        { collection: { userId: '', credential: 'fixture', subscriptionKey: 'fixture' } },
        { payout: { userId: 'fixture', credential: '', subscriptionKey: 'fixture' } },
        { collection: { userId: 'fixture', credential: 'fixture', subscriptionKey: '' } },
        { callbackUrl: 'http://callbacks.example.test/mtn' },
        { callbackUrl: 'https://user:password@callbacks.example.test/mtn' },
        { callbackUrl: 'https://callbacks.example.test/mtn#fragment' },
        { callbackUrl: 'https://callbacks.example.test/mtn\n' },
        { callbackUrl: 'https://callbacks.example.test/mtn', callbackHost: 'different.example.test' },
    ])('rejects incomplete or invalid configuration case %# without network calls', (changes) => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams(changes))

        expect(client.isConfigured()).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each<PaymentType>(['collection', 'payout'])('checks only requested %s credentials', (type) => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ [otherType]: undefined }))

        expect(client.isConfigured(type)).toBe(true)
        expect(client.isConfigured(otherType)).toBe(false)
        expect(client.isConfigured()).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([
        { environment: 'sandbox', currency: 'ZMW' },
        { environment: 'production', currency: 'EUR' },
    ])('rejects $currency with $environment before fetching', async ({ environment, currency }) => {
        const { client, fetch } = givenMtnClient(givenMtnClientParams({ environment }))

        await expectPaymentHttpError(
            client.submitPayment('collection', { ...givenMtnCallbackPayment(), currency }),
            new ServiceUnavailableError('mtn payment currency does not match environment'),
        )

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each(['http://callbacks.example.test/mtn', 'https://different.example.test/mtn'])(
        'rejects invalid callback destination %s before fetching',
        async (callbackUrl) => {
            const { client, fetch } = givenMtnClient(
                givenMtnClientParams({ callbackUrl, callbackHost: 'callbacks.example.test' }),
            )

            await expectPaymentHttpError(
                client.submitPayment('collection', givenMtnCallbackPayment()),
                new ServiceUnavailableError('mtn callback URL is not configured'),
            )

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it.each<PaymentType>(['collection', 'payout'])('sends callback URL only on %s payment POST', async (type) => {
        const callbackUrl = 'https://callbacks.example.test/mtn'
        const { client, fetch } = givenMtnClient(
            givenMtnClientParams({ callbackUrl, callbackHost: 'CALLBACKS.EXAMPLE.TEST' }),
        )
        const input = givenMtnCallbackPayment()
        const path = type === 'collection' ? '/collection/v1_0/requesttopay' : '/disbursement/v1_0/transfer'
        const product = type === 'collection' ? 'collection' : 'disbursement'
        const party = type === 'collection' ? 'payer' : 'payee'
        const subscriptionKey = `${type}-subscription-key`
        const headers = {
            Accept: 'application/json',
            Authorization: 'Bearer access-token',
            'Ocp-Apim-Subscription-Key': subscriptionKey,
            'X-Target-Environment': 'sandbox',
        }
        fetch
            .mockResolvedValueOnce(givenMtnTokenResponse())
            .mockResolvedValueOnce(new Response(null, { status: 202 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'PENDING' })))

        expect(client.isConfigured(type)).toBe(true)
        await expect(client.submitPayment(type, input)).resolves.toBeUndefined()
        await expect(client.getPaymentStatus(type, input.referenceId)).resolves.toStrictEqual({ status: 'PENDING' })

        expect(fetch.mock.calls).toStrictEqual([
            [
                `https://sandbox.momodeveloper.mtn.com/${product}/token/`,
                {
                    method: 'POST',
                    headers: {
                        ...headers,
                        Authorization: type === 'collection' ? 'Basic dXNlcjpwYXNzd29yZA==' : 'Basic YWRtaW46c2VjcmV0',
                    },
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
            [
                `https://sandbox.momodeveloper.mtn.com${path}`,
                {
                    method: 'POST',
                    headers: {
                        ...headers,
                        'Content-Type': 'application/json',
                        'X-Reference-Id': input.referenceId,
                        'X-Callback-Url': callbackUrl,
                    },
                    body: JSON.stringify({
                        amount: input.amount,
                        currency: input.currency,
                        externalId: input.externalId,
                        [party]: { partyIdType: 'MSISDN', partyId: input.phoneNumber },
                        payerMessage: input.externalId,
                        payeeNote: input.externalId,
                    }),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
            [
                `https://sandbox.momodeveloper.mtn.com${path}/${input.referenceId}`,
                { method: 'GET', headers, redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal) },
            ],
        ])
    })

    it('loads the callback URL from environment configuration', async () => {
        const originalEnvironment = process.env
        process.env = {
            MTN_ENVIRONMENT: 'sandbox',
            MTN_API_USER_ID: 'user',
            MTN_API_USER_API_KEY: 'password',
            MTN_API_COLLECTIONS_SUBSCRIPTION_KEY: 'collection-subscription-key',
            MTN_CALLBACK_URL: 'http://callbacks.example.test/mtn',
        }
        const fetch = jest.fn()
        try {
            const client = new MtnClient(undefined, { fetch, now: Date.now })

            expect(client.isConfigured('collection')).toBe(false)
            await expectPaymentHttpError(
                client.submitPayment('collection', givenMtnCallbackPayment()),
                new ServiceUnavailableError('mtn callback URL is not configured'),
            )
            expect(fetch.mock.calls).toStrictEqual([])
        } finally {
            process.env = originalEnvironment
        }
    })
})
