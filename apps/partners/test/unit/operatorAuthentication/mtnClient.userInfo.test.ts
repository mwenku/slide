import { NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import type { MtnClientParams } from '../../../src/clients/mtn/mtnClient'
import { expectUserInfoError, givenMtnBasicUserInfo } from '../users/givenUserInfo'
import { givenMtnClient, givenMtnClientParams, givenMtnTokenResponse } from './givenMtnClient'
import { givenOperatorTokenStream } from './givenOperatorToken'

const userInfoFields = ['given_name', 'family_name', 'birthdate', 'locale', 'gender', 'status']

function givenMtnUserInfoResponse(user: unknown = givenMtnBasicUserInfo()) {
    return new Response(JSON.stringify(user))
}

function givenMtnUserInfoClient() {
    const fixture = givenMtnClient()
    fixture.fetch.mockResolvedValueOnce(givenMtnTokenResponse())
    return fixture
}

function givenMtnTokenRequest(environment = 'sandbox', type = 'collection', signal: unknown = expect.any(AbortSignal)) {
    const sandbox = environment === 'sandbox'
    const collection = type === 'collection'
    const baseUrl = sandbox ? 'https://sandbox.momodeveloper.mtn.com' : 'https://momoapi.momo.africa'
    return [
        `${baseUrl}/${collection ? 'collection' : 'disbursement'}/token${sandbox ? '/' : ''}`,
        {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                Authorization: collection ? 'Basic dXNlcjpwYXNzd29yZA==' : 'Basic YWRtaW46c2VjcmV0',
                'Ocp-Apim-Subscription-Key': `${type}-subscription-key`,
                'X-Target-Environment': sandbox ? 'sandbox' : 'mtnzambia',
            },
            redirect: 'error',
            cache: 'no-store',
            signal,
        },
    ]
}

