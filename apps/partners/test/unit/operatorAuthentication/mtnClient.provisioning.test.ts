import type { PaymentType } from '@slide/core'
import { ConflictError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { logger } from '../../../src/logger'
import {
    expectMtnSandboxProvisioningError,
    expectMtnSandboxSafeLogs,
    givenMtnSandboxApiKeyRequest,
    givenMtnSandboxApiKeyResponse,
    givenMtnSandboxApiUserId,
    givenMtnSandboxApiUserRequest,
    givenMtnSandboxClient,
    givenMtnSandboxParams,
} from './givenMtnSandbox'
import { givenOperatorTokenResponse, givenPendingOperatorTokenResponse } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

beforeEach(() => {
    jest.resetAllMocks()
})

it('constructs provisioning without configuration or fetching', () => {
    const { dependencies } = givenMtnSandboxClient({ environment: '' })

    expect(dependencies.fetch.mock.calls).toStrictEqual([])
})

describe.each<{
    type: PaymentType
    subscriptionKey: string
}>([
    { type: 'collection', subscriptionKey: 'fixture-collection-subscription' },
    { type: 'payout', subscriptionKey: 'fixture-payout-subscription' },
])('MTN $type sandbox provisioning', ({ type, subscriptionKey }) => {
    it('returns only an explicitly supplied reference after user creation', async () => {
        const { client, dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ callbackHost: 'callbacks.example.test' }),
        )
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

        await expect(client.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(apiUserId, 'callbacks.example.test', subscriptionKey),
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Creating MTN sandbox API user', operator: 'mtn', type }],
            [{ message: 'MTN sandbox API user created', operator: 'mtn', type }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
        expect(mockedLogger.log.mock.invocationCallOrder[0]).toBeLessThan(
            dependencies.fetch.mock.invocationCallOrder[0],
        )
    })

    it('generates a UUIDv4 matching the outgoing reference header', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

        const result = await client.createSandboxApiUser(type)

        expect(result).toStrictEqual({
            apiUserId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
        })
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(result.apiUserId, undefined, subscriptionKey),
        ])
    })

    it('waits for HTTP 201 before returning the reference', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const pending = givenPendingOperatorTokenResponse()
        const apiUserId = givenMtnSandboxApiUserId()
        const settled = jest.fn()
        dependencies.fetch.mockReturnValueOnce(pending.response)

        const result = client.createSandboxApiUser(type, apiUserId)
        const completion = result.then(settled)

        await new Promise<void>((resolve) => setImmediate(resolve))
        expect(settled.mock.calls).toStrictEqual([])
        pending.resolve(new Response(null, { status: 201 }))
        await expect(result).resolves.toStrictEqual({ apiUserId })
        await completion
        expect(settled.mock.calls).toStrictEqual([[{ apiUserId }]])
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(apiUserId, undefined, subscriptionKey),
        ])
    })

    it.each([
        ' ',
        'https://callbacks.example.test',
        'callbacks.example.test:443',
        'callbacks.example.test/path',
        '127.0.0.1',
    ])('rejects nonblank invalid callback configuration %p without fetching', async (callbackHost) => {
        const { client, dependencies } = givenMtnSandboxClient(givenMtnSandboxParams({ callbackHost }))

        await expectMtnSandboxProvisioningError(
            client.createSandboxApiUser(type, givenMtnSandboxApiUserId()),
            new ValidationError({
                providerCallbackHost: ['Expected a hostname without a scheme, port, or path'],
            }),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('returns only the API key using the selected product subscription without requiring a callback', async () => {
        const { client, dependencies } = givenMtnSandboxClient(givenMtnSandboxParams({ callbackHost: 'invalid' }))
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expectMtnSandboxSafeLogs(async () => {
            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
        })
        expect(dependencies.fetch.mock.calls).toStrictEqual([givenMtnSandboxApiKeyRequest(apiUserId, subscriptionKey)])
    })

    it('does not persist provisioned credentials or enable authentication or payments', async () => {
        const params = Object.freeze(givenMtnSandboxParams())
        const originalParams = structuredClone(params)
        const { client, dependencies } = givenMtnSandboxClient(params)
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch
            .mockResolvedValueOnce(new Response(null, { status: 201 }))
            .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expectMtnSandboxSafeLogs(async () => {
            await expect(client.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
        })

        await expectMtnSandboxProvisioningError(
            client.getAccessToken(type),
            new ServiceUnavailableError('mtn authentication is not configured'),
        )
        expect(() => new PaymentProviders().get('mtn')).toThrow(
            new ServiceUnavailableError('mtn provider is not configured'),
        )
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [{ message: 'MTN authentication credentials rejected', operator: 'mtn', type }],
            [{ message: 'Payment provider is not configured', operator: 'mtn' }],
        ])
        expect(params).toStrictEqual(originalParams)
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(apiUserId, undefined, subscriptionKey),
            givenMtnSandboxApiKeyRequest(apiUserId, subscriptionKey),
        ])
    })

    describe.each(['createSandboxApiUser', 'createSandboxApiKey'] as const)('%s safeguards', (operation) => {
        it.each(['production', undefined, '', 'SANDBOX', 'sandbox '])(
            'rejects environment %p without fetching',
            async (environment) => {
                const { client, dependencies } = givenMtnSandboxClient(
                    givenMtnSandboxParams({ environment: environment as string }),
                )

                await expectMtnSandboxProvisioningError(
                    client[operation](type, givenMtnSandboxApiUserId()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
                expect(mockedLogger.warn.mock.calls).toStrictEqual([
                    [{ message: 'MTN sandbox provisioning configuration rejected', operator: 'mtn' }],
                ])
                expect(mockedLogger.log.mock.calls).toStrictEqual([])
            },
        )

        it.each([undefined, '', 'fixture key'])(
            'rejects missing or invalid product subscription case %# without borrowing the other key',
            async (subscriptionKey) => {
                const params = givenMtnSandboxParams()
                params[type]!.subscriptionKey = subscriptionKey as string
                const { client, dependencies } = givenMtnSandboxClient(params)

                await expectMtnSandboxProvisioningError(
                    client[operation](type, givenMtnSandboxApiUserId()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )

        it('rejects an invalid UUIDv4 without fetching', async () => {
            const { client, dependencies } = givenMtnSandboxClient()

            await expectMtnSandboxProvisioningError(
                client[operation](type, 'invalid'),
                new ValidationError({ apiUserId: ['Invalid UUID'] }),
            )
            expect(dependencies.fetch.mock.calls).toStrictEqual([])
        })

        it('propagates only the safe duplicate conflict without persisting credentials', async () => {
            const params = Object.freeze(givenMtnSandboxParams())
            const originalParams = structuredClone(params)
            const { client, dependencies } = givenMtnSandboxClient(params)
            dependencies.fetch.mockResolvedValueOnce(new Response('fixture-upstream-secret', { status: 409 }))

            await expectMtnSandboxSafeLogs(async () => {
                await expectMtnSandboxProvisioningError(
                    client[operation](type, givenMtnSandboxApiUserId()),
                    new ConflictError('MTN sandbox resource already exists'),
                )
            })
            expect(params).toStrictEqual(originalParams)
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        })

        it('rejects HTTP 202 instead of reporting provisioning success', async () => {
            const { client, dependencies } = givenMtnSandboxClient()
            dependencies.fetch.mockResolvedValueOnce(new Response('fixture-upstream-secret', { status: 202 }))

            await expectMtnSandboxProvisioningError(client[operation](type, givenMtnSandboxApiUserId()))
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
            expect(mockedLogger.warn.mock.calls).toStrictEqual([
                [{ message: 'MTN sandbox provisioning HTTP response rejected', operator: 'mtn', status: 202 }],
            ])
            expect(mockedLogger.error.mock.calls).toStrictEqual([])
        })
    })
})

describe.each(['createSandboxApiUser', 'createSandboxApiKey'] as const)('%s product guard', (operation) => {
    it.each(['refund', '', 'COLLECTION'])('rejects unsupported product %p without fetching', async (type) => {
        const { client, dependencies } = givenMtnSandboxClient()

        await expectMtnSandboxProvisioningError(
            client[operation](type as PaymentType, givenMtnSandboxApiUserId()),
            new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })
})

it('preserves an existing token client and its credentials after provisioning', async () => {
    const apiUserId = givenMtnSandboxApiUserId()
    const params = Object.freeze(
        givenMtnSandboxParams({
            collection: {
                userId: apiUserId,
                credential: 'fixture-existing-credential',
                subscriptionKey: 'fixture-collection-subscription',
            },
        }),
    )
    const originalParams = structuredClone(params)
    const { client, dependencies } = givenMtnSandboxClient(params)
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(new Response(null, { status: 201 }))
        .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse('fixture-new-credential'))
        .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))

    await expect(client.getAccessToken('collection')).resolves.toBe('fixture-access-token')
    await expect(client.createSandboxApiUser('collection', apiUserId)).resolves.toStrictEqual({ apiUserId })
    await expect(client.createSandboxApiKey('collection', apiUserId)).resolves.toBe('fixture-new-credential')
    await expect(client.getAccessToken('collection')).resolves.toBe('fixture-access-token')
    expect(dependencies.fetch).toHaveBeenCalledTimes(3)
    client.invalidateAccessToken('collection')
    await expect(client.getAccessToken('collection')).resolves.toBe('fixture-refreshed-token')

    const tokenRequest = [
        'https://sandbox.momodeveloper.mtn.com/collection/token/',
        {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                Authorization: `Basic ${Buffer.from(`${apiUserId}:fixture-existing-credential`).toString('base64')}`,
                'Ocp-Apim-Subscription-Key': 'fixture-collection-subscription',
                'X-Target-Environment': 'sandbox',
            },
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
    expect(params).toStrictEqual(originalParams)
    expect(dependencies.fetch.mock.calls).toStrictEqual([
        tokenRequest,
        givenMtnSandboxApiUserRequest(apiUserId),
        givenMtnSandboxApiKeyRequest(apiUserId),
        tokenRequest,
    ])
})
