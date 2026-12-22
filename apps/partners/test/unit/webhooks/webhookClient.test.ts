import type { LookupAddress } from 'node:dns'
import { deliverPaymentWebhook } from '../../../src/clients/webhookClient'
import { logger } from '../../../src/logger'
import { givenWebhookDelivery, givenWebhookInput } from './givenWebhookDelivery'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

const originalEncryptionKey = process.env.WEBHOOK_ENCRYPTION_KEY
const publicAddresses: LookupAddress[] = [
    { address: '93.184.216.34', family: 4 },
    { address: '8.8.8.8', family: 4 },
    { address: '100.63.255.255', family: 4 },
    { address: '100.128.0.0', family: 4 },
    { address: '172.15.255.255', family: 4 },
    { address: '172.32.0.0', family: 4 },
    { address: '192.0.1.1', family: 4 },
    { address: '198.17.255.255', family: 4 },
    { address: '198.20.0.0', family: 4 },
    { address: '2001:4860:4860::8888', family: 6 },
    { address: '2606:4700:4700::1111', family: 6 },
    { address: '2a00:1450:4001::200e', family: 6 },
]
const blockedIpv4Addresses = [
    '0.0.0.0',
    '0.255.255.255',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.0',
    '100.100.100.200',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.255',
    '169.254.0.1',
    '169.254.169.254',
    '172.16.0.0',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.0.255',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.0.1',
    '198.18.0.0',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.0',
    '239.255.255.255',
    '240.0.0.0',
    '255.255.255.255',
]
const blockedIpv6Addresses = [
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '::127.0.0.1',
    '64:ff9b::808:808',
    '100::1',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    'fec0::1',
    'ff02::1',
    '2001::1',
    '2001:2::1',
    '2001:10::1',
    '2001:20::1',
    '2001:1ff::1',
    '2001:db8::1',
    '2002:808:808::1',
    '3fff::1',
    '3fff:fff::1',
    '4000::1',
]
const blockedAddresses: LookupAddress[] = [
    ...blockedIpv4Addresses.map((address) => ({ address, family: 4 })),
    ...blockedIpv6Addresses.map((address) => ({ address, family: 6 })),
]

beforeEach(() => {
    jest.resetAllMocks()
    process.env.WEBHOOK_ENCRYPTION_KEY = '11'.repeat(32)
})

afterEach(() => {
    jest.useRealTimers()
    if (originalEncryptionKey === undefined) {
        delete process.env.WEBHOOK_ENCRYPTION_KEY
        return
    }
    process.env.WEBHOOK_ENCRYPTION_KEY = originalEncryptionKey
})

