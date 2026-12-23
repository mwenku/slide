import { randomUUID } from 'node:crypto'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartnerApp } from './givenPartnerApp'
import {
    expectPaymentHandlerCreation,
    expectPaymentHandlerProviderUnused,
    expectPaymentHandlerResponse,
    givenPaymentHandlerApplication,
    givenPaymentHandlerAuthentication,
    givenPaymentHandlerCursor,
    givenPaymentHandlerInput,
    givenPaymentHandlerPage,
    givenPaymentHandlerProvider,
    givenPaymentHandlerSeed,
    givenPaymentHandlerState,
} from './givenPaymentHandlers'

describe('payment handlers HTTP integration', () => {
    let fixture: PartnerApp

    beforeAll(async () => {
        fixture = await givenPartnerApp()
    })

    beforeEach(async () => {
        await fixture.reset()
    })

    afterAll(async () => {
        await fixture?.close()
    })

    describe.each(['collection', 'payout'] as const)('POST /%ss', (type) => {
        it.each(['airtel', 'mtn'] as const)(
            'creates and replays a sandbox %s payment and rejects changed instructions without duplicate writes',
            async (operator) => {
                const account = await givenPaymentHandlerApplication(fixture, 5000)
                const { provider, selectProvider } = givenPaymentHandlerProvider(fixture)
                const input = givenPaymentHandlerInput({ operator })
                const headers = { ...account.headers, 'idempotency-key': randomUUID() }
                const previousState = await givenPaymentHandlerState(fixture)

                const response = await fixture.request(
                    'POST',
                    `/${type}s`,
                    { ...input, reference: ` ${input.reference} ` },
                    headers,
                )

                const state = await expectPaymentHandlerCreation(
                    fixture,
                    response,
                    account.context,
                    type,
                    input,
                    headers['idempotency-key'],
                    previousState,
                )
                expectPaymentHandlerResponse(
                    await fixture.request('POST', `/${type}s`, input, headers),
                    200,
                    response.body,
                )
                expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
                expectPaymentHandlerResponse(
                    await fixture.request('POST', `/${type}s`, { ...input, amount: input.amount + 1 }, headers),
                    409,
                    { message: 'Idempotency key is already used for different payment instructions' },
                )
                expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
                expect(selectProvider.mock.calls).toStrictEqual([[operator, type]])
                expectPaymentHandlerProviderUnused(provider)
            },
        )

        it.each([
            {
                name: 'zero amount',
                input: { ...givenPaymentHandlerInput(), amount: 0 },
                errors: {
                    amount: [
                        'Too small: expected number to be >0',
                        'Amount must be representable as a positive whole number of ngwee',
                    ],
                },
            },
            {
                name: 'non-numeric amount',
                input: { ...givenPaymentHandlerInput(), amount: '1250' },
                errors: { amount: ['Invalid input: expected number, received string'] },
            },
            {
                name: 'unsupported currency',
                input: { ...givenPaymentHandlerInput(), currency: 'USD' },
                errors: { currency: ['Invalid input: expected "ZMW"'] },
            },
            {
                name: 'empty reference',
                input: { ...givenPaymentHandlerInput(), reference: ' ' },
                errors: { reference: ['Too small: expected string to have >=1 characters'] },
            },
            {
                name: 'invalid phone number',
                input: { ...givenPaymentHandlerInput(), phoneNumber: '0971234567' },
                errors: {
                    phoneNumber: [
                        'Too small: expected string to have exactly 13 characters',
                        'Invalid string: must match pattern /^\\+260\\d{9}$/',
                    ],
                },
            },
            {
                name: 'unsupported operator',
                input: { ...givenPaymentHandlerInput(), operator: 'other' },
                errors: { operator: ['Invalid option: expected one of "airtel"|"mtn"'] },
            },
            {
                name: 'application ownership override',
                input: { ...givenPaymentHandlerInput(), applicationId: randomUUID() },
                errors: { _root: ['Unrecognized key: "applicationId"'] },
            },
            {
                name: 'sandbox override',
                input: { ...givenPaymentHandlerInput(), sandbox: false },
                errors: { _root: ['Unrecognized key: "sandbox"'] },
            },
        ])('rejects $name before selecting a provider or writing', async ({ input, errors }) => {
            const account = await givenPaymentHandlerApplication(fixture, 5000)
            const { provider, selectProvider } = givenPaymentHandlerProvider(fixture)
            const state = await givenPaymentHandlerState(fixture)

            expectPaymentHandlerResponse(
                await fixture.request('POST', `/${type}s`, input, {
                    ...account.headers,
                    'idempotency-key': randomUUID(),
                }),
                400,
                { message: 'Validation error', validationErrors: errors },
            )

            expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
            expect(selectProvider.mock.calls).toStrictEqual([])
            expectPaymentHandlerProviderUnused(provider)
        })

        it.each([
            { name: 'missing', key: undefined, error: 'Invalid input: expected string, received undefined' },
            { name: 'malformed', key: 'short', error: 'Invalid string: must match pattern /^[A-Za-z0-9_-]{8,128}$/' },
        ])('rejects a $name idempotency key without writes', async ({ key, error }) => {
            const account = await givenPaymentHandlerApplication(fixture)
            const { provider, selectProvider } = givenPaymentHandlerProvider(fixture)
            const state = await givenPaymentHandlerState(fixture)

            expectPaymentHandlerResponse(
                await fixture.request('POST', `/${type}s`, givenPaymentHandlerInput(), {
                    ...account.headers,
                    ...(key !== undefined && { 'idempotency-key': key }),
                }),
                400,
                { message: 'Validation error', validationErrors: { 'idempotency-key': [error] } },
            )

            expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
            expect(selectProvider.mock.calls).toStrictEqual([])
            expectPaymentHandlerProviderUnused(provider)
        })
    })

    it('rejects an unfunded payout through HTTP without reserving collateral or writing payment activity', async () => {
        const account = await givenPaymentHandlerApplication(fixture, 1249)
        const { provider, selectProvider } = givenPaymentHandlerProvider(fixture)
        const state = await givenPaymentHandlerState(fixture)

        expectPaymentHandlerResponse(
            await fixture.request('POST', '/payouts', givenPaymentHandlerInput(), {
                ...account.headers,
                'idempotency-key': randomUUID(),
            }),
            409,
            { message: 'Insufficient collateral' },
        )

        expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
        expect(selectProvider.mock.calls).toStrictEqual([['mtn', 'payout']])
        expectPaymentHandlerProviderUnused(provider)
    })

    it.each(['collections', 'payouts', 'transactions'] as const)(
        'paginates /%s with an exact cursor, a final page and an empty continuation',
        async (resource) => {
            const { headers, records } = await givenPaymentHandlerPage(fixture, resource)
            const cursor = givenPaymentHandlerCursor(records[1])
            const state = await givenPaymentHandlerState(fixture)

            expectPaymentHandlerResponse(
                await fixture.request('GET', `/${resource}?limit=2`, undefined, headers),
                200,
                { message: 'Ok', data: { [resource]: records.slice(0, 2), cursor } },
            )
            expectPaymentHandlerResponse(
                await fixture.request('GET', `/${resource}?limit=2&cursor=${cursor}`, undefined, headers),
                200,
                { message: 'Ok', data: { [resource]: records.slice(2) } },
            )
            expectPaymentHandlerResponse(
                await fixture.request(
                    'GET',
                    `/${resource}?limit=2&cursor=${givenPaymentHandlerCursor(records[records.length - 1])}`,
                    undefined,
                    headers,
                ),
                200,
                { message: 'Ok', data: { [resource]: [] } },
            )
            expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
        },
    )

    describe.each(['collections', 'payouts', 'transactions'])('GET /%s', (resource) => {
        it.each([
            { query: 'limit=0', errors: { limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'] } },
            { query: 'limit=101', errors: { limit: ['Too big: expected number to be <=100'] } },
            { query: 'cursor=invalid', errors: { cursor: ['Invalid cursor'] } },
            {
                query: `cursor=${Buffer.from(JSON.stringify({ id: randomUUID(), createdAt: 'yesterday' })).toString('base64url')}`,
                errors: { cursor: ['Invalid cursor'] },
            },
            { query: 'applicationId=other', errors: { _root: ['Unrecognized key: "applicationId"'] } },
        ])('rejects invalid pagination $query without writes', async ({ query, errors }) => {
            const account = await givenPaymentHandlerApplication(fixture)
            const state = await givenPaymentHandlerState(fixture)

            expectPaymentHandlerResponse(
                await fixture.request('GET', `/${resource}?${query}`, undefined, account.headers),
                400,
                { message: 'Validation error', validationErrors: errors },
            )

            expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
        })
    })

    it.each([
        { resource: 'collections', field: 'collectionId' },
        { resource: 'payouts', field: 'payoutId' },
        { resource: 'transactions', field: 'transactionId' },
    ])('rejects missing and malformed /$resource identifiers without writes', async ({ resource, field }) => {
        const account = await givenPaymentHandlerApplication(fixture)
        const state = await givenPaymentHandlerState(fixture)

        expectPaymentHandlerResponse(
            await fixture.request('GET', `/${resource}/${randomUUID()}`, undefined, account.headers),
            404,
            { message: 'Not found' },
        )
        expectPaymentHandlerResponse(
            await fixture.request('GET', `/${resource}/invalid`, undefined, account.headers),
            400,
            { message: 'Validation error', validationErrors: { [field]: ['Invalid UUID'] } },
        )

        expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
    })

    it('hides payment and transaction details and lists from another partner', async () => {
        const owner = await givenPaymentHandlerApplication(fixture, 5000)
        const other = await givenPaymentHandlerApplication(fixture)
        const payments = [
            await givenPaymentHandlerSeed(fixture, owner.context, 'collection'),
            await givenPaymentHandlerSeed(fixture, owner.context, 'payout'),
        ]
        const transactions = await fixture.database.transaction.findMany({
            where: { applicationId: owner.context.applicationId },
        })
        const state = await givenPaymentHandlerState(fixture)

        for (const payment of payments) {
            expectPaymentHandlerResponse(
                await fixture.request('GET', `/${payment.type}s/${payment.id}`, undefined, other.headers),
                404,
                { message: 'Not found' },
            )
        }
        for (const transaction of transactions) {
            expectPaymentHandlerResponse(
                await fixture.request('GET', `/transactions/${transaction.id}`, undefined, other.headers),
                404,
                { message: 'Not found' },
            )
        }
        for (const resource of ['collections', 'payouts', 'transactions']) {
            expectPaymentHandlerResponse(await fixture.request('GET', `/${resource}`, undefined, other.headers), 200, {
                message: 'Ok',
                data: { [resource]: [] },
            })
        }
        expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
    })

    it.each([
        { condition: 'missing', status: 401 },
        { condition: 'malformed', status: 401 },
        { condition: 'unknown', status: 401 },
        { condition: 'management', status: 403 },
        { condition: 'revoked', status: 401 },
        { condition: 'inactive application', status: 403 },
        { condition: 'inactive partner', status: 401 },
    ])('rejects a $condition API key on all eight payment routes without writes', async ({ condition, status }) => {
        const headers = await givenPaymentHandlerAuthentication(fixture, condition)
        const { provider, selectProvider } = givenPaymentHandlerProvider(fixture)
        const state = await givenPaymentHandlerState(fixture)
        const paymentId = randomUUID()
        for (const resource of ['collections', 'payouts', 'transactions']) {
            for (const path of [`/${resource}`, `/${resource}/${paymentId}`]) {
                expectPaymentHandlerResponse(await fixture.request('GET', path, undefined, headers), status, {
                    message: status === 401 ? 'Unauthorised' : 'Forbidden',
                })
            }
        }
        for (const resource of ['collections', 'payouts']) {
            expectPaymentHandlerResponse(
                await fixture.request('POST', `/${resource}`, givenPaymentHandlerInput(), {
                    ...headers,
                    'idempotency-key': randomUUID(),
                }),
                status,
                { message: status === 401 ? 'Unauthorised' : 'Forbidden' },
            )
        }
        expect(await givenPaymentHandlerState(fixture)).toStrictEqual(state)
        expect(selectProvider.mock.calls).toStrictEqual([])
        expectPaymentHandlerProviderUnused(provider)
    })
})
