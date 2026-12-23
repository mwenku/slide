import { ApplicationError, ServiceUnavailableError } from '@slide/core'
import { MtnClient, type MtnClientParams } from '../../../src/clients/mtn/mtnClient'
import { logger } from '../../../src/logger'
import { givenOperatorTokenDependencies } from './givenOperatorToken'

export function givenMtnSandboxApiUserId() {
    return '00000000-0000-4000-8000-000000000001'
}

export function givenMtnSandboxParams(overrides: Partial<MtnClientParams> = {}): MtnClientParams {
    return {
        environment: 'sandbox',
        collection: { userId: '', credential: '', subscriptionKey: 'fixture-collection-subscription' },
        payout: { userId: '', credential: '', subscriptionKey: 'fixture-payout-subscription' },
        ...overrides,
    }
}

export function givenMtnSandboxClient(params = givenMtnSandboxParams()) {
    const { dependencies } = givenOperatorTokenDependencies()
    return { client: new MtnClient(params, dependencies), params, dependencies }
}

export function givenMtnSandboxApiKeyResponse(apiKey: unknown = 'fixture-api-key') {
    return new Response(JSON.stringify({ apiKey }), { status: 201 })
}

export function givenMtnSandboxApiUserRequest(
    apiUserId: string,
    providerCallbackHost?: string,
    subscriptionKey = 'fixture-collection-subscription',
) {
    return [
        'https://sandbox.momodeveloper.mtn.com/v1_0/apiuser',
        {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Ocp-Apim-Subscription-Key': subscriptionKey,
                'X-Reference-Id': apiUserId,
                'Content-Type': 'application/json',
            },
            body: providerCallbackHost === undefined ? '{}' : JSON.stringify({ providerCallbackHost }),
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}

export function givenMtnSandboxApiKeyRequest(apiUserId: string, subscriptionKey = 'fixture-collection-subscription') {
    return [
        `https://sandbox.momodeveloper.mtn.com/v1_0/apiuser/${apiUserId}/apikey`,
        {
            method: 'POST',
            headers: { Accept: 'application/json', 'Ocp-Apim-Subscription-Key': subscriptionKey },
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}

export async function expectMtnSandboxProvisioningError(
    result: Promise<unknown>,
    expected: ApplicationError = new ServiceUnavailableError('mtn sandbox provisioning failed'),
) {
    const error = (await result.catch((error) => error)) as ApplicationError
    expect(error).toBeInstanceOf(expected.constructor)
    expect({ ...error, message: error.message }).toStrictEqual({ ...expected, message: expected.message })
    expect(error.cause).toBeUndefined()
}

export async function expectMtnSandboxSafeLogs(action: () => Promise<void>) {
    const originalLogger = { log: logger.log, debug: logger.debug, warn: logger.warn, error: logger.error }
    const output = jest.fn()
    Object.assign(logger, { log: output, debug: output, warn: output, error: output })
    try {
        await action()
        expect(JSON.stringify(output.mock.calls)).not.toMatch(
            /fixture-|private-|Authorization|Ocp-Apim|apiUserId|apiKey|access_token|https?:\/\//,
        )
    } finally {
        Object.assign(logger, originalLogger)
    }
}
