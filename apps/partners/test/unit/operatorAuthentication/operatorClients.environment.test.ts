import type { Operator, PaymentType } from '@slide/core'
import { ServiceUnavailableError, ValidationError } from '@slide/core'
import { AirtelClient } from '../../../src/clients/airtelClient'
import { MtnClient } from '../../../src/clients/mtnClient'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import {
    expectMtnSandboxProvisioningError,
    givenMtnSandboxApiKeyRequest,
    givenMtnSandboxApiKeyResponse,
    givenMtnSandboxApiUserId,
    givenMtnSandboxApiUserRequest,
} from './givenMtnSandbox'
import {
    expectOperatorTokenError,
    givenOperatorTokenDependencies,
    givenOperatorTokenResponse,
} from './givenOperatorToken'

const originalEnvironment = process.env

afterEach(() => {
    process.env = originalEnvironment
})

function givenEnvironment(changes: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return {
        MTN_ENVIRONMENT: 'sandbox',
        MTN_CALLBACK_HOST: 'callbacks.example.test',
        MTN_COLLECTION_USER_ID: '00000000-0000-4000-8000-000000000001',
        MTN_COLLECTION_CREDENTIAL: 'collection-credential',
        MTN_COLLECTION_SUBSCRIPTION_KEY: 'collection-subscription',
        MTN_PAYOUT_USER_ID: '00000000-0000-4000-8000-000000000002',
        MTN_PAYOUT_CREDENTIAL: 'payout-credential',
        MTN_PAYOUT_SUBSCRIPTION_KEY: 'payout-subscription',
        AIRTEL_TOKEN_URL: 'https://airtel.example.com/token',
        AIRTEL_CLIENT_ID: 'airtel-client',
        AIRTEL_CLIENT_SECRET: 'airtel-secret',
        ...changes,
    }
}

function givenDefaultClients(environment: NodeJS.ProcessEnv = givenEnvironment()) {
    process.env = environment
    const { dependencies } = givenOperatorTokenDependencies()
    return {
        mtn: new MtnClient(undefined, dependencies),
        airtel: new AirtelClient(undefined, dependencies),
        dependencies,
    }
}

it('constructs and invalidates unconfigured clients without network requests', () => {
    const { mtn, airtel, dependencies } = givenDefaultClients({})

    expect(airtel.invalidateAccessToken()).toBeUndefined()
    expect(mtn.invalidateAccessToken('collection')).toBeUndefined()
    expect(mtn.invalidateAccessToken('payout')).toBeUndefined()
    expect(dependencies.fetch.mock.calls).toStrictEqual([])
})

it.each<PaymentType>(['collection', 'payout'])('rejects missing MTN %s defaults without fetching', async (type) => {
    const { mtn, dependencies } = givenDefaultClients({})

    await expectOperatorTokenError(mtn.getAccessToken(type), 'mtn authentication is not configured')
    expect(dependencies.fetch.mock.calls).toStrictEqual([])
})

it('rejects missing Airtel defaults without fetching', async () => {
    const { airtel, dependencies } = givenDefaultClients({})

    await expectOperatorTokenError(airtel.getAccessToken(), 'airtel authentication is not configured')
    expect(dependencies.fetch.mock.calls).toStrictEqual([])
})

it.each(['AIRTEL_TOKEN_URL', 'AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET'])(
    'rejects a missing %s default without fetching',
    async (field) => {
        const { airtel, dependencies } = givenDefaultClients(givenEnvironment({ [field]: undefined }))

        await expectOperatorTokenError(airtel.getAccessToken(), 'airtel authentication is not configured')
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    },
)

it.each([undefined, '', 'live', 'SANDBOX', ' production '])(
    'rejects an unsupported MTN environment default %p',
    async (environment) => {
        const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_ENVIRONMENT: environment }))

        await expectOperatorTokenError(mtn.getAccessToken('collection'), 'mtn authentication is not configured')
        await expectOperatorTokenError(mtn.getAccessToken('payout'), 'mtn authentication is not configured')
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    },
)

