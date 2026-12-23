import { ApplicationError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { MtnClient, type MtnPaymentInput } from '../../../src/clients/mtn/mtnClient'
import { logger } from '../../../src/logger'
import { givenMtnClient, givenMtnClientParams, givenMtnTokenResponse } from './givenMtnClient'
import { givenOperatorTokenStream } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

beforeEach(() => {
    jest.resetAllMocks()
})

function givenMtnPaymentInput(overrides: Partial<MtnPaymentInput> = {}): MtnPaymentInput {
    return {
        referenceId: '00000000-0000-4000-8000-000000000001',
        externalId: 'fixture-payment',
        amount: '1.25',
        currency: 'EUR',
        phoneNumber: '260961234567',
        ...overrides,
    }
}

function givenMtnPaymentClient(params = givenMtnClientParams()) {
    const fixture = givenMtnClient(params)
    fixture.fetch.mockResolvedValueOnce(givenMtnTokenResponse())
    return fixture
}

function givenMtnPaymentResponse(body: unknown = { status: 'PENDING' }) {
    return new Response(JSON.stringify(body))
}

function requestMtnPayment(client: MtnClient, method: 'POST' | 'GET') {
    const input = givenMtnPaymentInput()
    if (method === 'GET') {
        return client.getPaymentStatus('collection', input.referenceId)
    }
    return client.submitPayment('collection', input)
}

async function expectMtnPaymentError(result: Promise<unknown>, expected: ApplicationError) {
    const error = (await result.catch((error) => error)) as ApplicationError
    expect(error).toBeInstanceOf(expected.constructor)
    expect({ ...error, message: error.message }).toStrictEqual({ ...expected, message: expected.message })
    expect(error.cause).toBeUndefined()
}

describe('MTN payments', () => {
    it.each([
        {
            environment: 'sandbox',
            type: 'collection',
            currency: 'EUR',
            baseUrl: 'https://sandbox.momodeveloper.mtn.com',
            tokenPath: '/collection/token/',
            paymentPath: '/collection/v1_0/requesttopay',
            authorization: 'Basic dXNlcjpwYXNzd29yZA==',
            subscriptionKey: 'collection-subscription-key',
            targetEnvironment: 'sandbox',
            party: 'payer',
        },
        {
            environment: 'sandbox',
            type: 'payout',
            currency: 'EUR',
            baseUrl: 'https://sandbox.momodeveloper.mtn.com',
            tokenPath: '/disbursement/token/',
            paymentPath: '/disbursement/v1_0/transfer',
            authorization: 'Basic YWRtaW46c2VjcmV0',
            subscriptionKey: 'payout-subscription-key',
            targetEnvironment: 'sandbox',
            party: 'payee',
        },
        {
            environment: 'production',
            type: 'collection',
            currency: 'ZMW',
            baseUrl: 'https://momoapi.momo.africa',
            tokenPath: '/collection/token',
            paymentPath: '/collection/v1_0/requesttopay',
            authorization: 'Basic dXNlcjpwYXNzd29yZA==',
            subscriptionKey: 'collection-subscription-key',
            targetEnvironment: 'mtnzambia',
            party: 'payer',
        },
        {
            environment: 'production',
            type: 'payout',
            currency: 'ZMW',
            baseUrl: 'https://momoapi.momo.africa',
            tokenPath: '/disbursement/token',
            paymentPath: '/disbursement/v1_0/transfer',
            authorization: 'Basic YWRtaW46c2VjcmV0',
            subscriptionKey: 'payout-subscription-key',
            targetEnvironment: 'mtnzambia',
            party: 'payee',
        },
    ] as const)('sends exact $environment $type requests and reuses the token', async (configuration) => {
        const {
            environment,
            type,
            currency,
            baseUrl,
            tokenPath,
            paymentPath,
            authorization,
            subscriptionKey,
            targetEnvironment,
            party,
        } = configuration
        const { client, fetch } = givenMtnPaymentClient(givenMtnClientParams({ environment }))
        const input = givenMtnPaymentInput({ currency })
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status: 202 })
        const paymentStatus = {
            status: 'SUCCESSFUL',
            amount: input.amount,
            currency,
            externalId: input.externalId,
            financialTransactionId: 'fixture-financial-transaction',
            payerMessage: input.externalId,
            payeeNote: input.externalId,
            [party]: { partyIdType: 'MSISDN', partyId: input.phoneNumber },
        }
        fetch.mockResolvedValueOnce(response).mockResolvedValueOnce(givenMtnPaymentResponse(paymentStatus))

        await expect(client.submitPayment(type, input)).resolves.toBeUndefined()
        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        await expect(client.getPaymentStatus(type, input.referenceId)).resolves.toStrictEqual(paymentStatus)
        expect(mockedLogger.log.mock.calls).toStrictEqual([
            [{ message: 'Requesting operator token', operator: 'mtn' }],
            [{ message: 'Submitting MTN payment', operator: 'mtn', type, referenceId: input.referenceId }],
            [{ message: 'MTN payment submitted', operator: 'mtn', type, referenceId: input.referenceId }],
            [{ message: 'Reading MTN payment status', operator: 'mtn', type, referenceId: input.referenceId }],
        ])
        expect(mockedLogger.warn.mock.calls).toStrictEqual([])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
        expect(mockedLogger.log.mock.invocationCallOrder[1]).toBeLessThan(fetch.mock.invocationCallOrder[1])
        expect(mockedLogger.log.mock.invocationCallOrder[3]).toBeLessThan(fetch.mock.invocationCallOrder[2])

        const headers = {
            Accept: 'application/json',
            Authorization: 'Bearer access-token',
            'Ocp-Apim-Subscription-Key': subscriptionKey,
            'X-Target-Environment': targetEnvironment,
        }
        expect(fetch.mock.calls).toStrictEqual([
            [
                `${baseUrl}${tokenPath}`,
                {
                    method: 'POST',
                    headers: { ...headers, Authorization: authorization },
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
            [
                `${baseUrl}${paymentPath}`,
                {
                    method: 'POST',
                    headers: { ...headers, 'Content-Type': 'application/json', 'X-Reference-Id': input.referenceId },
                    body: JSON.stringify({
                        amount: input.amount,
                        currency,
                        externalId: input.externalId,
                        [party]: { partyIdType: 'MSISDN', partyId: input.phoneNumber },
                        payerMessage: input.externalId,
                        payeeNote: input.externalId,
                    }),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
            [
                `${baseUrl}${paymentPath}/${input.referenceId}`,
                { method: 'GET', headers, redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal) },
            ],
        ])
    })

    it.each<{ input: Partial<MtnPaymentInput>; errors: Record<string, string[]> }>([
        {
            input: {
                referenceId: 'invalid',
                amount: '0',
                currency: 'eur',
                externalId: '',
                phoneNumber: '+260961234567',
            },
            errors: {
                referenceId: ['Invalid UUID'],
                amount: ['Invalid input'],
                currency: ['Invalid string: must match pattern /^[A-Z]{3}$/'],
                externalId: ['Too small: expected string to have >=1 characters'],
                phoneNumber: ['Invalid string: must match pattern /^\\d{5,15}$/'],
            },
        },
        {
            input: { amount: '1.234' },
            errors: { amount: ['Invalid string: must match pattern /^(0|[1-9]\\d*)(\\.\\d{1,2})?$/'] },
        },
        {
            input: { externalId: 'a'.repeat(101) },
            errors: { externalId: ['Too big: expected string to have <=100 characters'] },
        },
    ])('rejects invalid input case %# without fetching', async ({ input, errors }) => {
        const { client, fetch } = givenMtnClient()

        await expectMtnPaymentError(
            client.submitPayment('collection', givenMtnPaymentInput(input)),
            new ValidationError(errors),
        )

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it('rejects an invalid status reference without fetching', async () => {
        const { client, fetch } = givenMtnClient()

        await expectMtnPaymentError(
            client.getPaymentStatus('payout', 'invalid'),
            new ValidationError({ apiUserId: ['Invalid UUID'] }),
        )

        expect(fetch.mock.calls).toStrictEqual([])
    })

    it.each([
        {
            method: 'POST',
            status: 200,
            error: new ServiceUnavailableError('mtn payment request failed'),
            message: 'MTN payment HTTP response rejected',
        },
        {
            method: 'POST',
            status: 409,
            error: new ConflictError('MTN payment reference already exists'),
            message: 'MTN payment reference conflict',
        },
        {
            method: 'GET',
            status: 202,
            error: new ServiceUnavailableError('mtn payment status request failed'),
            message: 'MTN payment HTTP response rejected',
        },
        { method: 'GET', status: 404, error: new NotFoundError(), message: 'MTN payment not found' },
    ] as const)('handles $method HTTP $status without retrying', async ({ method, status, error, message }) => {
        const { client, fetch } = givenMtnPaymentClient()
        const { response, cancel } = givenOperatorTokenStream([], { open: true, status })
        fetch.mockResolvedValueOnce(response)

        await expectMtnPaymentError(requestMtnPayment(client, method), error)

        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [
                {
                    message,
                    operator: 'mtn',
                    type: 'collection',
                    referenceId: givenMtnPaymentInput().referenceId,
                    status,
                },
            ],
        ])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
    })

    describe.each([
        { method: 'POST', message: 'mtn payment request failed' },
        { method: 'GET', message: 'mtn payment status request failed' },
    ] as const)('$method failures', ({ method, message }) => {
        it('sanitizes a rejected payment request without retrying', async () => {
            const { client, fetch } = givenMtnPaymentClient()
            fetch.mockRejectedValueOnce(new Error('fixture-upstream-secret'))

            await expectMtnPaymentError(requestMtnPayment(client, method), new ServiceUnavailableError(message))

            expect(fetch).toHaveBeenCalledTimes(2)
            expect(mockedLogger.error.mock.calls).toStrictEqual([
                [
                    {
                        message:
                            method === 'POST' ? 'MTN payment submission failed' : 'MTN payment status request failed',
                        operator: 'mtn',
                        type: 'collection',
                        referenceId: givenMtnPaymentInput().referenceId,
                    },
                ],
            ])
            expect(mockedLogger.warn.mock.calls).toStrictEqual([])
        })

        it('preserves an authentication failure without submitting a payment', async () => {
            const { client, fetch } = givenMtnClient()
            fetch.mockResolvedValueOnce(new Response('fixture-upstream-secret', { status: 401 }))

            await expectMtnPaymentError(
                requestMtnPayment(client, method),
                new ServiceUnavailableError('mtn authentication failed'),
            )

            expect(fetch).toHaveBeenCalledTimes(1)
        })
    })

    it.each([
        { status: 'PENDING' },
        { status: 'FAILED', reason: 'PAYER_NOT_FOUND' },
        { status: 'FAILED', reason: { code: 'RESOURCE_NOT_FOUND', message: 'Payer was not found' } },
    ])('returns the complete $status response for case %#', async (paymentStatus) => {
        const { client, fetch } = givenMtnPaymentClient()
        fetch.mockResolvedValueOnce(givenMtnPaymentResponse(paymentStatus))

        await expect(client.getPaymentStatus('collection', givenMtnPaymentInput().referenceId)).resolves.toStrictEqual(
            paymentStatus,
        )

        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it.each([
        { status: 'UNKNOWN' },
        { status: 'SUCCESSFUL', amount: 1.25 },
        { status: 'FAILED', reason: { message: 'Missing reason code' } },
    ])('rejects malformed status data case %# without retrying', async (paymentStatus) => {
        const { client, fetch } = givenMtnPaymentClient()
        fetch.mockResolvedValueOnce(givenMtnPaymentResponse(paymentStatus))

        await expectMtnPaymentError(
            client.getPaymentStatus('collection', givenMtnPaymentInput().referenceId),
            new ServiceUnavailableError('mtn payment status request failed'),
        )

        expect(fetch).toHaveBeenCalledTimes(2)
        expect(mockedLogger.warn.mock.calls).toStrictEqual([
            [
                {
                    message: 'MTN payment status response rejected',
                    operator: 'mtn',
                    type: 'collection',
                    referenceId: givenMtnPaymentInput().referenceId,
                },
            ],
        ])
        expect(mockedLogger.error.mock.calls).toStrictEqual([])
    })

    it.each([
        { name: 'malformed JSON', response: () => new Response('{') },
        {
            name: 'failed body read',
            response: () =>
                new Response(
                    new ReadableStream({
                        start(controller) {
                            controller.error(new Error('fixture-upstream-secret'))
                        },
                    }),
                ),
        },
    ])('sanitizes $name without retrying', async ({ response }) => {
        const { client, fetch } = givenMtnPaymentClient()
        const paymentResponse = response()
        fetch.mockResolvedValueOnce(paymentResponse)

        await expectMtnPaymentError(
            client.getPaymentStatus('collection', givenMtnPaymentInput().referenceId),
            new ServiceUnavailableError('mtn payment status request failed'),
        )

        expect(paymentResponse.body?.locked ?? false).toBe(false)
        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('cancels an oversized status body and releases the reader without retrying', async () => {
        const { client, fetch } = givenMtnPaymentClient()
        const { response, cancel } = givenOperatorTokenStream([new Uint8Array(65537)], { open: true })
        fetch.mockResolvedValueOnce(response)

        await expectMtnPaymentError(
            client.getPaymentStatus('payout', givenMtnPaymentInput().referenceId),
            new ServiceUnavailableError('mtn payment status request failed'),
        )

        expect(cancel.mock.calls).toStrictEqual([[undefined]])
        expect(response.body!.locked).toBe(false)
        expect(fetch).toHaveBeenCalledTimes(2)
    })
})
