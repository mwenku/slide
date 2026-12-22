import { ConflictError, ServiceUnavailableError, ValidationError } from '@slide/core'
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
import { givenOperatorTokenStream } from './givenOperatorToken'

describe('MtnClient sandbox provisioning', () => {
    it('constructs an unconfigured client without fetching', () => {
        const { dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ collection: { userId: '', credential: '', subscriptionKey: '' } }),
        )

        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it.each([
        'callbacks.example.test',
        'CALLBACKS.Example.TEST',
        'a-b.example.test',
        `${'a'.repeat(63)}.example.test`,
        [63, 63, 63, 61].map((length) => 'a'.repeat(length)).join('.'),
    ])('creates a user with the exact callback host %p and discards the response', async (providerCallbackHost) => {
        const { client, dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ callbackHost: providerCallbackHost }),
        )
        const apiUserId = givenMtnSandboxApiUserId()
        const { response, cancel } = givenOperatorTokenStream([Buffer.from('fixture-upstream-secret')], {
            open: true,
            status: 201,
        })
        dependencies.fetch.mockResolvedValueOnce(response)

        await expect(client.createSandboxApiUser('collection', apiUserId)).resolves.toStrictEqual({ apiUserId })

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenMtnSandboxApiUserRequest(apiUserId, providerCallbackHost),
        ])
        expect(dependencies.fetch.mock.calls[0][1]!.signal!.aborted).toBe(false)
        expect(cancel.mock.calls).toStrictEqual([[undefined]])
    })

    it('sends an empty JSON object when the callback host is omitted', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch.mockResolvedValueOnce(new Response(null, { status: 201 }))

        await expect(client.createSandboxApiUser('collection', apiUserId)).resolves.toStrictEqual({ apiUserId })

        expect(dependencies.fetch.mock.calls).toStrictEqual([givenMtnSandboxApiUserRequest(apiUserId)])
    })

    it('keeps successful user creation safe when discarding its body fails', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status: 201 })
        cancel.mockRejectedValueOnce(new Error('fixture-upstream-secret'))
        dependencies.fetch.mockResolvedValueOnce(response)

        await expect(client.createSandboxApiUser('collection', givenMtnSandboxApiUserId())).resolves.toStrictEqual({
            apiUserId: givenMtnSandboxApiUserId(),
        })
        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each([
        '',
        ' ',
        '\t',
        'localhost',
        '127.0.0.1',
        '[::1]',
        'https://callbacks.example.test',
        'http://callbacks.example.test',
        'callbacks.example.test:443',
        'callbacks.example.test/',
        'callbacks.example.test/path',
        'callbacks.example.test?secret=fixture',
        'callbacks.example.test#fixture',
        'user@callbacks.example.test',
        ' callbacks.example.test',
        'callbacks.example.test ',
        'callbacks.example.test\n',
        'callbacks.example.test\r',
        'callbacks.example.test\r\n',
        'call\tbacks.example.test',
        'callbacks.éxample.test',
        'callback_host.example.test',
        '-callbacks.example.test',
        'callbacks-.example.test',
        'callbacks..example.test',
        'callbacks.example.test.',
        'callbacks.example.123',
        `${'a'.repeat(64)}.example.test`,
    ])('rejects an explicitly invalid callback host %p without fetching', async (providerCallbackHost) => {
        const { client, dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ callbackHost: providerCallbackHost }),
        )

        await expectMtnSandboxProvisioningError(
            client.createSandboxApiUser('collection', givenMtnSandboxApiUserId()),
            new ValidationError({
                providerCallbackHost: ['Expected a hostname without a scheme, port, or path'],
            }),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('rejects a callback host above the 253 character limit without fetching', async () => {
        const providerCallbackHost = [63, 63, 63, 62].map((length) => 'a'.repeat(length)).join('.')
        const { client, dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ callbackHost: providerCallbackHost }),
        )

        await expectMtnSandboxProvisioningError(
            client.createSandboxApiUser('collection', givenMtnSandboxApiUserId()),
            new ValidationError({
                providerCallbackHost: ['Too big: expected string to have <=253 characters'],
            }),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('requests an API key without a body, reference header, or bearer credential', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const apiUserId = givenMtnSandboxApiUserId()
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expect(client.createSandboxApiKey('collection', apiUserId)).resolves.toBe('fixture-api-key')

        expect(dependencies.fetch.mock.calls).toStrictEqual([givenMtnSandboxApiKeyRequest(apiUserId)])
        expect(dependencies.fetch.mock.calls[0][1]!.signal!.aborted).toBe(false)
    })

    it.each([
        '!',
        '~',
        'fixture.api_key:[]{}!~=/+==',
        'a'.repeat(4096),
        Array.from({ length: 94 }, (_, index) => String.fromCharCode(index + 33)).join(''),
    ])('returns a printable API key unchanged for case %#', async (apiKey) => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse(apiKey))

        await expect(client.createSandboxApiKey('collection', givenMtnSandboxApiUserId())).resolves.toBe(apiKey)
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('rejects unknown API key response fields without logging secrets or retrying', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const apiUserId = givenMtnSandboxApiUserId()
        const request = givenMtnSandboxApiKeyRequest(apiUserId)
        dependencies.fetch.mockResolvedValueOnce(
            new Response(JSON.stringify({ apiKey: 'fixture-api-key', secret: 'fixture-upstream-secret' }), {
                status: 201,
            }),
        )

        await expectMtnSandboxSafeLogs(async () => {
            await expectMtnSandboxProvisioningError(client.createSandboxApiKey('collection', apiUserId))
        })
        expect(dependencies.fetch.mock.calls).toStrictEqual([request])

        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())
        await expect(client.createSandboxApiKey('collection', apiUserId)).resolves.toBe('fixture-api-key')
        expect(dependencies.fetch.mock.calls).toStrictEqual([request, request])
    })

    it.each([
        null,
        '',
        ' ',
        '\n',
        'fixture-upstream-secret',
        '{"apiKey":"fixture-upstream-secret"',
        'null',
        '[]',
        '"fixture-upstream-secret"',
        '1',
        '{}',
        '{"access_token":"fixture-upstream-secret"}',
    ])('redacts a malformed API key response %p without retrying', async (body) => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockResolvedValueOnce(new Response(body, { status: 201 }))

        await expectMtnSandboxSafeLogs(async () => {
            await expectMtnSandboxProvisioningError(
                client.createSandboxApiKey('collection', givenMtnSandboxApiUserId()),
            )
        })
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each(
        [
            null,
            1,
            true,
            [],
            {},
            '',
            'a'.repeat(4097),
            'fixture key',
            ' fixture-key',
            'fixture-key ',
            'fixture\tkey',
            'fixture\nkey',
            'fixture-key\n',
            'fixture-key\r',
            'fixture-key\r\n',
            'fixture\u0000key',
            'fixture\u001fkey',
            'fixture\u007fkey',
            'fixture\u0085key',
            'fixture-é',
        ].map((apiKey) => ({ apiKey })),
    )('rejects an invalid API key for case %# with a safe error', async ({ apiKey }) => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse(apiKey))

        await expectMtnSandboxProvisioningError(client.createSandboxApiKey('collection', givenMtnSandboxApiUserId()))
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('reads JSON split across chunks at exactly 65536 bytes and releases the reader', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const json = '{"apiKey":"fixture-api-key"}'
        const body = Buffer.from(json + ' '.repeat(65536 - Buffer.byteLength(json)))
        const { response, cancel } = givenOperatorTokenStream(
            [body.subarray(0, 1), body.subarray(1, 65535), body.subarray(65535)],
            { status: 201 },
        )
        dependencies.fetch.mockResolvedValueOnce(response)

        await expect(client.createSandboxApiKey('collection', givenMtnSandboxApiUserId())).resolves.toBe(
            'fixture-api-key',
        )
        expect(response.body!.locked).toBe(false)
        expect(cancel.mock.calls).toStrictEqual([])
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each(['single chunk', 'multiple chunks', 'UTF-8 bytes'])(
        'cancels oversized API key JSON measured in %s',
        async (shape) => {
            const { client, dependencies } = givenMtnSandboxClient()
            const json = '{"apiKey":"fixture-api-key"}'
            const body =
                shape === 'UTF-8 bytes'
                    ? Buffer.from(JSON.stringify({ apiKey: 'fixture-api-key', padding: 'é'.repeat(32768) }))
                    : Buffer.from(json + ' '.repeat(65537 - Buffer.byteLength(json)))
            const chunks = shape === 'multiple chunks' ? [body.subarray(0, 65536), body.subarray(65536)] : [body]
            const { response, cancel } = givenOperatorTokenStream(chunks, { open: true, status: 201 })
            dependencies.fetch.mockResolvedValueOnce(response)

            await expectMtnSandboxProvisioningError(
                client.createSandboxApiKey('collection', givenMtnSandboxApiUserId()),
            )
            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(response.body!.locked).toBe(false)
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        },
    )

    it('redacts stream read errors and releases the reader', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const response = new Response(
            new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.error(new Error('fixture-upstream-secret'))
                },
            }),
            { status: 201 },
        )
        dependencies.fetch.mockResolvedValueOnce(response)

        await expectMtnSandboxProvisioningError(client.createSandboxApiKey('collection', givenMtnSandboxApiUserId()))
        expect(response.body!.locked).toBe(false)
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })
})

