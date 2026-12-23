import { ServiceUnavailableError } from '@slide/core'
import { MtnClient, type MtnClientParams } from '../../../src/clients/mtn/mtnClient'

export function givenMtnClientParams(overrides: Partial<MtnClientParams> = {}): MtnClientParams {
    return {
        environment: 'sandbox',
        collection: { userId: 'user', credential: 'password', subscriptionKey: 'collection-subscription-key' },
        payout: { userId: 'admin', credential: 'secret', subscriptionKey: 'payout-subscription-key' },
        ...overrides,
    }
}

export function givenMtnClient(params = givenMtnClientParams()) {
    let currentTime = 1_700_000_000_000
    const fetch = jest.fn<ReturnType<typeof globalThis.fetch>, Parameters<typeof globalThis.fetch>>()
    const client = new MtnClient(params, { fetch, now: () => currentTime })
    const advanceTime = (milliseconds: number) => {
        currentTime += milliseconds
    }
    return { client, fetch, advanceTime }
}

export function givenMtnTokenResponse(accessToken = 'access-token', expiresIn: number | string = 3600) {
    return new Response(JSON.stringify({ access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    })
}

export async function expectMtnAuthenticationUnavailable(
    result: Promise<string>,
    message = 'mtn authentication is not configured',
) {
    const error = (await result.catch((error) => error)) as ServiceUnavailableError
    expect(error).toBeInstanceOf(ServiceUnavailableError)
    expect({ ...error, message: error.message }).toStrictEqual({ statusCode: 503, message })
    expect(error.cause).toBeUndefined()
}
