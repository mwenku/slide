import { MtnClient, type MtnClientParams, type MtnCredentials } from '../../../src/clients/mtn/mtnClient'
import {
    expectMtnAuthenticationUnavailable,
    givenMtnClient,
    givenMtnClientParams,
    givenMtnTokenResponse,
} from './givenMtnClient'

const products = ['collection', 'payout'] as const
const credentialFields = ['userId', 'credential', 'subscriptionKey'] as const
const invalidCredentialValues = [
    undefined,
    null,
    false,
    123,
    {},
    [],
    '',
    ' ',
    '\t',
    '\r',
    '\n',
    ' value',
    'value ',
    'value value',
    'value\tvalue',
    'value\r\nvalue',
    'value\u0000value',
    'value\u001fvalue',
    'value\u007fvalue',
    'value\u0080value',
    'value\u009fvalue',
]
const invalidCredentials = credentialFields.flatMap((field) =>
    invalidCredentialValues.map((value) => ({ field, value })),
)

describe('MtnClient', () => {
    it.each([
        {
            environment: 'sandbox',
            type: 'collection',
            url: 'https://sandbox.momodeveloper.mtn.com/collection/token/',
            authorization: 'Basic dXNlcjpwYXNzd29yZA==',
            subscriptionKey: 'collection-subscription-key',
            targetEnvironment: 'sandbox',
        },
        {
            environment: 'sandbox',
            type: 'payout',
            url: 'https://sandbox.momodeveloper.mtn.com/disbursement/token/',
            authorization: 'Basic YWRtaW46c2VjcmV0',
            subscriptionKey: 'payout-subscription-key',
            targetEnvironment: 'sandbox',
        },
        {
            environment: 'production',
            type: 'collection',
            url: 'https://momoapi.momo.africa/collection/token',
            authorization: 'Basic dXNlcjpwYXNzd29yZA==',
            subscriptionKey: 'collection-subscription-key',
            targetEnvironment: 'mtnzambia',
        },
        {
            environment: 'production',
            type: 'payout',
            url: 'https://momoapi.momo.africa/disbursement/token',
            authorization: 'Basic YWRtaW46c2VjcmV0',
            subscriptionKey: 'payout-subscription-key',
            targetEnvironment: 'mtnzambia',
        },
    ] as const)(
        'sends the exact $environment $type token request without a body',
        async ({ environment, type, url, authorization, subscriptionKey, targetEnvironment }) => {
            const { client, fetch } = givenMtnClient(givenMtnClientParams({ environment }))
            fetch.mockResolvedValueOnce(givenMtnTokenResponse())

            await expect(client.getAccessToken(type)).resolves.toBe('access-token')

            const signal = fetch.mock.calls[0][1]?.signal
            expect(signal).toBeInstanceOf(AbortSignal)
            expect(signal?.aborted).toBe(false)
            expect(fetch.mock.calls).toStrictEqual([
                [
                    url,
                    {
                        method: 'POST',
                        headers: {
                            Accept: 'application/json',
                            Authorization: authorization,
                            'Ocp-Apim-Subscription-Key': subscriptionKey,
                            'X-Target-Environment': targetEnvironment,
                        },
                        redirect: 'error',
                        cache: 'no-store',
                        signal,
                    },
                ],
            ])
        },
    )

    it('does not fetch while constructing or invalidating an unused client', () => {
        const { client, fetch } = givenMtnClient()

        client.invalidateAccessToken('collection')
        client.invalidateAccessToken('payout')

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('authenticates without validating an unused callback host', async () => {
        const { client, fetch } = givenMtnClient(
            givenMtnClientParams({ callbackHost: 'https://callbacks.example.test/path' }),
        )
        fetch.mockResolvedValueOnce(givenMtnTokenResponse())

        await expect(client.getAccessToken('collection')).resolves.toBe('access-token')
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('captures configuration before caller mutations', async () => {
        const params = givenMtnClientParams()
        const { client, fetch } = givenMtnClient(params)
        params.environment = 'production'
        Object.assign(params.collection!, { userId: '', credential: '', subscriptionKey: '' })
        params.payout = undefined
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('collection-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('payout-token'))

        await expect(client.getAccessToken('collection')).resolves.toBe('collection-token')
        await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')

        expect(fetch.mock.calls.map(([url, options]) => [url, options?.headers])).toStrictEqual([
            [
                'https://sandbox.momodeveloper.mtn.com/collection/token/',
                {
                    Accept: 'application/json',
                    Authorization: 'Basic dXNlcjpwYXNzd29yZA==',
                    'Ocp-Apim-Subscription-Key': 'collection-subscription-key',
                    'X-Target-Environment': 'sandbox',
                },
            ],
            [
                'https://sandbox.momodeveloper.mtn.com/disbursement/token/',
                {
                    Accept: 'application/json',
                    Authorization: 'Basic YWRtaW46c2VjcmV0',
                    'Ocp-Apim-Subscription-Key': 'payout-subscription-key',
                    'X-Target-Environment': 'sandbox',
                },
            ],
        ])
    })

    it.each(['', 'Sandbox', 'staging', undefined, null])(
        'rejects invalid environment %p without fetching',
        async (environment) => {
            const params = { ...givenMtnClientParams(), environment } as MtnClientParams
            const { client, fetch } = givenMtnClient(params)

            await expectMtnAuthenticationUnavailable(client.getAccessToken('collection'))
            await expectMtnAuthenticationUnavailable(client.getAccessToken('payout'))

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it.each(['', 'disbursement', 'constructor', '__proto__', undefined, null])(
        'rejects invalid product %p without fetching',
        async (type) => {
            const { client, fetch } = givenMtnClient()

            await expectMtnAuthenticationUnavailable(client.getAccessToken(type as 'collection'))

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it.each(['', 'disbursement', 'constructor', '__proto__', undefined, null])(
        'ignores invalid product %p when invalidating a cached token',
        async (type) => {
            const { client, fetch } = givenMtnClient()
            fetch.mockResolvedValueOnce(givenMtnTokenResponse())
            await expect(client.getAccessToken('collection')).resolves.toBe('access-token')

            expect(client.invalidateAccessToken(type as 'collection')).toBeUndefined()

            await expect(client.getAccessToken('collection')).resolves.toBe('access-token')
            expect(fetch).toHaveBeenCalledTimes(1)
        },
    )

    it('accepts a colon in the credential while preserving the Basic separator', async () => {
        const params = givenMtnClientParams({
            collection: { userId: 'foo', credential: 'bar:baz', subscriptionKey: 'collection-subscription-key' },
        })
        const { client, fetch } = givenMtnClient(params)
        fetch.mockResolvedValueOnce(givenMtnTokenResponse())

        await expect(client.getAccessToken('collection')).resolves.toBe('access-token')

        expect(fetch.mock.calls[0][1]?.headers).toStrictEqual({
            Accept: 'application/json',
            Authorization: 'Basic Zm9vOmJhcjpiYXo=',
            'Ocp-Apim-Subscription-Key': 'collection-subscription-key',
            'X-Target-Environment': 'sandbox',
        })
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('keeps tokens isolated between client instances and environments', async () => {
        const { client, fetch } = givenMtnClient()
        const sandboxClient = new MtnClient(givenMtnClientParams(), { fetch, now: () => 1_700_000_000_000 })
        const productionClient = new MtnClient(givenMtnClientParams({ environment: 'production' }), {
            fetch,
            now: () => 1_700_000_000_000,
        })
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('first-sandbox-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('second-sandbox-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('production-token'))

        await expect(client.getAccessToken('collection')).resolves.toBe('first-sandbox-token')
        await expect(sandboxClient.getAccessToken('collection')).resolves.toBe('second-sandbox-token')
        await expect(productionClient.getAccessToken('collection')).resolves.toBe('production-token')
        await expect(client.getAccessToken('collection')).resolves.toBe('first-sandbox-token')
        await expect(sandboxClient.getAccessToken('collection')).resolves.toBe('second-sandbox-token')
        await expect(productionClient.getAccessToken('collection')).resolves.toBe('production-token')

        expect(fetch.mock.calls.map(([url]) => url)).toStrictEqual([
            'https://sandbox.momodeveloper.mtn.com/collection/token/',
            'https://sandbox.momodeveloper.mtn.com/collection/token/',
            'https://momoapi.momo.africa/collection/token',
        ])
    })
})

describe.each(products)('MTN %s authentication', (type) => {
    it.each([undefined, null, {}])('rejects missing product configuration %p without fetching', async (credentials) => {
        const params = givenMtnClientParams({ [type]: credentials } as Partial<MtnClientParams>)
        const { client, fetch } = givenMtnClient(params)

        await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each(invalidCredentials)(
        'rejects $field value $value without fetching or exposing credentials',
        async ({ field, value }) => {
            const params = givenMtnClientParams()
            params[type] = { ...params[type], [field]: value } as MtnCredentials
            const { client, fetch } = givenMtnClient(params)

            await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it('rejects a colon in the user ID without fetching or exposing credentials', async () => {
        const params = givenMtnClientParams()
        params[type]!.userId = 'private:user'
        const { client, fetch } = givenMtnClient(params)

        await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([undefined, { userId: '', credential: '', subscriptionKey: '' }])(
        'authenticates when the other product is unconfigured for case %#',
        async (credentials) => {
            const otherType = type === 'collection' ? 'payout' : 'collection'
            const params = givenMtnClientParams({ [otherType]: credentials })
            const { client, fetch } = givenMtnClient(params)
            fetch.mockResolvedValueOnce(givenMtnTokenResponse())

            await expectMtnAuthenticationUnavailable(client.getAccessToken(otherType))
            expect(fetch.mock.calls).toStrictEqual([])
            await expect(client.getAccessToken(type)).resolves.toBe('access-token')

            expect(fetch).toHaveBeenCalledTimes(1)
        },
    )

    it('rejects unknown credential fields without blocking the other product', async () => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const params = givenMtnClientParams()
        Object.assign(params[type]!, { unexpected: 'fixture-private-credential' })
        const { client, fetch } = givenMtnClient(params)

        await expectMtnAuthenticationUnavailable(client.getAccessToken(type))
        expect(fetch.mock.calls).toStrictEqual([])

        fetch.mockResolvedValueOnce(givenMtnTokenResponse())
        await expect(client.getAccessToken(otherType)).resolves.toBe('access-token')
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('reuses cached tokens until the refresh boundary', async () => {
        const { client, fetch, advanceTime } = givenMtnClient()
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('first-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('refreshed-token', '3600'))

        await expect(client.getAccessToken(type)).resolves.toBe('first-token')
        advanceTime(3_569_999)
        await expect(client.getAccessToken(type)).resolves.toBe('first-token')
        expect(fetch).toHaveBeenCalledTimes(1)
        advanceTime(1)
        await expect(client.getAccessToken(type)).resolves.toBe('refreshed-token')
        await expect(client.getAccessToken(type)).resolves.toBe('refreshed-token')

        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('coalesces simultaneous requests for the same product', async () => {
        const { client, fetch } = givenMtnClient()
        fetch.mockResolvedValueOnce(givenMtnTokenResponse())

        await expect(Promise.all([client.getAccessToken(type), client.getAccessToken(type)])).resolves.toStrictEqual([
            'access-token',
            'access-token',
        ])

        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('keeps both product caches separate and invalidates only the requested product', async () => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const { client, fetch } = givenMtnClient()
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('requested-product-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('other-product-token'))
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('refreshed-product-token'))

        await expect(client.getAccessToken(type)).resolves.toBe('requested-product-token')
        await expect(client.getAccessToken(otherType)).resolves.toBe('other-product-token')
        client.invalidateAccessToken(type)
        await expect(client.getAccessToken(otherType)).resolves.toBe('other-product-token')
        expect(fetch).toHaveBeenCalledTimes(2)
        await expect(client.getAccessToken(type)).resolves.toBe('refreshed-product-token')
        await expect(client.getAccessToken(otherType)).resolves.toBe('other-product-token')

        expect(fetch).toHaveBeenCalledTimes(3)
    })

    it('does not cache a failed token request or expose upstream credentials', async () => {
        const { client, fetch } = givenMtnClient()
        fetch.mockRejectedValueOnce(
            new Error('user:password admin:secret collection-subscription-key payout-subscription-key'),
        )
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('recovered-token'))

        await expectMtnAuthenticationUnavailable(client.getAccessToken(type), 'mtn authentication failed')
        await expect(client.getAccessToken(type)).resolves.toBe('recovered-token')
        await expect(client.getAccessToken(type)).resolves.toBe('recovered-token')

        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('does not let a failed token request affect the other product', async () => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const { client, fetch } = givenMtnClient()
        fetch.mockResolvedValueOnce(givenMtnTokenResponse('other-product-token'))
        fetch.mockResolvedValueOnce(new Response('private upstream credentials', { status: 401 }))

        await expect(client.getAccessToken(otherType)).resolves.toBe('other-product-token')
        await expectMtnAuthenticationUnavailable(client.getAccessToken(type), 'mtn authentication failed')
        await expect(client.getAccessToken(otherType)).resolves.toBe('other-product-token')

        expect(fetch).toHaveBeenCalledTimes(2)
    })
})
