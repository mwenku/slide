import type { PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { Buffer } from 'node:buffer'
import { MtnClient, type MtnClientParams } from '../../../src/clients/mtnClient'
import { expectMtnAuthenticationUnavailable, givenMtnTokenResponse } from './givenMtnClient'
import {
    expectMtnSandboxProvisioningError,
    givenMtnSandboxApiKeyRequest,
    givenMtnSandboxApiKeyResponse,
    givenMtnSandboxApiUserId,
    givenMtnSandboxApiUserRequest,
} from './givenMtnSandbox'
import { givenOperatorTokenDependencies } from './givenOperatorToken'

const originalEnvironment = process.env
const products = [
    { type: 'collection', subscriptionEnvironment: 'MTN_COLLECTION_SUBSCRIPTION_KEY' },
    { type: 'payout', subscriptionEnvironment: 'MTN_PAYOUT_SUBSCRIPTION_KEY' },
] as const

afterEach(() => {
    process.env = originalEnvironment
})

function givenMtnSharedEnvironment(changes: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return {
        MTN_ENVIRONMENT: 'sandbox',
        MTN_API_USER_ID: 'shared-user',
        MTN_API_USER_API_KEY: 'shared-api-key',
        MTN_API_USER_SUBSCRIPTION_KEY: 'shared-provisioning-subscription',
        MTN_COLLECTION_SUBSCRIPTION_KEY: 'collection-subscription',
        MTN_PAYOUT_SUBSCRIPTION_KEY: 'payout-subscription',
        ...changes,
    }
}

function givenMtnEnvironmentClient(environment = givenMtnSharedEnvironment(), params?: MtnClientParams) {
    process.env = environment
    const { dependencies } = givenOperatorTokenDependencies()
    return { client: new MtnClient(params, dependencies), dependencies }
}

function givenMtnSharedTokenRequest(
    type: PaymentType,
    environment = 'sandbox',
    userId = 'shared-user',
    credential = 'shared-api-key',
    subscriptionKey = `${type}-subscription`,
) {
    const baseUrl = environment === 'sandbox' ? 'https://sandbox.momodeveloper.mtn.com' : 'https://momoapi.momo.africa'
    const product = type === 'collection' ? 'collection' : 'disbursement'
    return [
        `${baseUrl}/${product}/token${environment === 'sandbox' ? '/' : ''}`,
        {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                Authorization: `Basic ${Buffer.from(`${userId}:${credential}`).toString('base64')}`,
                'Ocp-Apim-Subscription-Key': subscriptionKey,
                'X-Target-Environment': environment === 'sandbox' ? 'sandbox' : 'mtnzambia',
            },
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}

describe('MtnClient shared environment', () => {
    it.each(['sandbox', 'production'])(
        'snapshots shared credentials with separate product subscriptions and caches in %s',
        async (environment) => {
            const { client, dependencies } = givenMtnEnvironmentClient(
                givenMtnSharedEnvironment({ MTN_ENVIRONMENT: environment }),
            )
            Object.assign(process.env, {
                MTN_ENVIRONMENT: '',
                MTN_API_USER_ID: '',
                MTN_API_USER_API_KEY: '',
                MTN_COLLECTION_SUBSCRIPTION_KEY: '',
                MTN_PAYOUT_SUBSCRIPTION_KEY: '',
            })
            expect(dependencies.fetch.mock.calls).toStrictEqual([])
            dependencies.fetch
                .mockResolvedValueOnce(givenMtnTokenResponse('collection-token'))
                .mockResolvedValueOnce(givenMtnTokenResponse('payout-token'))
                .mockResolvedValueOnce(givenMtnTokenResponse('refreshed-collection-token'))

            await expect(client.getAccessToken('collection')).resolves.toBe('collection-token')
            await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
            await expect(client.getAccessToken('collection')).resolves.toBe('collection-token')
            client.invalidateAccessToken('collection')
            await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
            await expect(client.getAccessToken('collection')).resolves.toBe('refreshed-collection-token')

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSharedTokenRequest('collection', environment),
                givenMtnSharedTokenRequest('payout', environment),
                givenMtnSharedTokenRequest('collection', environment),
            ])
        },
    )

    describe.each(products)('$type configuration', ({ type, subscriptionEnvironment }) => {
        const userIdEnvironment = type === 'collection' ? 'MTN_COLLECTION_USER_ID' : 'MTN_PAYOUT_USER_ID'
        const credentialEnvironment = type === 'collection' ? 'MTN_COLLECTION_CREDENTIAL' : 'MTN_PAYOUT_CREDENTIAL'
        const otherType = type === 'collection' ? 'payout' : 'collection'

        it.each([
            { userId: '', credential: '', expectedUserId: 'shared-user', expectedCredential: 'shared-api-key' },
            {
                userId: 'product-user',
                credential: 'product-key',
                expectedUserId: 'product-user',
                expectedCredential: 'product-key',
            },
            {
                userId: 'product-user',
                credential: '',
                expectedUserId: 'product-user',
                expectedCredential: 'shared-api-key',
            },
            { userId: '', credential: 'product-key', expectedUserId: 'shared-user', expectedCredential: 'product-key' },
            {
                userId: 'product-user',
                credential: undefined,
                expectedUserId: 'product-user',
                expectedCredential: 'shared-api-key',
            },
            {
                userId: undefined,
                credential: 'product-key',
                expectedUserId: 'shared-user',
                expectedCredential: 'product-key',
            },
        ])(
            'resolves each credential independently for case %#',
            async ({ userId, credential, expectedUserId, expectedCredential }) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({ [userIdEnvironment]: userId, [credentialEnvironment]: credential }),
                )
                dependencies.fetch.mockResolvedValueOnce(givenMtnTokenResponse())

                await expect(client.getAccessToken(type)).resolves.toBe('access-token')

                expect(dependencies.fetch.mock.calls).toStrictEqual([
                    givenMtnSharedTokenRequest(type, 'sandbox', expectedUserId, expectedCredential),
                ])
            },
        )

        it.each(
            ['MTN_API_USER_ID', 'MTN_API_USER_API_KEY'].flatMap((field) =>
                [undefined, ''].map((value) => ({ field, value })),
            ),
        )('rejects incomplete shared credential $field=$value despite a provisioning key', async ({ field, value }) => {
            const { client, dependencies } = givenMtnEnvironmentClient(givenMtnSharedEnvironment({ [field]: value }))

            await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

            expect(dependencies.fetch.mock.calls).toStrictEqual([])
        })

        it.each([undefined, ''])(
            'rejects product subscription %p despite a provisioning key without blocking the other product',
            async (subscriptionKey) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({ [subscriptionEnvironment]: subscriptionKey }),
                )

                await expectMtnAuthenticationUnavailable(client.getAccessToken(type))
                expect(dependencies.fetch.mock.calls).toStrictEqual([])

                dependencies.fetch.mockResolvedValueOnce(givenMtnTokenResponse())
                await expect(client.getAccessToken(otherType)).resolves.toBe('access-token')
                expect(dependencies.fetch.mock.calls).toStrictEqual([givenMtnSharedTokenRequest(otherType)])
            },
        )

        it('snapshots a shared provisioning key without API credentials or product subscriptions', async () => {
            const { client, dependencies } = givenMtnEnvironmentClient({
                MTN_ENVIRONMENT: 'sandbox',
                MTN_API_USER_SUBSCRIPTION_KEY: 'shared-provisioning-subscription',
            })
            process.env.MTN_API_USER_SUBSCRIPTION_KEY = 'changed-provisioning-subscription'
            const apiUserId = givenMtnSandboxApiUserId()
            dependencies.fetch
                .mockResolvedValueOnce(new Response(null, { status: 201 }))
                .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

            await expect(client.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
            await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSandboxApiUserRequest(apiUserId, undefined, 'shared-provisioning-subscription'),
                givenMtnSandboxApiKeyRequest(apiUserId, 'shared-provisioning-subscription'),
            ])
        })

        it('prefers the shared provisioning key over a configured product subscription', async () => {
            const { client, dependencies } = givenMtnEnvironmentClient()
            const apiUserId = givenMtnSandboxApiUserId()
            dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSandboxApiKeyRequest(apiUserId, 'shared-provisioning-subscription'),
            ])
        })

        it.each([undefined, ''])(
            'uses the legacy product subscription when provisioning key is %p',
            async (provisioningSubscriptionKey) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({ MTN_API_USER_SUBSCRIPTION_KEY: provisioningSubscriptionKey }),
                )
                const apiUserId = givenMtnSandboxApiUserId()
                dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

                await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')

                expect(dependencies.fetch.mock.calls).toStrictEqual([
                    givenMtnSandboxApiKeyRequest(apiUserId, `${type}-subscription`),
                ])
            },
        )

        it.each([undefined, ''])(
            'rejects provisioning when its shared and selected product keys are %p',
            async (subscriptionKey) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({
                        MTN_API_USER_SUBSCRIPTION_KEY: subscriptionKey,
                        [subscriptionEnvironment]: subscriptionKey,
                    }),
                )
                const error = new ServiceUnavailableError('mtn sandbox provisioning is not configured')
                const apiUserId = givenMtnSandboxApiUserId()

                await expectMtnSandboxProvisioningError(client.createSandboxApiUser(type, apiUserId), error)
                await expectMtnSandboxProvisioningError(client.createSandboxApiKey(type, apiUserId), error)

                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )

        it.each([undefined, 'explicit-provisioning-subscription'])(
            'snapshots explicit params with provisioning key %p independently of the environment',
            async (provisioningSubscriptionKey) => {
                const params: MtnClientParams = {
                    environment: 'sandbox',
                    provisioningSubscriptionKey,
                    [type]: {
                        userId: 'explicit-user',
                        credential: 'explicit-key',
                        subscriptionKey: 'explicit-subscription',
                    },
                }
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({ MTN_ENVIRONMENT: 'production' }),
                    params,
                )
                params.provisioningSubscriptionKey = 'changed-subscription'
                Object.assign(params[type]!, { userId: '', credential: '', subscriptionKey: '' })
                const apiUserId = givenMtnSandboxApiUserId()
                await expectMtnAuthenticationUnavailable(client.getAccessToken(otherType))
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
                dependencies.fetch
                    .mockResolvedValueOnce(givenMtnTokenResponse())
                    .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

                await expect(client.getAccessToken(type)).resolves.toBe('access-token')
                await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')

                expect(dependencies.fetch.mock.calls).toStrictEqual([
                    givenMtnSharedTokenRequest(
                        type,
                        'sandbox',
                        'explicit-user',
                        'explicit-key',
                        'explicit-subscription',
                    ),
                    givenMtnSandboxApiKeyRequest(apiUserId, provisioningSubscriptionKey ?? 'explicit-subscription'),
                ])
            },
        )

        it.each(['userId', 'credential', 'subscriptionKey'] as const)(
            'does not fill an empty explicit %s from environment credentials',
            async (field) => {
                const { client, dependencies } = givenMtnEnvironmentClient(givenMtnSharedEnvironment(), {
                    environment: 'sandbox',
                    [type]: {
                        userId: 'explicit-user',
                        credential: 'explicit-key',
                        subscriptionKey: 'explicit-subscription',
                        [field]: '',
                    },
                })

                await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )

        it('does not fill missing explicit provisioning configuration from the environment', async () => {
            const { client, dependencies } = givenMtnEnvironmentClient(givenMtnSharedEnvironment(), {
                environment: 'sandbox',
            })
            const error = new ServiceUnavailableError('mtn sandbox provisioning is not configured')
            const apiUserId = givenMtnSandboxApiUserId()

            await expectMtnSandboxProvisioningError(client.createSandboxApiUser(type, apiUserId), error)
            await expectMtnSandboxProvisioningError(client.createSandboxApiKey(type, apiUserId), error)

            expect(dependencies.fetch.mock.calls).toStrictEqual([])
        })
    })
})
