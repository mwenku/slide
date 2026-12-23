import type { AirtelClientParams } from '../../../src/clients/airtel/airtelClient'
import { AirtelClient } from '../../../src/clients/airtel/airtelClient'
import { logger } from '../../../src/logger'
import {
    expectOperatorTokenError,
    givenOperatorTokenDependencies,
    givenOperatorTokenResponse,
} from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

beforeEach(() => {
    jest.resetAllMocks()
})

function givenAirtelClient(overrides: Partial<AirtelClientParams> = {}) {
    const params = {
        tokenUrl: 'https://configured.airtel.example.test/auth/token?environment=fixture',
        clientId: 'fixture-client-id',
        clientSecret: 'fixture-client-secret',
        ...overrides,
    }
    const { dependencies, clock } = givenOperatorTokenDependencies()
    return { client: new AirtelClient(params, dependencies), dependencies, clock }
}

describe('AirtelClient configured OAuth JSON profile', () => {
    it('posts exact JSON client credentials to the configured URL and caches the token', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://configured.airtel.example.test/auth/token?environment=fixture',
                {
                    method: 'POST',
                    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                    body: '{"client_id":"fixture-client-id","client_secret":"fixture-client-secret","grant_type":"client_credentials"}',
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
        expect(dependencies.fetch.mock.calls[0][1]!.signal!.aborted).toBe(false)
    })

    it('uses another configured host and preserves JSON escaped credentials', async () => {
        const { client, dependencies } = givenAirtelClient({
            tokenUrl: 'https://another.operator.example.test:8443/custom-token',
            clientId: 'fixture-"id',
            clientSecret: 'fixture-\\secret',
        })
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://another.operator.example.test:8443/custom-token',
                {
                    method: 'POST',
                    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                    body: '{"client_id":"fixture-\\"id","client_secret":"fixture-\\\\secret","grant_type":"client_credentials"}',
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it('preserves credential spacing and permitted non ASCII characters', async () => {
        const { client, dependencies } = givenAirtelClient({
            clientId: ' fixture\u0085id ',
            clientSecret: ' fixture secret é ',
        })
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            [
                'https://configured.airtel.example.test/auth/token?environment=fixture',
                {
                    method: 'POST',
                    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                    body: '{"client_id":" fixture\u0085id ","client_secret":" fixture secret é ","grant_type":"client_credentials"}',
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it('rejects unknown configuration fields only when authentication is requested', async () => {
        const params = { clientId: 'fixture-client-id', unexpected: 'fixture-client-secret' }
        const { client, dependencies } = givenAirtelClient(params)

        client.invalidateAccessToken()

        expect(dependencies.fetch.mock.calls).toStrictEqual([])
        await expectOperatorTokenError(client.getAccessToken(), 'airtel authentication is not configured')
        expect(dependencies.fetch.mock.calls).toStrictEqual([])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [{ message: 'Airtel authentication configuration rejected', operator: 'airtel' }],
        ])
        expect(mockedLogger.log.mock.calls).toStrictEqual([])
    })

    describe.each(['tokenUrl', 'clientId', 'clientSecret'] as const)('%s configuration', (field) => {
        it.each([undefined, null, false, 123, {}, []].map((value) => ({ value })))(
            'rejects nonstring value for case %# without fetching',
            async ({ value }) => {
                const params: Partial<AirtelClientParams> = {}
                Object.assign(params, { [field]: value })
                const { client, dependencies } = givenAirtelClient(params)

                await expectOperatorTokenError(client.getAccessToken(), 'airtel authentication is not configured')
                expect(dependencies.fetch.mock.calls).toStrictEqual([])
            },
        )
    })

    it.each([
        { name: 'empty token URL', params: { tokenUrl: '' } },
        { name: 'whitespace token URL', params: { tokenUrl: ' ' } },
        { name: 'malformed token URL', params: { tokenUrl: 'fixture-invalid-url' } },
        { name: 'HTTP token URL', params: { tokenUrl: 'http://tokens.example.test/token' } },
        { name: 'token URL credentials', params: { tokenUrl: 'https://fixture:secret@tokens.example.test/token' } },
        { name: 'empty URL credentials', params: { tokenUrl: 'https://@tokens.example.test/token' } },
        { name: 'missing URL authority', params: { tokenUrl: 'https:///tokens.example.test/token' } },
        { name: 'token URL fragment', params: { tokenUrl: 'https://tokens.example.test/token#fixture-secret' } },
        { name: 'empty client ID', params: { clientId: '' } },
        { name: 'whitespace client ID', params: { clientId: ' \t' } },
        { name: 'empty client secret', params: { clientSecret: '' } },
        { name: 'whitespace client secret', params: { clientSecret: ' \t' } },
        { name: 'client ID newline', params: { clientId: 'fixture\nid' } },
        { name: 'client secret carriage return', params: { clientSecret: 'fixture\rsecret' } },
        { name: 'client ID null byte', params: { clientId: 'fixture\u0000id' } },
        { name: 'client secret delete control', params: { clientSecret: 'fixture\u007fsecret' } },
    ])('rejects $name with a safe 503 before fetching', async ({ params }) => {
        const { client, dependencies } = givenAirtelClient(params)

        await expectOperatorTokenError(client.getAccessToken(), 'airtel authentication is not configured')
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })

    it('refreshes at the shared expiry boundary and caches the replacement token', async () => {
        const { client, dependencies, clock } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ expires_in: 60 }))
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        clock.now += 53999
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)

        clock.now += 1

        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('invalidates a cached token and refreshes before its expiry', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture-refreshed-token' }))
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        client.invalidateAccessToken()

        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        await expect(client.getAccessToken()).resolves.toBe('fixture-refreshed-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('permits invalidation before the first token request', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        client.invalidateAccessToken()

        expect(dependencies.fetch).not.toHaveBeenCalled()
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(1)
    })

    it('rejects a malformed token response and retries without caching it', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse({ access_token: 'fixture\r\nsecret' }))
            .mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    })

    it('returns a safe 503 without logging credentials or retaining a failed request', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockRejectedValueOnce(new Error('fixture-client-id fixture-client-secret fixture-private-token'))
            .mockResolvedValueOnce(givenOperatorTokenResponse())

        await expectOperatorTokenError(client.getAccessToken())
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Requesting operator token', operator: 'airtel' }],
            [{ message: 'Requesting operator token', operator: 'airtel' }],
        ])
        expect(mockedLogger.error.mock.calls).toStrictEqual([
            [{ message: 'Operator token request failed', operator: 'airtel' }],
        ])
        expect(mockedLogger.debug.mock.calls).toStrictEqual([
            [{ message: 'Operator token cached', operator: 'airtel' }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
    })
})
