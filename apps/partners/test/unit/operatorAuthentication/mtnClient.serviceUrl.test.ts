import type { PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { expectPaymentHttpError } from '../payments/givenPaymentHttp'
import { givenMtnClientParams, givenMtnTokenResponse } from './givenMtnClient'
import { givenMtnSandboxApiUserId, givenMtnSandboxApiUserRequest } from './givenMtnSandbox'
import {
    givenMtnServicePayment,
    givenMtnServicePaymentRequest,
    givenMtnServiceStatusRequest,
    givenMtnServiceTokenRequest,
    givenMtnServiceUrlClient,
} from './givenMtnServiceUrl'

const originalEnvironment = process.env

afterEach(() => {
    process.env = originalEnvironment
})

describe.each<PaymentType>(['collection', 'payout'])('MTN %s deployed service URL', (type) => {
    it.each([
        'https://partners.example.test',
        'https://partners.example.test/',
        'https://partners.example.test/v1/',
        'https://partners.example.test/nested/path',
    ])('uses the public callback for %s only on submission', async (serviceUrl) => {
        const { client, fetch } = givenMtnServiceUrlClient({ PARTNER_SERVICE_LIVE_URL: serviceUrl })
        fetch
            .mockResolvedValueOnce(givenMtnTokenResponse())
            .mockResolvedValueOnce(new Response(null, { status: 202 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'PENDING' })))

        expect(client.isConfigured(type)).toBe(true)
        await expect(client.submitPayment(type, givenMtnServicePayment())).resolves.toBeUndefined()
        await expect(client.getPaymentStatus(type, givenMtnSandboxApiUserId())).resolves.toStrictEqual({
            status: 'PENDING',
        })
        expect(fetch.mock.calls).toStrictEqual([
            givenMtnServiceTokenRequest(type),
            givenMtnServicePaymentRequest(type, 'https://partners.example.test/v1/webhooks/mtn'),
            givenMtnServiceStatusRequest(type),
        ])
    })

    it.each([undefined, ''])('omits the callback when the service URL is %p', async (serviceUrl) => {
        const { client, fetch } = givenMtnServiceUrlClient({ PARTNER_SERVICE_LIVE_URL: serviceUrl })
        fetch.mockResolvedValueOnce(givenMtnTokenResponse()).mockResolvedValueOnce(new Response(null, { status: 202 }))

        expect(client.isConfigured(type)).toBe(true)
        await expect(client.submitPayment(type, givenMtnServicePayment())).resolves.toBeUndefined()
        expect(fetch.mock.calls).toStrictEqual([givenMtnServiceTokenRequest(type), givenMtnServicePaymentRequest(type)])
    })

    it.each([
        'not-a-url',
        'https://',
        'http://partners.example.test',
        'https://user:password@partners.example.test',
        'https://partners.example.test/#fragment',
        'https://partners.example.test/#',
        ' https://partners.example.test',
        'https://partners.example.test\n',
        'https://partners.example.test/path with spaces',
        'https://partners.example.test\\path',
    ])('rejects invalid live URL %p without fetching', async (serviceUrl) => {
        const { client, fetch } = givenMtnServiceUrlClient({ PARTNER_SERVICE_LIVE_URL: serviceUrl })

        expect(client.isConfigured(type)).toBe(false)
        await expectPaymentHttpError(
            client.submitPayment(type, givenMtnServicePayment()),
            new ServiceUnavailableError('mtn callback URL is not configured'),
        )
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each(['https://partners.example.test', 'not-a-url'])(
        'prefers the explicit callback over live URL %p',
        async (serviceUrl) => {
            const callbackUrl = 'https://callbacks.example.test/custom/mtn'
            const { client, fetch } = givenMtnServiceUrlClient({
                PARTNER_SERVICE_LIVE_URL: serviceUrl,
                MTN_CALLBACK_URL: callbackUrl,
            })
            fetch
                .mockResolvedValueOnce(givenMtnTokenResponse())
                .mockResolvedValueOnce(new Response(null, { status: 202 }))
                .mockResolvedValueOnce(new Response(null, { status: 201 }))

            expect(client.isConfigured(type)).toBe(true)
            await expect(client.submitPayment(type, givenMtnServicePayment())).resolves.toBeUndefined()
            await expect(client.createSandboxApiUser(type, givenMtnSandboxApiUserId())).resolves.toStrictEqual({
                apiUserId: givenMtnSandboxApiUserId(),
            })
            expect(fetch.mock.calls).toStrictEqual([
                givenMtnServiceTokenRequest(type),
                givenMtnServicePaymentRequest(type, callbackUrl),
                givenMtnSandboxApiUserRequest(
                    givenMtnSandboxApiUserId(),
                    'callbacks.example.test',
                    `${type}-subscription-key`,
                ),
            ])
        },
    )

    it('rejects an invalid explicit callback instead of using the live URL', async () => {
        const { client, fetch } = givenMtnServiceUrlClient({ MTN_CALLBACK_URL: 'http://callbacks.example.test/mtn' })

        expect(client.isConfigured(type)).toBe(false)
        await expectPaymentHttpError(
            client.submitPayment(type, givenMtnServicePayment()),
            new ServiceUnavailableError('mtn callback URL is not configured'),
        )
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([
        { serviceUrl: 'https://partners.example.test', expectedHost: 'partners.example.test' },
        { serviceUrl: undefined, expectedHost: undefined },
        { serviceUrl: '', expectedHost: undefined },
    ])('provisions the callback host for live URL $serviceUrl', async ({ serviceUrl, expectedHost }) => {
        const { client, fetch } = givenMtnServiceUrlClient({ PARTNER_SERVICE_LIVE_URL: serviceUrl })
        fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

        await expect(client.createSandboxApiUser(type, givenMtnSandboxApiUserId())).resolves.toStrictEqual({
            apiUserId: givenMtnSandboxApiUserId(),
        })
        expect(fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(givenMtnSandboxApiUserId(), expectedHost, `${type}-subscription-key`),
        ])
    })

    it('preserves an explicit callback host for provisioning', async () => {
        const { client, fetch } = givenMtnServiceUrlClient({ MTN_CALLBACK_HOST: 'PARTNERS.EXAMPLE.TEST' })
        fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

        expect(client.isConfigured(type)).toBe(true)
        await expect(client.createSandboxApiUser(type, givenMtnSandboxApiUserId())).resolves.toStrictEqual({
            apiUserId: givenMtnSandboxApiUserId(),
        })
        expect(fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(
                givenMtnSandboxApiUserId(),
                'PARTNERS.EXAMPLE.TEST',
                `${type}-subscription-key`,
            ),
        ])
    })

    it('rejects a configured callback host that differs from the live service', async () => {
        const { client, fetch } = givenMtnServiceUrlClient({ MTN_CALLBACK_HOST: 'different.example.test' })

        expect(client.isConfigured(type)).toBe(false)
        await expectPaymentHttpError(
            client.submitPayment(type, givenMtnServicePayment()),
            new ServiceUnavailableError('mtn callback URL is not configured'),
        )
        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([undefined, 'https://explicit.example.test/mtn'])(
        'uses explicit constructor callback %p without reading the live service URL',
        async (callbackUrl) => {
            const { client, fetch } = givenMtnServiceUrlClient(
                { PARTNER_SERVICE_LIVE_URL: 'not-a-url' },
                givenMtnClientParams({ callbackUrl }),
            )
            fetch
                .mockResolvedValueOnce(givenMtnTokenResponse())
                .mockResolvedValueOnce(new Response(null, { status: 202 }))

            expect(client.isConfigured(type)).toBe(true)
            await expect(client.submitPayment(type, givenMtnServicePayment())).resolves.toBeUndefined()
            expect(fetch.mock.calls).toStrictEqual([
                givenMtnServiceTokenRequest(
                    type,
                    type === 'collection' ? 'Basic dXNlcjpwYXNzd29yZA==' : 'Basic YWRtaW46c2VjcmV0',
                ),
                givenMtnServicePaymentRequest(type, callbackUrl),
            ])
        },
    )

    it('keeps its deployed callback snapshot after the environment changes', async () => {
        const { client, fetch } = givenMtnServiceUrlClient()
        process.env.PARTNER_SERVICE_LIVE_URL = 'https://changed.example.test'
        process.env.MTN_CALLBACK_URL = 'https://override.example.test/mtn'
        process.env.MTN_CALLBACK_HOST = 'override.example.test'
        fetch
            .mockResolvedValueOnce(givenMtnTokenResponse())
            .mockResolvedValueOnce(new Response(null, { status: 202 }))
            .mockResolvedValueOnce(new Response(null, { status: 201 }))

        expect(client.isConfigured(type)).toBe(true)
        await expect(client.submitPayment(type, givenMtnServicePayment())).resolves.toBeUndefined()
        await expect(client.createSandboxApiUser(type, givenMtnSandboxApiUserId())).resolves.toStrictEqual({
            apiUserId: givenMtnSandboxApiUserId(),
        })
        expect(fetch.mock.calls).toStrictEqual([
            givenMtnServiceTokenRequest(type),
            givenMtnServicePaymentRequest(type, 'https://partners.example.test/v1/webhooks/mtn'),
            givenMtnSandboxApiUserRequest(
                givenMtnSandboxApiUserId(),
                'partners.example.test',
                `${type}-subscription-key`,
            ),
        ])
    })

    it('keeps invalid live configuration after the environment is corrected', async () => {
        const { client, fetch } = givenMtnServiceUrlClient({ PARTNER_SERVICE_LIVE_URL: 'not-a-url' })
        process.env.PARTNER_SERVICE_LIVE_URL = 'https://partners.example.test'

        expect(client.isConfigured(type)).toBe(false)
        await expectPaymentHttpError(
            client.submitPayment(type, givenMtnServicePayment()),
            new ServiceUnavailableError('mtn callback URL is not configured'),
        )
        expect(fetch.mock.calls).toStrictEqual([])
    })
})
