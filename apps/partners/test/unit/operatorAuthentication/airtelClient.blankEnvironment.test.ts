import { ServiceUnavailableError } from '@slide/core'
import { AirtelClient } from '../../../src/clients/airtel/airtelClient'
import { givenAirtelTokenRequest } from './givenAirtelClient'
import { givenOperatorTokenDependencies, givenOperatorTokenResponse } from './givenOperatorToken'

const originalEnvironment = process.env

beforeEach(() => {
    process.env = {
        ...originalEnvironment,
        AIRTEL_ENVIRONMENT: 'sandbox',
        AIRTEL_CLIENT_ID: 'fixture-client-id',
        AIRTEL_CLIENT_SECRET: 'fixture-client-secret',
        AIRTEL_TOKEN_URL: '',
        AIRTEL_BASE_URL: '',
        AIRTEL_PIN: '',
        AIRTEL_PIN_PUBLIC_KEY: '',
        AIRTEL_PAYOUT_WALLET_TYPE: '',
        AIRTEL_PAYOUT_TRANSACTION_TYPE: '',
    }
})

afterEach(() => {
    process.env = originalEnvironment
})

describe('Airtel default optional environment settings', () => {
    it('uses documented URL defaults when optional environment variables are blank', async () => {
        const { dependencies } = givenOperatorTokenDependencies()
        const client = new AirtelClient(undefined, dependencies)
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        expect(client.isConfigured('collection')).toBe(true)
        expect(client.isConfigured('payout')).toBe(false)
        await expect(client.getAccessToken()).resolves.toBe('fixture-access-token')

        expect(dependencies.fetch.mock.calls).toStrictEqual([givenAirtelTokenRequest()])
    })

    it('keeps explicit blank constructor URL settings invalid', async () => {
        const { dependencies } = givenOperatorTokenDependencies()
        const client = new AirtelClient(
            {
                environment: 'sandbox',
                clientId: 'fixture-client-id',
                clientSecret: 'fixture-client-secret',
                tokenUrl: '',
                baseUrl: '',
            },
            dependencies,
        )

        expect(client.isConfigured('collection')).toBe(false)
        await expect(client.getAccessToken()).rejects.toStrictEqual(
            new ServiceUnavailableError('airtel authentication is not configured'),
        )

        expect(dependencies.fetch.mock.calls).toStrictEqual([])
    })
})
