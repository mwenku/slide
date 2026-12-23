import { ServiceUnavailableError } from '@slide/core'
import type { AirtelClientParams } from '../../../src/clients/airtel/airtelClient'
import { expectAdminError } from '../admin/givenAdmin'
import {
    givenAirtelClient,
    givenAirtelHeaders,
    givenAirtelPaymentInput,
    givenAirtelPayoutConfiguration,
    givenAirtelResponse,
    givenAirtelTokenRequest,
    givenDecryptedAirtelValue,
} from './givenAirtelClient'
import { expectOperatorTokenError, givenOperatorTokenResponse } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

describe('Airtel Zambia configuration', () => {
    it.each([
        { environment: 'sandbox', baseUrl: 'https://openapiuat.airtel.co.zm', sandbox: true },
        { environment: 'production', baseUrl: 'https://openapi.airtel.co.zm', sandbox: false },
    ])(
        'authenticates the $environment endpoint using string token expiry',
        async ({ environment, baseUrl, sandbox }) => {
            const { client, dependencies } = givenAirtelClient({ environment })
            dependencies.fetch.mockResolvedValueOnce(
                givenOperatorTokenResponse({ token_type: 'bearer', expires_in: '3600' }),
            )

            await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
            expect(client.sandbox).toBe(sandbox)
            expect(client.isConfigured('collection')).toBe(true)
            expect(client.isConfigured('payout')).toBe(false)
            expect(dependencies.fetch.mock.calls).toStrictEqual([givenAirtelTokenRequest(baseUrl)])
        },
    )

    it.each<Partial<AirtelClientParams>>([
        { environment: undefined },
        { environment: 'stage' },
        { environment: 'prod' },
        { clientId: '' },
        { clientSecret: '' },
        { baseUrl: 'http://example.com' },
        { baseUrl: 'https://user:secret@example.com' },
        { baseUrl: 'https://example.com/path' },
        { baseUrl: 'https://example.com?secret=value' },
        { baseUrl: 'invalid' },
    ])('does not enable payments with invalid settings %j', (configuration) => {
        const { client, dependencies } = givenAirtelClient(configuration)

        expect(client.isConfigured('collection')).toBe(false)
        expect(client.isConfigured('payout')).toBe(false)
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })

    it('uses an explicitly configured base URL for authentication', async () => {
        const { client, dependencies } = givenAirtelClient({ baseUrl: 'https://airtel.example.test/' })
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch.mock.calls).toStrictEqual([givenAirtelTokenRequest('https://airtel.example.test')])
    })

    it('requires explicit payout business settings and an RSA PIN key', () => {
        const { client } = givenAirtelClient(givenAirtelPayoutConfiguration())

        expect(client.isConfigured('collection')).toBe(true)
        expect(client.isConfigured('payout')).toBe(true)
        expect(client.isConfigured()).toBe(true)
    })

    it.each<Partial<AirtelClientParams>>([
        { pin: undefined },
        { pin: '123' },
        { pin: '12345' },
        { pin: '12a4' },
        { pinPublicKey: undefined },
        { pinPublicKey: 'invalid' },
        { payoutWalletType: undefined },
        { payoutWalletType: '' },
        { payoutTransactionType: undefined },
        { payoutTransactionType: '' },
    ])('keeps payouts disabled for incomplete settings %j', (changes) => {
        const { client, dependencies } = givenAirtelClient({ ...givenAirtelPayoutConfiguration(), ...changes })

        expect(client.isConfigured('payout')).toBe(false)
        expect(client.isConfigured('collection')).toBe(true)
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })
})

describe('Airtel collection submission', () => {
    it('submits numeric kwacha, a national phone number and the stable payment ID', async () => {
        const { client, dependencies } = givenAirtelClient()
        const input = givenAirtelPaymentInput()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse({ status: 'SUCCESS' }))

        await expect(client.submitPayment('collection', input)).resolves.toBeUndefined()
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenAirtelTokenRequest(),
            [
                'https://openapiuat.airtel.co.zm/merchant/v1/payments/',
                {
                    method: 'POST',
                    headers: { ...givenAirtelHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        reference: 'order-123',
                        subscriber: { country: 'ZM', currency: 'ZMW', msisdn: '977123456' },
                        transaction: { amount: 1.25, country: 'ZM', currency: 'ZMW', id: input.paymentId },
                    }),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it.each([
        { transaction: { id: '00000000-0000-4000-8000-000000000004' }, status: {} },
        { transaction: {}, status: { success: false } },
        { transaction: {}, status: { code: '500' } },
        { transaction: { status: 'UNKNOWN' }, status: {} },
    ])('rejects an inconsistent acceptance response %j', async ({ transaction, status }) => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse(transaction, status))

        await expectOperatorTokenError(
            client.submitPayment('collection', givenAirtelPaymentInput()),
            'airtel payment request failed',
        )
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('rejects an amount that cannot survive numeric JSON serialization before fetching', async () => {
        const { client, dependencies } = givenAirtelClient()

        await expectOperatorTokenError(
            client.submitPayment('collection', givenAirtelPaymentInput({ amount: Number.MAX_SAFE_INTEGER })),
            'airtel payment amount is invalid',
        )
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })
})

describe('Airtel payout submission', () => {
    it('encrypts the PIN and uses only configured payout business values', async () => {
        const { client, dependencies } = givenAirtelClient(givenAirtelPayoutConfiguration())
        const input = givenAirtelPaymentInput()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse({ status: 'TS' }))

        await expect(client.submitPayment('payout', input)).resolves.toBeUndefined()
        const body = JSON.parse(dependencies.fetch.mock.calls[1][1]!.body as string)
        expect(givenDecryptedAirtelValue(body.pin)).toBe('1234')
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenAirtelTokenRequest(),
            [
                'https://openapiuat.airtel.co.zm/standard/v3/disbursements',
                {
                    method: 'POST',
                    headers: { ...givenAirtelHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        payee: { msisdn: '977123456', wallet_type: 'fixture-wallet' },
                        reference: 'order-123',
                        pin: body.pin,
                        transaction: { amount: 1.25, id: input.paymentId, type: 'fixture-transaction-type' },
                    }),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it('rejects unconfigured payouts before authentication or submission', async () => {
        const { client, dependencies } = givenAirtelClient()

        await expectAdminError(
            client.submitPayment('payout', givenAirtelPaymentInput()),
            new ServiceUnavailableError('airtel payout provider is not configured'),
        )
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })
})
