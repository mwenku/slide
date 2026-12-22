import type { Operator } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import type { OperatorTokenRequest } from '../../../utils/operatorToken'
import { OperatorToken } from '../../../utils/operatorToken'

export function givenOperatorTokenBody(overrides: Record<string, unknown> = {}) {
    return { access_token: 'fixture-access-token', token_type: 'Bearer', expires_in: 3600, ...overrides }
}

export function givenOperatorTokenResponse(overrides: Record<string, unknown> = {}) {
    return new Response(JSON.stringify(givenOperatorTokenBody(overrides)))
}

export function givenOperatorTokenRequest(overrides: Partial<OperatorTokenRequest> = {}): OperatorTokenRequest {
    return {
        url: 'https://tokens.operator.example.test/oauth/token?profile=fixture',
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic fixture-credentials' },
        body: '{"grant_type":"client_credentials"}',
        ...overrides,
    }
}

export function givenOperatorTokenDependencies() {
    const clock = { now: 1_700_000_000_000 }
    const fetch = jest.fn<Promise<Response>, Parameters<typeof globalThis.fetch>>()
    return { dependencies: { fetch, now: () => clock.now }, clock }
}

export function givenOperatorToken(request = givenOperatorTokenRequest(), operator: Operator = 'airtel') {
    const { dependencies, clock } = givenOperatorTokenDependencies()
    return { client: new OperatorToken(operator, request, dependencies), dependencies, clock }
}

export function givenPendingOperatorTokenResponse() {
    let resolveResponse!: (response: Response) => void
    let rejectResponse!: (error: unknown) => void
    const response = new Promise<Response>((resolve, reject) => {
        resolveResponse = resolve
        rejectResponse = reject
    })
    return { response, resolve: resolveResponse, reject: rejectResponse }
}

export function givenOperatorTokenStream(chunks: Uint8Array[], options: { open?: boolean; status?: number } = {}) {
    const cancel = jest.fn()
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk)
            if (!options.open) controller.close()
        },
        cancel,
    })
    return { response: new Response(body, { status: options.status ?? 200 }), cancel }
}

export async function expectOperatorTokenError(result: Promise<unknown>, message = 'airtel authentication failed') {
    const error: unknown = await result.catch((error) => error)
    expect(error).toBeInstanceOf(ServiceUnavailableError)
    const unavailableError = error as ServiceUnavailableError
    expect({ ...unavailableError, message: unavailableError.message }).toStrictEqual({ statusCode: 503, message })
    expect(unavailableError.cause).toBeUndefined()
}