it('uses configured Airtel defaults and caches their token', async () => {
    const { airtel, dependencies } = givenDefaultClients()
    dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'airtel-token' }))

    await expect(airtel.getAccessToken()).resolves.toBe('airtel-token')
    await expect(airtel.getAccessToken()).resolves.toBe('airtel-token')
    expect(dependencies.fetch.mock.calls).toStrictEqual([
        [
            'https://airtel.example.com/token',
            {
                method: 'POST',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    client_id: 'airtel-client',
                    client_secret: 'airtel-secret',
                    grant_type: 'client_credentials',
                }),
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ],
    ])
})

it.each([
    {
        environment: 'sandbox',
        baseUrl: 'https://sandbox.momodeveloper.mtn.com',
        collectionTokenUrl: 'https://sandbox.momodeveloper.mtn.com/collection/token/',
        targetEnvironment: 'sandbox',
    },
    {
        environment: 'production',
        baseUrl: 'https://momoapi.momo.africa',
        collectionTokenUrl: 'https://momoapi.momo.africa/collection/token',
        targetEnvironment: 'mtnzambia',
    },
])(
    'uses separate product defaults and tokens in $environment',
    async ({ environment, baseUrl, collectionTokenUrl, targetEnvironment }) => {
        const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_ENVIRONMENT: environment }))
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'collection-token' }))
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'payout-token' }))

        await expect(mtn.getAccessToken('collection')).resolves.toBe('collection-token')
        await expect(mtn.getAccessToken('payout')).resolves.toBe('payout-token')
        await expect(mtn.getAccessToken('collection')).resolves.toBe('collection-token')
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                collectionTokenUrl,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        Authorization: `Basic ${Buffer.from('00000000-0000-4000-8000-000000000001:collection-credential').toString('base64')}`,
                        'Ocp-Apim-Subscription-Key': 'collection-subscription',
                        'X-Target-Environment': targetEnvironment,
                    },
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
            [
                `${baseUrl}/disbursement/token${environment === 'sandbox' ? '/' : ''}`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        Authorization: `Basic ${Buffer.from('00000000-0000-4000-8000-000000000002:payout-credential').toString('base64')}`,
                        'Ocp-Apim-Subscription-Key': 'payout-subscription',
                        'X-Target-Environment': targetEnvironment,
                    },
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    },
)

it('reacquires a default Airtel token after invalidation', async () => {
    const { airtel, dependencies } = givenDefaultClients()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'first-token' }))
        .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'second-token' }))

    await expect(airtel.getAccessToken()).resolves.toBe('first-token')
    airtel.invalidateAccessToken()
    await expect(airtel.getAccessToken()).resolves.toBe('second-token')
    expect(dependencies.fetch.mock.calls).toHaveLength(2)
})

it('reacquires a default MTN token after invalidation', async () => {
    const { mtn, dependencies } = givenDefaultClients()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'first-token' }))
        .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'second-token' }))

    await expect(mtn.getAccessToken('collection')).resolves.toBe('first-token')
    mtn.invalidateAccessToken('collection')
    await expect(mtn.getAccessToken('collection')).resolves.toBe('second-token')
    expect(dependencies.fetch.mock.calls).toHaveLength(2)
})

it.each<Operator>(['airtel', 'mtn'])(
    'keeps %s payment submissions disabled after authentication succeeds',
    async (operator) => {
        const { mtn, airtel, dependencies } = givenDefaultClients()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(operator === 'mtn' ? mtn.getAccessToken('collection') : airtel.getAccessToken()).resolves.toBe(
            'fixture-access-token',
        )
        expect(() => new PaymentProviders().get(operator)).toThrow(
            new ServiceUnavailableError(`${operator} provider is not configured`),
        )
        expect(dependencies.fetch.mock.calls).toHaveLength(1)
    },
)

