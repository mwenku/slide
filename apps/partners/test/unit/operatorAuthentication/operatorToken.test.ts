import { logger } from '../../../src/logger'
import {
    expectOperatorTokenError,
    givenOperatorToken,
    givenOperatorTokenBody,
    givenOperatorTokenRequest,
    givenOperatorTokenResponse,
    givenOperatorTokenStream,
    givenPendingOperatorTokenResponse,
} from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

beforeEach(() => {
    jest.resetAllMocks()
})

describe('OperatorToken', () => {
    it('accepts the native MTN access_token type and caches its token', async () => {
        const { client, dependencies } = givenOperatorToken(givenOperatorTokenRequest(), 'mtn')
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse({ token_type: 'access_token' }))

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        expect(mockedLogger.log.mock.calls).toStrictEqual([[{ message: 'Requesting operator token', operator: 'mtn' }]])
        expect(mockedLogger.log.mock.invocationCallOrder[0]).toBeLessThan(
            dependencies.fetch.mock.invocationCallOrder[0],
        )
        expect(mockedLogger.debug.mock.calls).toStrictEqual([
            [{ message: 'Operator token cached', operator: 'mtn' }],
            [{ message: 'Using cached operator token', operator: 'mtn' }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
    })

    it('rejects the MTN token type for Airtel without caching it', async () => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ token_type: 'access_token' }))
            .mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('posts the complete configured request with a real abort signal and caches the returned token', async () => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://tokens.operator.example.test/oauth/token?profile=fixture',
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        Authorization: 'Basic fixture-credentials',
                    },
                    body: '{"grant_type":"client_credentials"}',
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
        expect(dependencies.fetch.mock.calls[0][1]!.signal!.aborted).toBe(false)
    })

    it('omits an absent request body and preserves configured headers and URL normalization', async () => {
        const request = {
            url: 'HTTPS://TOKENS.OPERATOR.EXAMPLE.TEST',
            headers: { Accept: 'application/vnd.fixture+json' },
        }
        const { client, dependencies } = givenOperatorToken(request)
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://tokens.operator.example.test/',
                {
                    method: 'POST',
                    headers: { Accept: 'application/vnd.fixture+json' },
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it('preserves an empty request body and an empty header record', async () => {
        const { client, dependencies } = givenOperatorToken(givenOperatorTokenRequest({ headers: {}, body: '' }))
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://tokens.operator.example.test/oauth/token?profile=fixture',
                {
                    method: 'POST',
                    headers: { Accept: 'application/json' },
                    body: '',
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it.each([
        { name: 'unknown request field', overrides: { unexpected: 'fixture-secret' } },
        { name: 'missing header record', overrides: { headers: undefined } },
        { name: 'null header record', overrides: { headers: null } },
        { name: 'nonstring header value', overrides: { headers: { Authorization: 123 } } },
        { name: 'nonstring body', overrides: { body: 123 } },
        { name: 'null body', overrides: { body: null } },
        { name: 'nonstring URL', overrides: { url: 123 } },
    ])('rejects $name with a safe configuration error before fetching', async ({ overrides }) => {
        const request = givenOperatorTokenRequest()
        Object.assign(request, overrides)
        const { client, dependencies } = givenOperatorToken(request)

        await expectOperatorTokenError(client.getAccessToken(), 'airtel authentication is not configured')
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [{ message: 'Operator token configuration rejected', operator: 'airtel' }],
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
    })

    it.each(['airtel', 'mtn'] as const)(
        'rejects unknown %s token response fields without caching them',
        async (operator) => {
            const { client, dependencies } = givenOperatorToken(givenOperatorTokenRequest(), operator)
            dependencies.fetch
                .mockResolvedValueOnce(givenOperatorTokenResponse({ unexpected: 'fixture-private-token' }))
                .mockResolvedValueOnce(givenOperatorTokenResponse())

            await expectOperatorTokenError(client.getAccessToken(), `${operator} authentication failed`)
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
            await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
            await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
            expect(dependencies.fetch).toHaveBeenCalledTimes(2)
            expect(mockedLogger.warn.mock.calls).toStrictEqual([
                [{ message: 'Operator token response schema rejected', operator }],
            ])
            expect(mockedLogger.error.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { name: 'bearer alphabet and terminal padding', overrides: { access_token: 'a.b_c~d+e/f-g==' } },
        { name: 'maximum token length', overrides: { access_token: 'a'.repeat(16384) } },
        { name: 'case insensitive bearer type', overrides: { token_type: 'bEaReR' } },
        { name: 'minimum numeric lifetime', overrides: { expires_in: 1 } },
        { name: 'maximum numeric lifetime', overrides: { expires_in: 31536000 } },
        { name: 'minimum integer string lifetime', overrides: { expires_in: '1' } },
        { name: 'maximum integer string lifetime', overrides: { expires_in: '31536000' } },
    ])('accepts $name', async ({ overrides }) => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse(overrides))

        await expect(client.getAccessToken()).resolves.toBe(givenOperatorTokenBody(overrides).access_token)
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each([
        { name: 'missing body', body: null },
        { name: 'empty body', body: '' },
        { name: 'whitespace body', body: ' \n\t' },
        { name: 'non JSON body', body: 'fixture-client-secret' },
        { name: 'truncated JSON', body: '{"access_token":"fixture-private-token"' },
        { name: 'null JSON', body: 'null' },
        { name: 'array JSON', body: '[]' },
        { name: 'string JSON', body: '"fixture-private-token"' },
        { name: 'empty object', body: '{}' },
        { name: 'missing access token', body: '{"token_type":"Bearer","expires_in":3600}' },
        { name: 'missing token type', body: '{"access_token":"fixture-private-token","expires_in":3600}' },
        { name: 'missing lifetime', body: '{"access_token":"fixture-private-token","token_type":"Bearer"}' },
    ])('rejects $name with a safe 503 and permits a later request', async ({ body }) => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch.mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it.each([
        { name: 'empty token', overrides: { access_token: '' } },
        { name: 'oversized token', overrides: { access_token: 'a'.repeat(16385) } },
        { name: 'numeric token', overrides: { access_token: 1 } },
        { name: 'null token', overrides: { access_token: null } },
        { name: 'space in token', overrides: { access_token: 'fixture token' } },
        { name: 'tab in token', overrides: { access_token: 'fixture\ttoken' } },
        { name: 'newline in token', overrides: { access_token: 'fixture\ntoken' } },
        { name: 'trailing newline in token', overrides: { access_token: 'fixture-token\n' } },
        { name: 'trailing line separator in token', overrides: { access_token: 'fixture-token\u2028' } },
        { name: 'trailing newline in token', overrides: { access_token: 'fixture-token\n' } },
        { name: 'carriage return in token', overrides: { access_token: 'fixture\rtoken' } },
        { name: 'trailing carriage return in token', overrides: { access_token: 'fixture-token\r' } },
        { name: 'null byte in token', overrides: { access_token: 'fixture\u0000token' } },
        { name: 'delete control in token', overrides: { access_token: 'fixture\u007ftoken' } },
        { name: 'non ASCII token', overrides: { access_token: 'fixture-é' } },
        { name: 'header punctuation in token', overrides: { access_token: 'fixture:token' } },
        { name: 'embedded padding', overrides: { access_token: 'fixture=token' } },
        { name: 'empty token type', overrides: { token_type: '' } },
        { name: 'other token type', overrides: { token_type: 'Basic' } },
        { name: 'padded token type', overrides: { token_type: 'Bearer ' } },
        { name: 'trailing newline in token type', overrides: { token_type: 'Bearer\n' } },
        { name: 'header control in token type', overrides: { token_type: 'Bearer\r\nfixture-secret' } },
        { name: 'trailing newline in token type', overrides: { token_type: 'Bearer\n' } },
        { name: 'numeric token type', overrides: { token_type: 1 } },
        { name: 'null token type', overrides: { token_type: null } },
        { name: 'zero lifetime', overrides: { expires_in: 0 } },
        { name: 'negative lifetime', overrides: { expires_in: -1 } },
        { name: 'fractional lifetime', overrides: { expires_in: 1.5 } },
        { name: 'oversized lifetime', overrides: { expires_in: 31536001 } },
        { name: 'null lifetime', overrides: { expires_in: null } },
        { name: 'boolean lifetime', overrides: { expires_in: true } },
        { name: 'empty lifetime string', overrides: { expires_in: '' } },
        { name: 'zero lifetime string', overrides: { expires_in: '0' } },
        { name: 'negative lifetime string', overrides: { expires_in: '-1' } },
        { name: 'fractional lifetime string', overrides: { expires_in: '1.5' } },
        { name: 'exponent lifetime string', overrides: { expires_in: '1e3' } },
        { name: 'signed lifetime string', overrides: { expires_in: '+1' } },
        { name: 'leading zero lifetime string', overrides: { expires_in: '01' } },
        { name: 'leading whitespace lifetime string', overrides: { expires_in: ' 1' } },
        { name: 'trailing whitespace lifetime string', overrides: { expires_in: '1 ' } },
        { name: 'trailing newline lifetime string', overrides: { expires_in: '1\n' } },
        { name: 'trailing newline lifetime string', overrides: { expires_in: '1\n' } },
        { name: 'oversized lifetime string', overrides: { expires_in: '31536001' } },
        { name: 'unbounded lifetime string', overrides: { expires_in: '9'.repeat(400) } },
    ])('rejects $name without caching the response', async ({ overrides }) => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse(overrides))
            .mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it.each([
        '',
        'invalid',
        '/oauth/token',
        'http://tokens.example.test/token',
        'ftp://tokens.example.test/token',
        'https:tokens.example.test/token',
        'https:/tokens.example.test/token',
        'https:///tokens.example.test/token',
        'https://user:fixture-secret@tokens.example.test/token',
        'https://user@tokens.example.test/token',
        'https://@tokens.example.test/token',
        'https://tokens.example.test/token#fixture-secret',
        'https://tokens.example.test/token#',
        ' https://tokens.example.test/token',
        'https://tokens.example.test/token ',
        'https://tokens.example.test/to\tken',
        'https://tokens.example.test\\token',
        'https://tokens.example.test:invalid/token',
    ])('rejects invalid token URL %p before fetching', async (url) => {
        const { client, dependencies } = givenOperatorToken(givenOperatorTokenRequest({ url }))

        await expectOperatorTokenError(client.getAccessToken(), 'airtel authentication is not configured')
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })

    it.each([300, 301, 302, 303, 307, 308, 400, 401, 403, 429, 500, 503])(
        'rejects HTTP %s and cancels its body without another fetch',
        async (status) => {
            const { client, dependencies } = givenOperatorToken()
            const { response, cancel } = givenOperatorTokenStream([Buffer.from('fixture-client-secret')], {
                open: true,
                status,
            })
            dependencies.fetch.mockResolvedValueOnce(response)

            await expectOperatorTokenError(client.getAccessToken())
            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
            expect(mockedLogger.warn.mock.calls).toStrictEqual([
                [{ message: 'Operator token HTTP response rejected', operator: 'airtel', status }],
            ])
            expect(mockedLogger.error.mock.calls).toStrictEqual([])
        },
    )

    it('rejects a bodyless HTTP 304 response without retrying the fetch', async () => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch.mockResolvedValueOnce(new Response(null, { status: 304 }))

        await expectOperatorTokenError(client.getAccessToken())
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('keeps HTTP errors safe when cancelling the response fails', async () => {
        const { client, dependencies } = givenOperatorToken()
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status: 500 })
        cancel.mockRejectedValueOnce(new Error('fixture-client-secret'))
        dependencies.fetch.mockResolvedValueOnce(response)

        await expectOperatorTokenError(client.getAccessToken())
        expect(cancel.mock.calls).toStrictEqual([[undefined]])
    })

    it.each([
        new Error('fixture-client-secret'),
        new TypeError('fixture-private-token'),
        new DOMException('fixture-timeout-secret', 'TimeoutError'),
        new DOMException('fixture-abort-secret', 'AbortError'),
    ])('sanitizes transport rejection %p and allows recovery', async (error) => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch.mockRejectedValueOnce(error).mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
        expect(mockedLogger.error.mock.calls).toStrictEqual([
            [{ message: 'Operator token request failed', operator: 'airtel' }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
    })

    it('sanitizes a synchronous fetch failure for the configured operator', async () => {
        const { client, dependencies } = givenOperatorToken(givenOperatorTokenRequest(), 'mtn')
        dependencies.fetch.mockImplementationOnce(() => {
            throw new Error('fixture-client-secret')
        })

        await expectOperatorTokenError(client.getAccessToken(), 'mtn authentication failed')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('parses JSON split across chunks at the exact 65536 byte limit and releases the reader', async () => {
        const { client, dependencies } = givenOperatorToken()
        const json = JSON.stringify(givenOperatorTokenBody())
        const body = Buffer.from(json + ' '.repeat(65536 - Buffer.byteLength(json)))
        const { response, cancel } = givenOperatorTokenStream([
            body.subarray(0, 1),
            body.subarray(1, 65535),
            body.subarray(65535),
        ])
        dependencies.fetch.mockResolvedValueOnce(response)

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(response.body!.locked).toBe(false)
        expect(cancel).not.toHaveBeenCalled()
    })

    it.each(['single chunk', 'multiple chunks', 'UTF-8 bytes'])(
        'cancels a response exceeding 65536 bytes in %s',
        async (shape) => {
            const { client, dependencies } = givenOperatorToken()
            const json = JSON.stringify(givenOperatorTokenBody())
            const body =
                shape === 'UTF-8 bytes'
                    ? Buffer.from(JSON.stringify({ ...givenOperatorTokenBody(), padding: 'é'.repeat(32768) }))
                    : Buffer.from(json + ' '.repeat(65537 - Buffer.byteLength(json)))
            const chunks = shape === 'multiple chunks' ? [body.subarray(0, 65536), body.subarray(65536)] : [body]
            const { response, cancel } = givenOperatorTokenStream(chunks, { open: true })
            dependencies.fetch.mockResolvedValueOnce(response)

            await expectOperatorTokenError(client.getAccessToken())
            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(response.body!.locked).toBe(false)
        },
    )

    it('sanitizes stream read failures and releases the reader', async () => {
        const { client, dependencies } = givenOperatorToken()
        const response = new Response(
            new ReadableStream({
                start(controller) {
                    controller.error(new Error('fixture-private-token'))
                },
            }),
        )
        dependencies.fetch.mockResolvedValueOnce(response)

        await expectOperatorTokenError(client.getAccessToken())
        expect(response.body!.locked).toBe(false)
    })

    it.each([
        { lifetime: 60, refreshAfter: 54000 },
        { lifetime: 600, refreshAfter: 570000 },
    ])('refreshes at the exact cache boundary for a $lifetime second lifetime', async ({ lifetime, refreshAfter }) => {
        const { client, dependencies, clock } = givenOperatorToken()
        const startedAt = clock.now
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ expires_in: lifetime }))
            .mockResolvedValueOnce(
                givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token', expires_in: lifetime }),
            )

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        clock.now = startedAt + refreshAfter - 1
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        clock.now += 1
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('measures expiry from request start rather than response arrival', async () => {
        const { client, dependencies, clock } = givenOperatorToken()
        const pending = givenPendingOperatorTokenResponse()
        dependencies.fetch
            .mockReturnValueOnce(pending.response)
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        const result = client.getAccessToken()
        clock.now += 89999
        pending.resolve(givenOperatorTokenResponse({ expires_in: 100 }))

        await expect(result).resolves.toBe('fixture-access-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        clock.now += 1
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it.each([54000, 60000])('rejects a token arriving after %s milliseconds without caching it', async (elapsed) => {
        const { client, dependencies, clock } = givenOperatorToken()
        const pending = givenPendingOperatorTokenResponse()
        dependencies.fetch
            .mockReturnValueOnce(pending.response)
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        const result = client.getAccessToken()
        clock.now += elapsed
        pending.resolve(givenOperatorTokenResponse({ expires_in: 60 }))

        await expectOperatorTokenError(result)
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('shares one in flight promise and caches its successful result', async () => {
        const { client, dependencies } = givenOperatorToken()
        const pending = givenPendingOperatorTokenResponse()
        dependencies.fetch.mockReturnValueOnce(pending.response)
        const first = client.getAccessToken()
        const second = client.getAccessToken()

        expect(second).toBe(first)
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Requesting operator token', operator: 'airtel' }],
        ])
        expect(mockedLogger.debug.mock.calls).toStrictEqual([
            [{ message: 'Awaiting pending operator token request', operator: 'airtel' }],
        ])
        pending.resolve(givenOperatorTokenResponse())
        await expect(Promise.all([first, second])).resolves.toStrictEqual([
            'fixture-access-token',
            'fixture-access-token',
        ])
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('rejects concurrent callers safely and clears the failed request for recovery', async () => {
        const { client, dependencies } = givenOperatorToken()
        const pending = givenPendingOperatorTokenResponse()
        dependencies.fetch.mockReturnValueOnce(pending.response).mockResolvedValueOnce(givenOperatorTokenResponse())
        const first = client.getAccessToken()
        const second = client.getAccessToken()
        const assertions = Promise.all([expectOperatorTokenError(first), expectOperatorTokenError(second)])

        expect(second).toBe(first)
        pending.reject(new Error('fixture-client-secret'))
        await assertions
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('does not reuse an expired token when refresh fails', async () => {
        const { client, dependencies, clock } = givenOperatorToken()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ expires_in: 60 }))
            .mockRejectedValueOnce(new Error('fixture-client-secret'))
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        clock.now += 54000

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(3)
    })

    it('invalidates a cached token and caches the next successful request', async () => {
        const { client, dependencies } = givenOperatorToken()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        client.invalidateAccessToken()

        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Requesting operator token', operator: 'airtel' }],
            [{ message: 'Invalidating operator token', operator: 'airtel' }],
        ])

        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('prevents an invalidated request from overwriting a newer cached token', async () => {
        const { client, dependencies } = givenOperatorToken()
        const previous = givenPendingOperatorTokenResponse()
        const current = givenPendingOperatorTokenResponse()
        dependencies.fetch.mockReturnValueOnce(previous.response).mockReturnValueOnce(current.response)
        const previousResult = client.getAccessToken()
        client.invalidateAccessToken()
        const currentResult = client.getAccessToken()

        expect(currentResult).not.toBe(previousResult)
        current.resolve(givenOperatorTokenResponse({ access_token: 'fixture-current-token' }))
        await expect(currentResult).resolves.toBe('fixture-current-token')
        previous.resolve(givenOperatorTokenResponse({ access_token: 'fixture-previous-token' }))
        await expect(previousResult).resolves.toBe('fixture-previous-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-current-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('does not clear a newer in flight request when an invalidated request fails', async () => {
        const { client, dependencies } = givenOperatorToken()
        const previous = givenPendingOperatorTokenResponse()
        const current = givenPendingOperatorTokenResponse()
        dependencies.fetch.mockReturnValueOnce(previous.response).mockReturnValueOnce(current.response)
        const previousResult = expectOperatorTokenError(client.getAccessToken())
        client.invalidateAccessToken()
        const currentResult = client.getAccessToken()
        previous.reject(new Error('fixture-client-secret'))
        await previousResult

        expect(client.getAccessToken()).toBe(currentResult)
        current.resolve(givenOperatorTokenResponse({ access_token: 'fixture-current-token' }))
        await expect(currentResult).resolves.toBe('fixture-current-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-current-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })
})
