import type { PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { Buffer } from 'node:buffer'
import { MtnClient, type MtnClientParams, type MtnPaymentInput } from '../../../src/clients/mtn/mtnClient'
import { expectMtnAuthenticationUnavailable, givenMtnTokenResponse } from './givenMtnClient'
import {
    expectMtnSandboxProvisioningError,
    givenMtnSandboxApiKeyRequest,
    givenMtnSandboxApiKeyResponse,
    givenMtnSandboxApiUserId,
    givenMtnSandboxApiUserRequest,
} from './givenMtnSandbox'
import { expectOperatorTokenError, givenOperatorTokenDependencies } from './givenOperatorToken'

const originalEnvironment = process.env

afterEach(() => {
    process.env = originalEnvironment
})

function givenMtnSharedEnvironment(changes: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return {
        MTN_ENVIRONMENT: 'sandbox',
        MTN_API_USER_ID: 'shared-user',
        MTN_API_USER_API_KEY: 'shared-api-key',
        MTN_API_COLLECTIONS_SUBSCRIPTION_KEY: 'collection-subscription',
        MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY: 'payout-subscription',
        ...changes,
    }
}

function givenMtnLegacyCredentials(): NodeJS.ProcessEnv {
    return {
        MTN_API_USER_SUBSCRIPTION_KEY: 'legacy-shared-subscription',
        MTN_COLLECTION_USER_ID: 'legacy-collection-user',
        MTN_COLLECTION_CREDENTIAL: 'legacy-collection-key',
        MTN_COLLECTION_SUBSCRIPTION_KEY: 'legacy-collection-subscription',
        MTN_PAYOUT_USER_ID: 'legacy-payout-user',
        MTN_PAYOUT_CREDENTIAL: 'legacy-payout-key',
        MTN_PAYOUT_SUBSCRIPTION_KEY: 'legacy-payout-subscription',
    }
}

function givenMtnEnvironmentClient(environment = givenMtnSharedEnvironment(), params?: MtnClientParams) {
    process.env = environment
    const { dependencies, clock } = givenOperatorTokenDependencies()
    return { client: new MtnClient(params, dependencies), dependencies, clock }
}

function givenMtnProductSubscriptionKey(type: PaymentType) {
    return type === 'collection' ? 'collection-subscription' : 'payout-subscription'
}

function givenMtnSharedTokenRequest(
    type: PaymentType,
    environment = 'sandbox',
    userId = 'shared-user',
    credential = 'shared-api-key',
    subscriptionKey = givenMtnProductSubscriptionKey(type),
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

function givenMtnSharedPaymentInput(currency = 'EUR'): MtnPaymentInput {
    return {
        referenceId: givenMtnSandboxApiUserId(),
        externalId: 'shared-payment',
        amount: '1.25',
        currency,
        phoneNumber: '260961234567',
    }
}

function givenMtnSharedPaymentRequests(type: PaymentType, input: MtnPaymentInput, environment = 'sandbox') {
    const baseUrl = environment === 'sandbox' ? 'https://sandbox.momodeveloper.mtn.com' : 'https://momoapi.momo.africa'
    const paymentPath = type === 'collection' ? '/collection/v1_0/requesttopay' : '/disbursement/v1_0/transfer'
    const headers = {
        Accept: 'application/json',
        Authorization: `Bearer ${type}-token`,
        'Ocp-Apim-Subscription-Key': givenMtnProductSubscriptionKey(type),
        'X-Target-Environment': environment === 'sandbox' ? 'sandbox' : 'mtnzambia',
    }
    return [
        givenMtnSharedTokenRequest(type, environment),
        [
            `${baseUrl}${paymentPath}`,
            {
                method: 'POST',
                headers: {
                    ...headers,
                    'Content-Type': 'application/json',
                    'X-Reference-Id': input.referenceId,
                },
                body: JSON.stringify({
                    amount: input.amount,
                    currency: input.currency,
                    externalId: input.externalId,
                    [type === 'collection' ? 'payer' : 'payee']: {
                        partyIdType: 'MSISDN',
                        partyId: input.phoneNumber,
                    },
                    payerMessage: input.externalId,
                    payeeNote: input.externalId,
                }),
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ],
        [
            `${baseUrl}${paymentPath}/${input.referenceId}`,
            {
                method: 'GET',
                headers,
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ],
    ]
}

async function expectMtnProductUnavailable(client: MtnClient, type: PaymentType, input: MtnPaymentInput) {
    await expectMtnAuthenticationUnavailable(client.getAccessToken(type))
    await expectOperatorTokenError(client.submitPayment(type, input), 'mtn authentication is not configured')
    await expectOperatorTokenError(
        client.getPaymentStatus(type, input.referenceId),
        'mtn authentication is not configured',
    )
}

describe('MtnClient shared environment', () => {
    it.each(['sandbox', 'production'])(
        'snapshots shared credentials and product keys with separate token expiry and invalidation in %s',
        async (environment) => {
            const { client, dependencies, clock } = givenMtnEnvironmentClient(
                givenMtnSharedEnvironment({ MTN_ENVIRONMENT: environment }),
            )
            Object.assign(process.env, {
                MTN_ENVIRONMENT: '',
                MTN_API_USER_ID: '',
                MTN_API_USER_API_KEY: '',
                MTN_API_COLLECTIONS_SUBSCRIPTION_KEY: '',
                MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY: '',
            })
            expect(dependencies.fetch.mock.calls).toStrictEqual([])
            dependencies.fetch
                .mockResolvedValueOnce(givenMtnTokenResponse('collection-token', 60))
                .mockResolvedValueOnce(givenMtnTokenResponse('payout-token'))
                .mockResolvedValueOnce(givenMtnTokenResponse('refreshed-collection-token'))
                .mockResolvedValueOnce(givenMtnTokenResponse('refreshed-payout-token'))

            await expect(client.getAccessToken('collection')).resolves.toBe('collection-token')
            await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
            clock.now += 53_999
            await expect(client.getAccessToken('collection')).resolves.toBe('collection-token')
            await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSharedTokenRequest('collection', environment),
                givenMtnSharedTokenRequest('payout', environment),
            ])
            clock.now += 1
            await expect(client.getAccessToken('collection')).resolves.toBe('refreshed-collection-token')
            await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
            client.invalidateAccessToken('payout')
            await expect(client.getAccessToken('collection')).resolves.toBe('refreshed-collection-token')
            await expect(client.getAccessToken('payout')).resolves.toBe('refreshed-payout-token')

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSharedTokenRequest('collection', environment),
                givenMtnSharedTokenRequest('payout', environment),
                givenMtnSharedTokenRequest('collection', environment),
                givenMtnSharedTokenRequest('payout', environment),
            ])
        },
    )

    it.each(
        ['MTN_API_USER_ID', 'MTN_API_USER_API_KEY'].flatMap((field) =>
            [undefined, '', 'invalid value', 'invalid\u0000value'].map((value) => ({ field, value })),
        ),
    )(
        'rejects invalid shared $field case %# for both products without using legacy credentials or fetching',
        async ({ field, value }) => {
            const { client, dependencies } = givenMtnEnvironmentClient(
                givenMtnSharedEnvironment({ ...givenMtnLegacyCredentials(), [field]: value }),
            )
            const input = givenMtnSharedPaymentInput()

            await expectMtnProductUnavailable(client, 'collection', input)
            await expectMtnProductUnavailable(client, 'payout', input)

            expect(dependencies.fetch.mock.calls).toStrictEqual([])
        },
    )

    describe.each<PaymentType>(['collection', 'payout'])('%s configuration', (type) => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const subscriptionField =
            type === 'collection' ? 'MTN_API_COLLECTIONS_SUBSCRIPTION_KEY' : 'MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY'
        const subscriptionKey = givenMtnProductSubscriptionKey(type)

        it.each([
            {
                environment: 'sandbox',
                currency: 'EUR',
            },
            {
                environment: 'production',
                currency: 'ZMW',
            },
        ])(
            'uses shared credentials and the product key for $environment requests despite legacy overrides',
            async ({ environment, currency }) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({ ...givenMtnLegacyCredentials(), MTN_ENVIRONMENT: environment }),
                )
                const input = givenMtnSharedPaymentInput(currency)
                dependencies.fetch
                    .mockResolvedValueOnce(givenMtnTokenResponse(`${type}-token`))
                    .mockResolvedValueOnce(new Response(null, { status: 202 }))
                    .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'PENDING' })))

                await expect(client.submitPayment(type, input)).resolves.toBeUndefined()
                await expect(client.getPaymentStatus(type, input.referenceId)).resolves.toStrictEqual({
                    status: 'PENDING',
                })

                expect(dependencies.fetch.mock.calls).toStrictEqual(
                    givenMtnSharedPaymentRequests(type, input, environment),
                )
            },
        )

        it.each([undefined, '', 'invalid key', 'invalid\u0000key'])(
            'rejects product subscription case %# without borrowing a key or blocking the other product',
            async (productSubscriptionKey) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({
                        ...givenMtnLegacyCredentials(),
                        [subscriptionField]: productSubscriptionKey,
                    }),
                )
                const input = givenMtnSharedPaymentInput()

                await expectMtnProductUnavailable(client, type, input)
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
                dependencies.fetch
                    .mockResolvedValueOnce(givenMtnTokenResponse(`${otherType}-token`))
                    .mockResolvedValueOnce(new Response(null, { status: 202 }))
                    .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'PENDING' })))

                await expect(client.getAccessToken(otherType)).resolves.toBe(`${otherType}-token`)
                await expect(client.submitPayment(otherType, input)).resolves.toBeUndefined()
                await expect(client.getPaymentStatus(otherType, input.referenceId)).resolves.toStrictEqual({
                    status: 'PENDING',
                })
                await expectMtnProductUnavailable(client, type, input)

                expect(dependencies.fetch.mock.calls).toStrictEqual(givenMtnSharedPaymentRequests(otherType, input))
            },
        )

        it('snapshots product provisioning settings without API credentials despite legacy overrides', async () => {
            const { client, dependencies } = givenMtnEnvironmentClient(
                givenMtnSharedEnvironment({
                    ...givenMtnLegacyCredentials(),
                    MTN_API_USER_ID: undefined,
                    MTN_API_USER_API_KEY: undefined,
                    MTN_CALLBACK_HOST: 'callbacks.example.test',
                }),
            )
            Object.assign(process.env, {
                MTN_API_USER_ID: 'changed-user',
                MTN_API_USER_API_KEY: 'changed-api-key',
                MTN_API_COLLECTIONS_SUBSCRIPTION_KEY: 'changed-collection-subscription',
                MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY: 'changed-payout-subscription',
                MTN_CALLBACK_HOST: 'changed.example.test',
            })
            const apiUserId = givenMtnSandboxApiUserId()
            dependencies.fetch
                .mockResolvedValueOnce(new Response(null, { status: 201 }))
                .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

            await expect(client.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')
            await expectMtnAuthenticationUnavailable(client.getAccessToken(type))

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSandboxApiUserRequest(apiUserId, 'callbacks.example.test', subscriptionKey),
                givenMtnSandboxApiKeyRequest(apiUserId, subscriptionKey),
            ])
        })

        it.each([undefined, '', 'invalid key', 'invalid\u0000key'])(
            'rejects product provisioning subscription case %# without borrowing a key or blocking the other product',
            async (productSubscriptionKey) => {
                const { client, dependencies } = givenMtnEnvironmentClient(
                    givenMtnSharedEnvironment({
                        ...givenMtnLegacyCredentials(),
                        [subscriptionField]: productSubscriptionKey,
                    }),
                )
                const error = new ServiceUnavailableError('mtn sandbox provisioning is not configured')
                const apiUserId = givenMtnSandboxApiUserId()

                await expectMtnSandboxProvisioningError(client.createSandboxApiUser(type, apiUserId), error)
                await expectMtnSandboxProvisioningError(client.createSandboxApiKey(type, apiUserId), error)

                expect(dependencies.fetch.mock.calls).toStrictEqual([])
                dependencies.fetch
                    .mockResolvedValueOnce(new Response(null, { status: 201 }))
                    .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

                await expect(client.createSandboxApiUser(otherType, apiUserId)).resolves.toStrictEqual({ apiUserId })
                await expect(client.createSandboxApiKey(otherType, apiUserId)).resolves.toBe('fixture-api-key')
                await expectMtnSandboxProvisioningError(client.createSandboxApiUser(type, apiUserId), error)
                await expectMtnSandboxProvisioningError(client.createSandboxApiKey(type, apiUserId), error)

                expect(dependencies.fetch.mock.calls).toStrictEqual([
                    givenMtnSandboxApiUserRequest(apiUserId, undefined, givenMtnProductSubscriptionKey(otherType)),
                    givenMtnSandboxApiKeyRequest(apiUserId, givenMtnProductSubscriptionKey(otherType)),
                ])
            },
        )

        it('snapshots explicit product credentials and provisioning settings independently of env', async () => {
            const params: MtnClientParams = {
                environment: 'sandbox',
                callbackHost: 'explicit.example.test',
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
            params.environment = 'production'
            params.callbackHost = 'changed.example.test'
            Object.assign(params[type]!, { userId: '', credential: '', subscriptionKey: '' })
            const apiUserId = givenMtnSandboxApiUserId()
            const error = new ServiceUnavailableError('mtn sandbox provisioning is not configured')
            await expectMtnProductUnavailable(client, otherType, givenMtnSharedPaymentInput())
            await expectMtnSandboxProvisioningError(client.createSandboxApiUser(otherType, apiUserId), error)
            await expectMtnSandboxProvisioningError(client.createSandboxApiKey(otherType, apiUserId), error)
            expect(dependencies.fetch.mock.calls).toStrictEqual([])
            dependencies.fetch
                .mockResolvedValueOnce(givenMtnTokenResponse())
                .mockResolvedValueOnce(new Response(null, { status: 201 }))
                .mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

            await expect(client.getAccessToken(type)).resolves.toBe('access-token')
            await expect(client.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({ apiUserId })
            await expect(client.createSandboxApiKey(type, apiUserId)).resolves.toBe('fixture-api-key')

            expect(dependencies.fetch.mock.calls).toStrictEqual([
                givenMtnSharedTokenRequest(type, 'sandbox', 'explicit-user', 'explicit-key', 'explicit-subscription'),
                givenMtnSandboxApiUserRequest(apiUserId, 'explicit.example.test', 'explicit-subscription'),
                givenMtnSandboxApiKeyRequest(apiUserId, 'explicit-subscription'),
            ])
        })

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