it('keeps default Airtel tokens isolated between client instances', async () => {
    const first = givenDefaultClients()
    const second = givenDefaultClients()
    first.dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'first-token' }))
    second.dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'second-token' }))

    await expect(first.airtel.getAccessToken()).resolves.toBe('first-token')
    await expect(second.airtel.getAccessToken()).resolves.toBe('second-token')
    expect(first.dependencies.fetch.mock.calls).toHaveLength(1)
    expect(second.dependencies.fetch.mock.calls).toHaveLength(1)
})

describe.each<{
    type: PaymentType
    subscriptionKey: string
}>([
    { type: 'collection', subscriptionKey: 'collection-subscription' },
    { type: 'payout', subscriptionKey: 'payout-subscription' },
])('MTN $type provisioning defaults', ({ type, subscriptionKey }) => {
    it.each([undefined, '', 'callbacks.example.test'])(
        'uses callback host default %p for user creation',
        async (callbackHost) => {
            const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_CALLBACK_HOST: callbackHost }))
            const apiUserId = givenMtnSandboxApiUserId()
            dependencies.fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

            await expect(mtn.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSandboxApiUserRequest(apiUserId, callbackHost || undefined, subscriptionKey),
            ])
        },
    )

    it.each([
        ' ',
        'https://callbacks.example.test',
        'callbacks.example.test:443',
        'callbacks.example.test/path',
        '127.0.0.1',
    ])('rejects invalid callback host default %p without fetching', async (callbackHost) => {
        const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_CALLBACK_HOST: callbackHost }))

        await expectMtnSandboxProvisioningError(
            mtn.createSandboxApiUser(type, givenMtnSandboxApiUserId()),
            new ValidationError({
                providerCallbackHost: ['Expected a hostname without a scheme, port, or path'],
            }),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('uses the product subscription default for API key creation without requiring a callback', async () => {
        const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_CALLBACK_HOST: 'invalid' }))
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expect(mtn.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
        expect(dependencies.fetch.mock.calls).toStrictEqual([givenMtnSandboxApiKeyRequest(apiUserId, subscriptionKey)])
    })

    it('does not persist provisioned credentials in the environment or enable authentication', async () => {
        const environment = Object.freeze(
            givenEnvironment({
                MTN_COLLECTION_USER_ID: undefined,
                MTN_COLLECTION_CREDENTIAL: undefined,
                MTN_PAYOUT_USER_ID: undefined,
                MTN_PAYOUT_CREDENTIAL: undefined,
            }),
        )
        const originalConfiguration = { ...environment }
        const { mtn, dependencies } = givenDefaultClients(environment)
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch
            .mockResolvedValueOnce(new Response(null, { status: 201 }))
            .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expect(mtn.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
        await expect(mtn.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
        await expectOperatorTokenError(mtn.getAccessToken(type), 'mtn authentication is not configured')
        expect(process.env).toStrictEqual(originalConfiguration)
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(apiUserId, 'callbacks.example.test', subscriptionKey),
            givenMtnSandboxApiKeyRequest(apiUserId, subscriptionKey),
        ])
    })

    describe.each(['createSandboxApiUser', 'createSandboxApiKey'] as const)('%s default safeguards', (operation) => {
        it.each(['production', undefined, '', 'SANDBOX', 'sandbox '])(
            'rejects environment default %p without fetching',
            async (environment) => {
                const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ MTN_ENVIRONMENT: environment }))

                await expectMtnSandboxProvisioningError(
                    mtn[operation](type, givenMtnSandboxApiUserId()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )

        it.each([undefined, '', 'fixture key'])(
            'rejects missing or invalid product subscription default case %# without borrowing the other key',
            async (subscriptionKey) => {
                const field = type === 'collection' ? 'MTN_COLLECTION_SUBSCRIPTION_KEY' : 'MTN_PAYOUT_SUBSCRIPTION_KEY'
                const { mtn, dependencies } = givenDefaultClients(givenEnvironment({ [field]: subscriptionKey }))

                await expectMtnSandboxProvisioningError(
                    mtn[operation](type, givenMtnSandboxApiUserId()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )
    })
})