describe('deliverPaymentWebhook', () => {
    it('sends the exact signed JSON bytes and headers while retaining the original TLS hostname', async () => {
        const { dependencies, outgoingRequest, incomingResponse } = givenWebhookDelivery()

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).resolves.toBeUndefined()

        const [options] = dependencies.request.mock.calls[0]
        expect(dependencies.lookup.mock.calls).toStrictEqual([['hooks.example.com', { all: true, verbatim: true }]])
        expect(dependencies.request.mock.calls).toStrictEqual([[options, expect.any(Function)]])
        expect(options).toStrictEqual({
            protocol: 'https:',
            hostname: 'hooks.example.com',
            servername: 'hooks.example.com',
            port: 443,
            path: '/payments?source=slide',
            method: 'POST',
            agent: false,
            rejectUnauthorized: true,
            family: 4,
            timeout: 10_000,
            lookup: options.lookup,
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': 47,
                'X-Slide-Signature': 'sha256=7965cdc565d37339082ee0869ef35bad0c631f39822ff80437dc04bfaf39da4a',
                'X-Slide-Timestamp': '1700000000',
                'X-Slide-Event-Id': 'event-1',
            },
        })
        expect(outgoingRequest.end.mock.calls).toStrictEqual([
            [Buffer.from('{"paymentId":"payment-1","status":"successful"}')],
        ])
        expect(dependencies.now.mock.calls).toStrictEqual([[]])
        expect(incomingResponse.resume.mock.calls).toStrictEqual([[]])
        expect(incomingResponse.listenerCount('data')).toBe(0)
        expect(outgoingRequest.destroy).not.toHaveBeenCalled()
        expect(incomingResponse.destroy).not.toHaveBeenCalled()
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Sending payment webhook', eventId: 'event-1' }],
            [{ message: 'Payment webhook delivered', eventId: 'event-1', status: 204 }],
        ])
        expect(mockedLogger.debug.mock.calls).toStrictEqual([
            [{ message: 'Resolving payment webhook destination', eventId: 'event-1' }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
        expect(mockedLogger.log.mock.invocationCallOrder[0]).toBeLessThan(
            dependencies.request.mock.invocationCallOrder[0],
        )
    })

    it('signs and measures the exact UTF-8 bytes of a Unicode payload', async () => {
        const { dependencies, outgoingRequest } = givenWebhookDelivery()

        await deliverPaymentWebhook({ ...givenWebhookInput(), payload: { reference: 'café 🔒' } }, dependencies)

        expect(outgoingRequest.end.mock.calls).toStrictEqual([[Buffer.from('{"reference":"café 🔒"}')]])
        expect(dependencies.request.mock.calls[0][0].headers).toStrictEqual({
            'Content-Type': 'application/json',
            'Content-Length': 26,
            'X-Slide-Signature': 'sha256=33ddd03c680c15b35d221c8b57fa86fd870b33c7617c511b7e071eecaeab251d',
            'X-Slide-Timestamp': '1700000000',
            'X-Slide-Event-Id': 'event-1',
        })
    })

    it.each(publicAddresses)(
        'delivers to a public DNS answer $address and pins it for either lookup mode',
        async (address) => {
            const { dependencies } = givenWebhookDelivery(true, [address])

            await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).resolves.toBeUndefined()

            const options = dependencies.request.mock.calls[0][0]
            const callback = jest.fn()
            options.lookup!('hooks.example.com', { all: false }, callback)
            options.lookup!('hooks.example.com', { all: true }, callback)
            expect(callback.mock.calls).toStrictEqual([
                [null, address.address, address.family],
                [null, [address]],
            ])
            expect(options.family).toBe(address.family)
            expect(dependencies.lookup).toHaveBeenCalledTimes(1)
        },
    )

    it.each([publicAddresses[0], publicAddresses[9]])(
        'accepts a public literal $address without performing DNS',
        async ({ address, family }) => {
            const { dependencies } = givenWebhookDelivery()
            const hostname = family === 6 ? `[${address}]` : address

            await expect(
                deliverPaymentWebhook({ ...givenWebhookInput(), url: `https://${hostname}:8443/hook` }, dependencies),
            ).resolves.toBeUndefined()

            const options = dependencies.request.mock.calls[0][0]
            expect(dependencies.lookup).not.toHaveBeenCalled()
            expect(options.hostname).toBe(address)
            expect(options.servername).toBe('')
            expect(options.port).toBe('8443')
            expect(options.path).toBe('/hook')
            expect(options.family).toBe(family)
        },
    )

    it('pins the validated address even if the DNS answer changes after validation', async () => {
        const answers = [{ address: '93.184.216.34', family: 4 }]
        const { dependencies } = givenWebhookDelivery(true, answers)
        await deliverPaymentWebhook(givenWebhookInput(), dependencies)
        answers[0].address = '127.0.0.1'
        const callback = jest.fn()

        dependencies.request.mock.calls[0][0].lookup!('hooks.example.com', { all: true }, callback)

        expect(callback.mock.calls).toStrictEqual([[null, [{ address: '93.184.216.34', family: 4 }]]])
        expect(dependencies.lookup).toHaveBeenCalledTimes(1)
    })

    it.each(blockedAddresses)('rejects nonpublic DNS answer $address before creating a request', async (address) => {
        const { dependencies } = givenWebhookDelivery(true, [address])

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook destination is not public'),
        )
        expect(dependencies.request).not.toHaveBeenCalled()
        expect(dependencies.now).not.toHaveBeenCalled()
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [{ message: 'Payment webhook DNS destination rejected', eventId: 'event-1' }],
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
    })

    it.each(blockedAddresses)(
        'rejects nonpublic literal $address without DNS or a connection',
        async ({ address, family }) => {
            const { dependencies } = givenWebhookDelivery()
            const hostname = family === 6 ? `[${address}]` : address

            await expect(
                deliverPaymentWebhook({ ...givenWebhookInput(), url: `https://${hostname}/hook` }, dependencies),
            ).rejects.toThrow(new Error('Webhook destination is not public'))
            expect(dependencies.lookup).not.toHaveBeenCalled()
            expect(dependencies.request).not.toHaveBeenCalled()
        },
    )

    it.each<{ addresses: LookupAddress[] }>([
        { addresses: [] },
        { addresses: [publicAddresses[0], { address: '127.0.0.1', family: 4 }] },
        { addresses: [{ address: '127.0.0.1', family: 4 }, publicAddresses[0]] },
        { addresses: [publicAddresses[0], { address: '::1', family: 6 }] },
        { addresses: [publicAddresses[9], { address: '169.254.169.254', family: 4 }] },
        { addresses: [{ address: '8.8.8.8', family: 6 }] },
        { addresses: [{ address: '2001:4860::1', family: 4 }] },
        { addresses: [{ address: 'not-an-address', family: 4 }] },
        { addresses: [{ address: '2001:4860::1%eth0', family: 6 }] },
    ])('rejects empty, mixed or invalid DNS answers %j', async ({ addresses }) => {
        const { dependencies } = givenWebhookDelivery(true, addresses)

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook destination is not public'),
        )
        expect(dependencies.request).not.toHaveBeenCalled()
    })

    it('accepts mixed public IPv4 and IPv6 answers and selects one validated address', async () => {
        const { dependencies } = givenWebhookDelivery(true, [publicAddresses[9], publicAddresses[0]])

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).resolves.toBeUndefined()
        const callback = jest.fn()
        dependencies.request.mock.calls[0][0].lookup!('hooks.example.com', {}, callback)
        expect(callback.mock.calls).toStrictEqual([[null, publicAddresses[9].address, 6]])
    })

    it.each([
        '',
        'invalid',
        '/hook',
        'http://hooks.example.com/hook',
        'ftp://hooks.example.com/hook',
        'https://user:password@hooks.example.com/hook',
        'https://user@hooks.example.com/hook',
        'https://@hooks.example.com/hook',
        'https://hooks.example.com/hook#secret',
        'https://hooks.example.com/hook#',
        ' https://hooks.example.com/hook',
        'https://hooks.example.com/hook ',
        'https://[fe80::1%25eth0]/hook',
        'https:///@hooks.example.com/hook',
        'https://hooks.example.com\\hook',
    ])('rejects invalid or forbidden URL %p before DNS', async (url) => {
        const { dependencies } = givenWebhookDelivery()

        await expect(deliverPaymentWebhook({ ...givenWebhookInput(), url }, dependencies)).rejects.toThrow(
            new Error('Invalid webhook URL'),
        )
        expect(dependencies.lookup).not.toHaveBeenCalled()
        expect(dependencies.request).not.toHaveBeenCalled()
    })

    it.each(['https://2130706433/hook', 'https://0x7f000001/hook', 'https://0177.0.0.1/hook', 'https://127.1/hook'])(
        'rejects normalized private IPv4 URL %p',
        async (url) => {
            const { dependencies } = givenWebhookDelivery()

            await expect(deliverPaymentWebhook({ ...givenWebhookInput(), url }, dependencies)).rejects.toThrow(
                new Error('Webhook destination is not public'),
            )
            expect(dependencies.lookup).not.toHaveBeenCalled()
            expect(dependencies.request).not.toHaveBeenCalled()
        },
    )

    it.each(['localhost', 'localhost.', 'metadata.google.internal'])(
        'rejects private hostname %p using its actual answers',
        async (hostname) => {
            const { dependencies } = givenWebhookDelivery(true, [{ address: '169.254.169.254', family: 4 }])

            await expect(
                deliverPaymentWebhook({ ...givenWebhookInput(), url: `https://${hostname}/hook` }, dependencies),
            ).rejects.toThrow(new Error('Webhook destination is not public'))
            expect(dependencies.lookup.mock.calls).toStrictEqual([[hostname, { all: true, verbatim: true }]])
            expect(dependencies.request).not.toHaveBeenCalled()
        },
    )

    it.each([200, 204, 299])('accepts completed HTTP %p responses and clears its deadline', async (statusCode) => {
        jest.useFakeTimers()
        const { dependencies, incomingResponse } = givenWebhookDelivery()
        incomingResponse.statusCode = statusCode

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).resolves.toBeUndefined()
        expect(jest.getTimerCount()).toBe(0)
    })

    it.each([undefined, 101, 199, 300, 301, 302, 307, 308, 400, 500])(
        'rejects HTTP %p without following redirects',
        async (statusCode) => {
            const { dependencies, outgoingRequest, incomingResponse } = givenWebhookDelivery()
            incomingResponse.statusCode = statusCode

            await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
                new Error('Webhook delivery returned a non-success status'),
            )
            expect(incomingResponse.resume.mock.calls).toStrictEqual([[]])
            expect(outgoingRequest.destroy.mock.calls).toStrictEqual([[]])
            expect(dependencies.lookup).toHaveBeenCalledTimes(1)
            expect(dependencies.request).toHaveBeenCalledTimes(1)
            expect(mockedLogger.log.mock.calls).toStrictEqual([
                [{ message: 'Sending payment webhook', eventId: 'event-1' }],
            ])
            expect(mockedLogger.warn.mock.calls).toStrictEqual([
                [{ message: 'Payment webhook HTTP response rejected', eventId: 'event-1', status: statusCode }],
            ])
            expect(mockedLogger.error.mock.calls).toStrictEqual([])
        },
    )

    it('changes the timestamp and signature on a later attempt while preserving the event identifier', async () => {
        const firstAttempt = givenWebhookDelivery()
        const secondAttempt = givenWebhookDelivery()
        secondAttempt.dependencies.now = jest.fn().mockReturnValueOnce(1_700_000_001_000)
        const input = givenWebhookInput()

        await deliverPaymentWebhook(input, firstAttempt.dependencies)
        await deliverPaymentWebhook(input, secondAttempt.dependencies)

        expect(secondAttempt.dependencies.request.mock.calls[0][0].headers).toStrictEqual({
            'Content-Type': 'application/json',
            'Content-Length': 47,
            'X-Slide-Signature': 'sha256=bcff3e0c881506c330609dd7ec3b7f1e051683f190850aa29e0334ba95943eed',
            'X-Slide-Timestamp': '1700000001',
            'X-Slide-Event-Id': 'event-1',
        })
        expect(firstAttempt.outgoingRequest.end.mock.calls).toStrictEqual(secondAttempt.outgoingRequest.end.mock.calls)
    })

    it('permits exactly 65536 UTF-8 body bytes', async () => {
        const { dependencies, outgoingRequest } = givenWebhookDelivery()
        const payload = 'a'.repeat(65534)

        await expect(deliverPaymentWebhook({ ...givenWebhookInput(), payload }, dependencies)).resolves.toBeUndefined()
        expect(outgoingRequest.end.mock.calls).toStrictEqual([[Buffer.from(`"${payload}"`)]])
        expect(dependencies.request.mock.calls[0][0]).toHaveProperty(['headers', 'Content-Length'], 65536)
    })

    it.each(['a'.repeat(65535), 'é'.repeat(32768)])(
        'rejects oversized bodies by UTF-8 byte length',
        async (payload) => {
            const { dependencies } = givenWebhookDelivery()

            await expect(deliverPaymentWebhook({ ...givenWebhookInput(), payload }, dependencies)).rejects.toThrow(
                new Error('Webhook payload exceeds 65536 bytes'),
            )
            expect(dependencies.lookup).not.toHaveBeenCalled()
            expect(dependencies.request).not.toHaveBeenCalled()
        },
    )

    it.each([
        undefined,
        1n,
        {
            toJSON: () => {
                throw new Error('private serialization detail')
            },
        },
    ])('rejects non-JSON payloads without leaking details', async (payload) => {
        const { dependencies } = givenWebhookDelivery()

        await expect(deliverPaymentWebhook({ ...givenWebhookInput(), payload }, dependencies)).rejects.toThrow(
            new Error('Invalid webhook payload'),
        )
        expect(dependencies.lookup).not.toHaveBeenCalled()
        expect(dependencies.request).not.toHaveBeenCalled()
    })

    it('rejects a circular payload before DNS', async () => {
        const { dependencies } = givenWebhookDelivery()
        const payload: { self?: unknown } = {}
        payload.self = payload

        await expect(deliverPaymentWebhook({ ...givenWebhookInput(), payload }, dependencies)).rejects.toThrow(
            new Error('Invalid webhook payload'),
        )
        expect(dependencies.lookup).not.toHaveBeenCalled()
        expect(dependencies.request).not.toHaveBeenCalled()
    })

    it('rejects an invalid encrypted secret before resolving DNS', async () => {
        const { dependencies } = givenWebhookDelivery()

        await expect(
            deliverPaymentWebhook({ ...givenWebhookInput(), secretEncrypted: 'private-invalid-cipher' }, dependencies),
        ).rejects.toThrow(new Error('Invalid encrypted webhook secret'))
        expect(dependencies.lookup).not.toHaveBeenCalled()
        expect(dependencies.request).not.toHaveBeenCalled()
    })

    it('sanitizes DNS failures before opening a connection', async () => {
        const { dependencies } = givenWebhookDelivery()
        dependencies.lookup = jest.fn().mockRejectedValueOnce(new Error('private DNS detail'))

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook DNS lookup failed'),
        )
        expect(dependencies.request).not.toHaveBeenCalled()
        expect(mockedLogger.error.mock.calls).toStrictEqual([
            [{ message: 'Payment webhook DNS lookup failed', eventId: 'event-1' }],
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
    })

    it('sanitizes synchronous transport failures', async () => {
        const { dependencies } = givenWebhookDelivery()
        dependencies.request.mockImplementationOnce(() => {
            throw new Error('private transport detail')
        })

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook delivery failed'),
        )
    })

    it('sanitizes asynchronous transport failures and destroys the request', async () => {
        const { dependencies, outgoingRequest } = givenWebhookDelivery(false)
        outgoingRequest.end.mockImplementationOnce(() =>
            outgoingRequest.emit('error', new Error('private transport detail')),
        )

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook delivery failed'),
        )
        expect(outgoingRequest.destroy.mock.calls).toStrictEqual([[]])
        expect(mockedLogger.error.mock.calls).toStrictEqual([
            [{ message: 'Payment webhook delivery failed', eventId: 'event-1' }],
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Sending payment webhook', eventId: 'event-1' }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
    })

    it.each(['error', 'aborted', 'close'])('rejects response %p before a complete body', async (event) => {
        const { dependencies, outgoingRequest, incomingResponse, receive } = givenWebhookDelivery(false)
        incomingResponse.complete = false
        outgoingRequest.end.mockImplementationOnce(() => {
            receive()
            incomingResponse.emit(event, new Error('private response detail'))
        })

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook delivery failed'),
        )
        expect(incomingResponse.destroy.mock.calls).toStrictEqual([[]])
        expect(outgoingRequest.destroy.mock.calls).toStrictEqual([[]])
    })

    it('rejects an incomplete response end', async () => {
        const { dependencies, incomingResponse } = givenWebhookDelivery()
        incomingResponse.complete = false

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook delivery failed'),
        )
    })

    it('destroys a request that emits a socket timeout', async () => {
        const { dependencies, outgoingRequest } = givenWebhookDelivery(false)
        outgoingRequest.end.mockImplementationOnce(() => outgoingRequest.emit('timeout'))

        await expect(deliverPaymentWebhook(givenWebhookInput(), dependencies)).rejects.toThrow(
            new Error('Webhook delivery timed out'),
        )
        expect(outgoingRequest.destroy.mock.calls).toStrictEqual([[]])
    })

    it('enforces the total ten-second deadline on a stalled response', async () => {
        jest.useFakeTimers()
        const { dependencies, outgoingRequest, incomingResponse, receive } = givenWebhookDelivery(false)
        outgoingRequest.end.mockImplementationOnce(receive)
        const result = deliverPaymentWebhook(givenWebhookInput(), dependencies)
        const assertion = expect(result).rejects.toThrow(new Error('Webhook delivery timed out'))

        await jest.advanceTimersByTimeAsync(10_000)
        await assertion
        expect(outgoingRequest.destroy.mock.calls).toStrictEqual([[]])
        expect(incomingResponse.resume.mock.calls).toStrictEqual([[]])
        expect(incomingResponse.destroy.mock.calls).toStrictEqual([[]])
        expect(jest.getTimerCount()).toBe(0)
    })

    it('times out DNS and never sends a request when an answer arrives late', async () => {
        jest.useFakeTimers()
        const { dependencies } = givenWebhookDelivery()
        let resolveAddresses: (addresses: LookupAddress[]) => void = () => undefined
        dependencies.lookup = jest.fn().mockReturnValueOnce(
            new Promise<LookupAddress[]>((resolve) => {
                resolveAddresses = resolve
            }),
        )
        const result = deliverPaymentWebhook(givenWebhookInput(), dependencies)
        const assertion = expect(result).rejects.toThrow(new Error('Webhook delivery timed out'))

        await jest.advanceTimersByTimeAsync(10_000)
        await assertion
        resolveAddresses([publicAddresses[0]])
        await Promise.resolve()
        expect(dependencies.request).not.toHaveBeenCalled()
        expect(dependencies.now).not.toHaveBeenCalled()
        expect(jest.getTimerCount()).toBe(0)
    })
})
