import type { PaymentType } from '@slide/core'
import { ApplicationError, NotFoundError } from '@slide/core'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import type { MtnClientParams, MtnPaymentInput, MtnPaymentStatus } from '../../../src/clients/mtn/mtnClient'
import { MtnClient } from '../../../src/clients/mtn/mtnClient'

export async function givenMtnSandbox(type: PaymentType) {
    const environmentPath = resolve(__dirname, '../../../.env')
    const environment = {
        ...(existsSync(environmentPath) ? parseEnv(readFileSync(environmentPath, 'utf8')) : {}),
        ...process.env,
    }
    if (environment.MTN_ENVIRONMENT !== 'sandbox') {
        throw new Error('MTN_ENVIRONMENT must be sandbox for live MTN tests')
    }
    const subscriptionName =
        type === 'collection' ? 'MTN_API_COLLECTIONS_SUBSCRIPTION_KEY' : 'MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY'
    const subscriptionKey = environment[subscriptionName]
    if (!subscriptionKey?.trim()) {
        throw new Error(`${subscriptionName} is required for live MTN ${type} tests`)
    }
    const callbackHost = environment.MTN_CALLBACK_HOST || 'slide-sandbox.invalid'
    const provisioner = new MtnClient({
        environment: 'sandbox',
        callbackHost,
        [type]: { userId: '', credential: '', subscriptionKey },
    })
    const apiUserId = randomUUID()
    await provisioner.createSandboxApiUser(type, apiUserId)
    const credential = await provisioner.createSandboxApiKey(type, apiUserId)
    const params: MtnClientParams = {
        environment: 'sandbox',
        callbackHost,
        [type]: { userId: apiUserId, credential, subscriptionKey },
    }
    return {
        ...givenMtnSandboxClient(params),
        invalidClient: new MtnClient({
            ...params,
            [type]: { ...params[type]!, credential: 'invalid-sandbox-credential' },
        }),
        provisioner,
        apiUserId,
        params,
    }
}

export function givenMtnSandboxClient(params: MtnClientParams) {
    const requests: string[] = []
    const client = new MtnClient(params, {
        fetch: (input, options) => {
            requests.push(String(input))
            return fetch(input, options)
        },
        now: Date.now,
    })
    return { client, requests }
}

export function givenMtnTokenUrl(type: PaymentType) {
    const product = type === 'collection' ? 'collection' : 'disbursement'
    return `https://sandbox.momodeveloper.mtn.com/${product}/token/`
}

export function givenMtnPayment(overrides: Partial<MtnPaymentInput> = {}): MtnPaymentInput {
    return {
        referenceId: randomUUID(),
        externalId: randomUUID(),
        amount: '1',
        currency: 'EUR',
        phoneNumber: '46733123470',
        ...overrides,
    }
}

export async function expectMtnError(result: Promise<unknown>, expected: ApplicationError) {
    const error = await result.catch((error: unknown) => error)
    expect(error).toBeInstanceOf(expected.constructor)
    if (!(error instanceof ApplicationError)) {
        throw new Error('Expected an MTN application error')
    }
    expect({ ...error, message: error.message }).toStrictEqual({ ...expected, message: expected.message })
    expect(error.cause).toBeUndefined()
}

export async function waitForMtnPayment(
    client: MtnClient,
    type: PaymentType,
    referenceId: string,
    expected: MtnPaymentStatus['status'],
) {
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
        try {
            const payment = await client.getPaymentStatus(type, referenceId)
            if (payment.status === expected) {
                return payment
            }
            if (payment.status !== 'PENDING') {
                throw new Error(`MTN sandbox returned ${payment.status} while waiting for ${expected}`)
            }
        } catch (error) {
            if (!(error instanceof NotFoundError)) {
                throw error
            }
        }
        await setTimeout(1000)
    }
    throw new Error(`MTN sandbox did not reach ${expected} within 30 seconds`)
}