describe.each(['createSandboxApiUser', 'createSandboxApiKey'] as const)('%s safeguards', (operation) => {
    it.each([
        '',
        'invalid',
        '00000000-0000-0000-0000-000000000000',
        '00000000-0000-1000-8000-000000000001',
        '00000000-0000-5000-8000-000000000001',
        '00000000-0000-4000-7000-000000000001',
        '00000000-0000-4000-c000-000000000001',
        '00000000000040008000000000000001',
        '00000000-0000-4000-8000-000000000001/apikey',
        ' 00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000001\n',
    ])('rejects a non UUIDv4 reference %p without fetching', async (apiUserId) => {
        const { client, dependencies } = givenMtnSandboxClient()

        await expectMtnSandboxProvisioningError(
            client[operation]('collection', apiUserId),
            new ValidationError({ apiUserId: ['Invalid UUID'] }),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('preserves an explicitly supplied uppercase UUIDv4', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const apiUserId = 'ABCDEFAB-CDEF-4ABC-8ABC-ABCDEFABCDEF'
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())

        await expect(client[operation]('collection', apiUserId)).resolves.toStrictEqual(
            operation === 'createSandboxApiUser' ? { apiUserId } : 'fixture-api-key',
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            operation === 'createSandboxApiUser'
                ? givenMtnSandboxApiUserRequest(apiUserId)
                : givenMtnSandboxApiKeyRequest(apiUserId),
        ])
    })

    it.each([
        '',
        ' ',
        'fixture subscription',
        'fixture\tkey',
        'fixture\nkey',
        'fixture-key\n',
        'fixture\r\nkey',
        'fixture\u0000key',
        'fixture\u007fkey',
        'fixture\u0085key',
    ])('rejects an unsafe subscription key for case %# without fetching', async (subscriptionKey) => {
        const { client, dependencies } = givenMtnSandboxClient(
            givenMtnSandboxParams({ collection: { userId: '', credential: '', subscriptionKey } }),
        )

        await expectMtnSandboxProvisioningError(
            client[operation]('collection', givenMtnSandboxApiUserId()),
            new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
        )
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })

    it('uses a ten second timeout and the returned abort signal', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const originalTimeout = AbortSignal.timeout
        const signal = new AbortController().signal
        const timeout = jest.fn<AbortSignal, [number]>().mockReturnValueOnce(signal)
        AbortSignal.timeout = timeout
        dependencies.fetch.mockResolvedValueOnce(givenMtnSandboxApiKeyResponse())
        try {
            await expect(client[operation]('collection', givenMtnSandboxApiUserId())).resolves.toStrictEqual(
                operation === 'createSandboxApiUser' ? { apiUserId: givenMtnSandboxApiUserId() } : 'fixture-api-key',
            )
            expect(timeout.mock.calls).toStrictEqual([[10000]])
            expect(dependencies.fetch.mock.calls[0][1]!.signal).toBe(signal)
        } finally {
            AbortSignal.timeout = originalTimeout
        }
    })

    it.each([200, 202, 203, 206, 300, 301, 302, 303, 307, 308, 400, 401, 403, 404, 408, 422, 429, 500, 502, 503, 504])(
        'rejects HTTP %s and cancels its body without retrying',
        async (status) => {
            const { client, dependencies } = givenMtnSandboxClient()
            const { response, cancel } = givenOperatorTokenStream([Buffer.from('fixture-upstream-secret')], {
                open: true,
                status,
            })
            dependencies.fetch.mockResolvedValueOnce(response)

            await expectMtnSandboxSafeLogs(async () => {
                await expectMtnSandboxProvisioningError(client[operation]('collection', givenMtnSandboxApiUserId()))
            })
            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        },
    )

    it.each([204, 304])('rejects bodyless HTTP %s without retrying', async (status) => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockResolvedValueOnce(new Response(null, { status }))

        await expectMtnSandboxProvisioningError(client[operation]('collection', givenMtnSandboxApiUserId()))
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each([false, true])(
        'preserves a safe duplicate conflict when cancellation fails: %s',
        async (cancellationFails) => {
            const { client, dependencies } = givenMtnSandboxClient()
            const { response, cancel } = givenOperatorTokenStream([Buffer.from('fixture-upstream-secret')], {
                open: true,
                status: 409,
            })
            if (cancellationFails) cancel.mockRejectedValueOnce(new Error('fixture-upstream-secret'))
            dependencies.fetch.mockResolvedValueOnce(response)

            await expectMtnSandboxProvisioningError(
                client[operation]('collection', givenMtnSandboxApiUserId()),
                new ConflictError('MTN sandbox resource already exists'),
            )
            expect(cancel.mock.calls).toStrictEqual([[undefined]])
            expect(dependencies.fetch).toHaveBeenCalledTimes(1)
        },
    )

    it('redacts upstream errors even when cancellation fails', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status: 500 })
        cancel.mockRejectedValueOnce(new Error('fixture-upstream-secret'))
        dependencies.fetch.mockResolvedValueOnce(response)

        await expectMtnSandboxProvisioningError(client[operation]('collection', givenMtnSandboxApiUserId()))
        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it.each([
        new Error('fixture-upstream-secret'),
        new TypeError('fixture-subscription-secret'),
        new DOMException('fixture-timeout-secret', 'TimeoutError'),
        new DOMException('fixture-abort-secret', 'AbortError'),
    ])('redacts a transport rejection for case %# without retrying', async (error) => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockRejectedValueOnce(error)

        await expectMtnSandboxSafeLogs(async () => {
            await expectMtnSandboxProvisioningError(client[operation]('collection', givenMtnSandboxApiUserId()))
        })
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('redacts a synchronous fetch failure without retrying', async () => {
        const { client, dependencies } = givenMtnSandboxClient()
        dependencies.fetch.mockImplementationOnce(() => {
            throw new Error('fixture-upstream-secret')
        })

        await expectMtnSandboxProvisioningError(client[operation]('collection', givenMtnSandboxApiUserId()))
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })
})