function givenMtnUserInfoRequest(
    phoneNumber = '260961234567',
    environment = 'sandbox',
    accessToken = 'access-token',
    signal: unknown = expect.any(AbortSignal),
) {
    const sandbox = environment === 'sandbox'
    const baseUrl = sandbox ? 'https://sandbox.momodeveloper.mtn.com' : 'https://momoapi.momo.africa'
    return [
        `${baseUrl}/collection/v1_0/accountholder/MSISDN/${phoneNumber}/basicuserinfo`,
        {
            method: 'GET',
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${accessToken}`,
                'Ocp-Apim-Subscription-Key': 'collection-subscription-key',
                'X-Target-Environment': sandbox ? 'sandbox' : 'mtnzambia',
            },
            redirect: 'error',
            cache: 'no-store',
            signal,
        },
    ]
}

async function expectMtnUserInfoUnavailable(result: Promise<unknown>) {
    await expectUserInfoError(result, new ServiceUnavailableError('mtn user information request failed'))
}

describe('MtnClient.getBasicUserInfo', () => {
    it.each(['sandbox', 'production'])(
        'sends exact %s collection requests and reuses configured credentials and token',
        async (environment) => {
            const { client, fetch } = givenMtnClient(givenMtnClientParams({ environment, payout: undefined }))
            const user = givenMtnBasicUserInfo()
            const signals = [new AbortController().signal, new AbortController().signal, new AbortController().signal]
            const timeout = jest
                .fn<AbortSignal, [number]>()
                .mockReturnValueOnce(signals[0])
                .mockReturnValueOnce(signals[1])
                .mockReturnValueOnce(signals[2])
            const originalTimeout = AbortSignal.timeout
            fetch
                .mockResolvedValueOnce(givenMtnTokenResponse())
                .mockResolvedValueOnce(givenMtnUserInfoResponse(user))
                .mockResolvedValueOnce(givenMtnUserInfoResponse({}))
            AbortSignal.timeout = timeout
            try {
                await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(user)
                await expect(client.getBasicUserInfo('260761234567')).resolves.toStrictEqual({})

                expect(timeout.mock.calls).toStrictEqual([[10000], [10000], [10000]])
                expect(fetch.mock.calls).toStrictEqual([
                    givenMtnTokenRequest(environment, 'collection', signals[0]),
                    givenMtnUserInfoRequest('260961234567', environment, 'access-token', signals[1]),
                    givenMtnUserInfoRequest('260761234567', environment, 'access-token', signals[2]),
                ])
            } finally {
                AbortSignal.timeout = originalTimeout
            }
        },
    )

    it('requests a collection token instead of reusing a payout token', async () => {
        const { client, fetch } = givenMtnClient()
        fetch
            .mockResolvedValueOnce(givenMtnTokenResponse('payout-token'))
            .mockResolvedValueOnce(givenMtnTokenResponse())
            .mockResolvedValueOnce(givenMtnUserInfoResponse())

        await expect(client.getAccessToken('payout')).resolves.toBe('payout-token')
        await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(givenMtnBasicUserInfo())

        expect(fetch.mock.calls).toStrictEqual([
            givenMtnTokenRequest('sandbox', 'payout'),
            givenMtnTokenRequest(),
            givenMtnUserInfoRequest(),
        ])
    })

    it('refreshes an expired collection token before the next lookup', async () => {
        const { client, fetch, advanceTime } = givenMtnUserInfoClient()
        fetch
            .mockResolvedValueOnce(givenMtnUserInfoResponse())
            .mockResolvedValueOnce(givenMtnTokenResponse('refreshed-token'))
            .mockResolvedValueOnce(givenMtnUserInfoResponse({}))

        await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(givenMtnBasicUserInfo())
        advanceTime(3_570_000)
        await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual({})

        expect(fetch.mock.calls).toStrictEqual([
            givenMtnTokenRequest(),
            givenMtnUserInfoRequest(),
            givenMtnTokenRequest(),
            givenMtnUserInfoRequest('260961234567', 'sandbox', 'refreshed-token'),
        ])
    })

    it.each(['12345', '123456789012345', '00000', '260971234567'])(
        'accepts API MSISDN %s without applying endpoint routing rules',
        async (phoneNumber) => {
            const { client, fetch } = givenMtnUserInfoClient()
            fetch.mockResolvedValueOnce(givenMtnUserInfoResponse())

            await expect(client.getBasicUserInfo(phoneNumber)).resolves.toStrictEqual(givenMtnBasicUserInfo())

            expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest(phoneNumber)])
        },
    )

    it.each(['', '1234', '1234567890123456', '+260961234567', '26096a234567', '260961234567/extra'])(
        'rejects invalid API MSISDN %p without HTTP requests',
        async (phoneNumber) => {
            const { client, fetch } = givenMtnClient()

            await expectUserInfoError(
                client.getBasicUserInfo(phoneNumber),
                new ValidationError({ phoneNumber: ['Invalid string: must match pattern /^\\d{5,15}$/'] }),
            )

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it.each(['260961234567\n', '260761234567\r'])(
        'rejects a trailing line ending in API MSISDN %p without HTTP requests',
        async (phoneNumber) => {
            const { client, fetch } = givenMtnClient()

            await expectUserInfoError(
                client.getBasicUserInfo(phoneNumber),
                new ValidationError({
                    phoneNumber: ['Invalid string: must match pattern /^\\d{5,15}$/', 'Invalid input'],
                }),
            )

            expect(fetch.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { phoneNumber: undefined, received: 'undefined' },
        { phoneNumber: null, received: 'null' },
        { phoneNumber: 260961234567, received: 'number' },
        { phoneNumber: {}, received: 'object' },
    ])('rejects a $received API MSISDN without HTTP requests', async ({ phoneNumber, received }) => {
        const { client, fetch } = givenMtnClient()

        await expectUserInfoError(
            client.getBasicUserInfo(phoneNumber as string),
            new ValidationError({ phoneNumber: [`Invalid input: expected string, received ${received}`] }),
        )

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([
        givenMtnClientParams({ environment: 'staging' }),
        givenMtnClientParams({ collection: undefined }),
        ...['userId', 'credential', 'subscriptionKey'].map((field) => {
            const params = givenMtnClientParams()
            return { ...params, collection: { ...params.collection, [field]: '' } } as MtnClientParams
        }),
    ])('preserves authentication configuration failure %# without HTTP requests', async (params) => {
        const { client, fetch } = givenMtnClient(params)

        await expectUserInfoError(
            client.getBasicUserInfo('260961234567'),
            new ServiceUnavailableError('mtn authentication is not configured'),
        )

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('preserves a failed collection-token request without requesting user information', async () => {
        const { client, fetch } = givenMtnClient()
        fetch.mockResolvedValueOnce(new Response('fixture-upstream-secret', { status: 401 }))

        await expectUserInfoError(
            client.getBasicUserInfo('260961234567'),
            new ServiceUnavailableError('mtn authentication failed'),
        )

        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest()])
    })

    it.each([{}, ...userInfoFields.map((field) => ({ [field]: '' }))])(
        'accepts optional string fields and empty user information case %#',
        async (user) => {
            const { client, fetch } = givenMtnUserInfoClient()
            fetch.mockResolvedValueOnce(givenMtnUserInfoResponse(user))

            await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(user)

            expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
        },
    )

    it('strips all unknown fields while preserving the complete basic-user whitelist', async () => {
        const { client, fetch } = givenMtnUserInfoClient()
        const user = givenMtnBasicUserInfo()
        fetch.mockResolvedValueOnce(
            givenMtnUserInfoResponse({
                ...user,
                sub: 'fixture-subject',
                name: 'fixture-full-name',
                updated_at: 123,
                credentials: { token: 'fixture-upstream-secret' },
            }),
        )

        await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(user)

        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })

    it.each(userInfoFields.flatMap((field) => [null, 123, false, {}, []].map((value) => ({ field, value }))))(
        'sanitizes invalid known field $field case %#',
        async ({ field, value }) => {
            const { client, fetch } = givenMtnUserInfoClient()
            fetch.mockResolvedValueOnce(givenMtnUserInfoResponse({ [field]: value }))

            await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

            expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
        },
    )

    it.each([null, [], 'fixture-upstream-secret', 123, false])('sanitizes invalid response %p', async (user) => {
        const { client, fetch } = givenMtnUserInfoClient()
        fetch.mockResolvedValueOnce(givenMtnUserInfoResponse(user))

        await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })

    it.each([201, 202, 302, 400, 401, 403, 429, 500, 503])(
        'cancels HTTP %i and returns a sanitized error without retries',
        async (status) => {
            const { client, fetch } = givenMtnUserInfoClient()
            const { response, cancel } = givenOperatorTokenStream([], { open: true, status })
            fetch.mockResolvedValueOnce(response)

            await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
        },
    )

    it('cancels HTTP 404 and returns NotFound without retries', async () => {
        const { client, fetch } = givenMtnUserInfoClient()
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status: 404 })
        fetch.mockResolvedValueOnce(response)

        await expectUserInfoError(client.getBasicUserInfo('260961234567'), new NotFoundError())

        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })

    it.each([new Error('fixture-upstream-secret'), new DOMException('fixture-upstream-secret', 'TimeoutError')])(
        'sanitizes transport failure %p without retries',
        async (error) => {
            const { client, fetch } = givenMtnUserInfoClient()
            fetch.mockRejectedValueOnce(error)

            await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

            expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
        },
    )

    it.each([
        { name: 'missing body', response: () => new Response(null) },
        { name: 'malformed JSON', response: () => new Response('{') },
    ])('sanitizes $name and releases the reader', async ({ response }) => {
        const { client, fetch } = givenMtnUserInfoClient()
        const userInfoResponse = response()
        fetch.mockResolvedValueOnce(userInfoResponse)

        await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

        expect(userInfoResponse.body?.locked ?? false).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })

    it('reads a valid response at the 65536-byte limit', async () => {
        const { client, fetch } = givenMtnUserInfoClient()
        const user = { given_name: 'a'.repeat(65536 - JSON.stringify({ given_name: '' }).length) }
        const bytes = new TextEncoder().encode(JSON.stringify(user))
        const { response, cancel } = givenOperatorTokenStream([bytes.subarray(0, 32768), bytes.subarray(32768)])
        fetch.mockResolvedValueOnce(response)

        await expect(client.getBasicUserInfo('260961234567')).resolves.toStrictEqual(user)

        expect(bytes.byteLength).toBe(65536)
        expect(cancel.mock.calls).toStrictEqual([])
        expect(response.body!.locked).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })

    it('cancels an oversized response and releases the reader without retries', async () => {
        const { client, fetch } = givenMtnUserInfoClient()
        const { response, cancel } = givenOperatorTokenStream([new Uint8Array(65537)], { open: true })
        fetch.mockResolvedValueOnce(response)

        await expectMtnUserInfoUnavailable(client.getBasicUserInfo('260961234567'))

        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(response.body!.locked).toBe(false)
        expect(fetch.mock.calls).toStrictEqual([givenMtnTokenRequest(), givenMtnUserInfoRequest()])
    })
})
