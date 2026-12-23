import { ForbiddenError, ValidationError } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartnerApp } from './givenPartnerApp'
import {
    expectHandlerResponse,
    expectWebhookProviderCalls,
    expectWebhookTransition,
    givenHandlerRecords,
    givenProviderCallbackPath,
    givenWebhookApplication,
    givenWebhookNotification,
    givenWebhookPayment,
    givenWebhookProvider,
} from './givenWebhookHandlers'

let fixture: PartnerApp

const callbackBody = { event: 'controlled-callback', fixture: 'operator-boundary' }
const callbackHeaders = { 'x-fixture-token': 'controlled-parser-fixture' }

beforeAll(async () => {
    fixture = await givenPartnerApp()
})

beforeEach(async () => {
    await fixture.reset()
})

afterAll(async () => {
    await fixture?.close()
})

describe.each(['mtn', 'airtel'] as const)('provider callbacks for %s', (operator) => {
    it.each([
        { type: 'collection', status: 'successful', collateral: 1250n },
        { type: 'collection', status: 'failed', collateral: 0n },
        { type: 'payout', status: 'successful', collateral: 3750n },
        { type: 'payout', status: 'failed', collateral: 5000n },
    ] as const)(
        'settles a $status $type once and acknowledges terminal duplicates',
        async ({ type, status, collateral }) => {
            const { context } = await givenWebhookApplication(fixture)
            const payment = await givenWebhookPayment(fixture, context, operator, type)
            const notification = givenWebhookNotification(payment, { status })
            const { provider, get } = givenWebhookProvider(fixture)
            get.mockReturnValueOnce(provider).mockReturnValueOnce(provider).mockReturnValueOnce(provider)
            provider.parseNotification
                .mockResolvedValueOnce(notification)
                .mockResolvedValueOnce(notification)
                .mockResolvedValueOnce({ ...notification, status: status === 'successful' ? 'failed' : 'successful' })
            const before = await givenHandlerRecords(fixture)

            expectHandlerResponse(
                await fixture.request(
                    'POST',
                    givenProviderCallbackPath(operator, payment.type),
                    callbackBody,
                    callbackHeaders,
                ),
                200,
                { message: 'Ok', data: { received: true } },
            )
            await expectWebhookTransition(fixture, before, payment, notification, collateral, 0n)
            const settled = await givenHandlerRecords(fixture)

            for (let duplicate = 0; duplicate < 2; duplicate += 1) {
                expectHandlerResponse(
                    await fixture.request(
                        'POST',
                        givenProviderCallbackPath(operator, payment.type),
                        callbackBody,
                        callbackHeaders,
                    ),
                    200,
                    { message: 'Ok', data: { received: true } },
                )
                await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(settled)
            }
            expect(get.mock.calls).toStrictEqual([
                [operator, operator === 'mtn' ? undefined : payment.type],
                [operator, operator === 'mtn' ? undefined : payment.type],
                [operator, operator === 'mtn' ? undefined : payment.type],
            ])
            expectWebhookProviderCalls(provider, [callbackBody, callbackBody, callbackBody])
        },
    )

    it.each(['pending', 'unknown'] as const)(
        'persists %s without settling a payout or scheduling delivery',
        async (status) => {
            const { context } = await givenWebhookApplication(fixture)
            const payment = await givenWebhookPayment(fixture, context, operator, 'payout')
            const notification = givenWebhookNotification(payment, { status })
            const { provider, get } = givenWebhookProvider(fixture)
            get.mockReturnValueOnce(provider)
            provider.parseNotification.mockResolvedValueOnce(notification)
            const before = await givenHandlerRecords(fixture)

            expectHandlerResponse(
                await fixture.request(
                    'POST',
                    givenProviderCallbackPath(operator, payment.type),
                    callbackBody,
                    callbackHeaders,
                ),
                200,
                { message: 'Ok', data: { received: true } },
            )
            await expectWebhookTransition(fixture, before, payment, notification, 3750n, 1250n)
            expect(get.mock.calls).toStrictEqual([[operator, operator === 'mtn' ? undefined : payment.type]])
            expectWebhookProviderCalls(provider, [callbackBody])
        },
    )

    it.each<{ changes: Record<string, unknown>; errors: Record<string, string[]> }>([
        { changes: { paymentId: 'invalid' }, errors: { paymentId: ['Invalid UUID'] } },
        { changes: { amount: 0 }, errors: { amount: ['Too small: expected number to be >0'] } },
        { changes: { currency: 'USD' }, errors: { currency: ['Invalid input: expected "ZMW"'] } },
        { changes: { reference: '' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        {
            changes: { status: 'created' },
            errors: { status: ['Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"'] },
        },
    ])('rejects malformed normalized callback %# without mutations', async ({ changes, errors }) => {
        const { context } = await givenWebhookApplication(fixture)
        const payment = await givenWebhookPayment(fixture, context, operator)
        const { provider, get } = givenWebhookProvider(fixture)
        get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce({ ...givenWebhookNotification(payment), ...changes })
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request(
                'POST',
                givenProviderCallbackPath(operator, payment.type),
                callbackBody,
                callbackHeaders,
            ),
            400,
            { message: 'Validation error', validationErrors: errors },
        )
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        expect(get.mock.calls).toStrictEqual([[operator, operator === 'mtn' ? undefined : payment.type]])
        expectWebhookProviderCalls(provider, [callbackBody])
    })

    it('rejects a callback normalized for a different route operator without mutations', async () => {
        const { context } = await givenWebhookApplication(fixture)
        const payment = await givenWebhookPayment(fixture, context, operator)
        const { provider, get } = givenWebhookProvider(fixture)
        get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(
            givenWebhookNotification(payment, { operator: operator === 'mtn' ? 'airtel' : 'mtn' }),
        )
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request(
                'POST',
                givenProviderCallbackPath(operator, payment.type),
                callbackBody,
                callbackHeaders,
            ),
            500,
            { message: 'Internal error' },
        )
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        expect(get.mock.calls).toStrictEqual([[operator, operator === 'mtn' ? undefined : payment.type]])
        expectWebhookProviderCalls(provider, [callbackBody])
    })

    it.each(['unknown payment', 'amount', 'operator', 'reference'] as const)(
        'rejects a callback with mismatched %s without mutations',
        async (mismatch) => {
            const { context } = await givenWebhookApplication(fixture)
            const payment = await givenWebhookPayment(
                fixture,
                context,
                mismatch === 'operator' ? (operator === 'mtn' ? 'airtel' : 'mtn') : operator,
                'payout',
            )
            const notification = givenWebhookNotification(payment, { operator })
            if (mismatch === 'reference') {
                await fixture.payments.applyProviderNotification(
                    givenWebhookNotification(payment, { status: 'pending' }),
                )
                notification.reference = 'different-provider-reference'
            } else if (mismatch === 'amount') {
                notification.amount += 1
            } else if (mismatch === 'unknown payment') {
                notification.paymentId = randomUUID()
            }
            const { provider, get } = givenWebhookProvider(fixture)
            get.mockReturnValueOnce(provider)
            provider.parseNotification.mockResolvedValueOnce(notification)
            const records = await givenHandlerRecords(fixture)

            expectHandlerResponse(
                await fixture.request(
                    'POST',
                    givenProviderCallbackPath(operator, payment.type),
                    callbackBody,
                    callbackHeaders,
                ),
                mismatch === 'unknown payment' ? 404 : 409,
                {
                    message:
                        mismatch === 'unknown payment' ? 'Not found' : 'Provider notification does not match payment',
                },
            )
            await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
            expect(get.mock.calls).toStrictEqual([[operator, operator === 'mtn' ? undefined : payment.type]])
            expectWebhookProviderCalls(provider, [callbackBody])
        },
    )

    it.each([
        {
            error: new ValidationError({ _root: ['Invalid provider notification'] }),
            status: 400,
            body: { message: 'Validation error', validationErrors: { _root: ['Invalid provider notification'] } },
        },
        { error: new ForbiddenError(), status: 403, body: { message: 'Forbidden' } },
        { error: new Error('fixture-parser-secret'), status: 500, body: { message: 'Internal error' } },
    ])('preserves records and returns a safe HTTP $status after parser rejection', async ({ error, status, body }) => {
        const { context } = await givenWebhookApplication(fixture)
        const payment = await givenWebhookPayment(fixture, context, operator, 'payout')
        const { provider, get } = givenWebhookProvider(fixture)
        get.mockReturnValueOnce(provider)
        provider.parseNotification.mockRejectedValueOnce(error)
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request(
                'POST',
                givenProviderCallbackPath(operator, payment.type),
                callbackBody,
                callbackHeaders,
            ),
            status,
            body,
        )
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        expect(get.mock.calls).toStrictEqual([[operator, operator === 'mtn' ? undefined : payment.type]])
        expectWebhookProviderCalls(provider, [callbackBody])
    })

    it('rejects an unknown query before invoking the provider', async () => {
        const { context } = await givenWebhookApplication(fixture)
        const payment = await givenWebhookPayment(fixture, context, operator)
        const { provider, get } = givenWebhookProvider(fixture)
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request(
                'POST',
                `${givenProviderCallbackPath(operator, payment.type)}?unexpected=true`,
                callbackBody,
                callbackHeaders,
            ),
            400,
            { message: 'Validation error', validationErrors: { _root: ['Unrecognized key: "unexpected"'] } },
        )
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        expect(get.mock.calls).toStrictEqual([])
        expectWebhookProviderCalls(provider)
    })
})

it('rejects an unknown webhook route without invoking a provider or writing records', async () => {
    const { provider, get } = givenWebhookProvider(fixture)
    const records = await givenHandlerRecords(fixture)

    expectHandlerResponse(await fixture.request('POST', '/webhooks/unknown', callbackBody, callbackHeaders), 404, {
        message: 'Not found',
    })
    await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    expect(get.mock.calls).toStrictEqual([])
    expectWebhookProviderCalls(provider)
})
