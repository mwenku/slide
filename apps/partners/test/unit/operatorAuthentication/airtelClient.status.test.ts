import { ConflictError, ValidationError } from '@slide/core'
import { expectAdminError } from '../admin/givenAdmin'
import {
    givenAirtelClient,
    givenAirtelHeaders,
    givenAirtelPaymentInput,
    givenAirtelResponse,
    givenAirtelTokenRequest,
} from './givenAirtelClient'
import { expectOperatorTokenError, givenOperatorTokenResponse } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

describe.each(['collection', 'payout'] as const)('Airtel %s enquiry', (type) => {
    const path = type === 'collection' ? '/standard/v1/payments' : '/standard/v3/disbursements'

    it.each(['TS', 'TF', 'TA', 'TIP', 'TE'])('reads authenticated canonical %s status', async (status) => {
        const { client, dependencies } = givenAirtelClient()
        const paymentId = givenAirtelPaymentInput().paymentId
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse({ status, airtel_money_id: 'provider-id', message: 'Status' }))

        await expect(client.getPaymentStatus(type, paymentId)).resolves.toStrictEqual({
            id: paymentId,
            status,
            airtel_money_id: 'provider-id',
            message: 'Status',
        })
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenAirtelTokenRequest(),
            [
                `https://openapiuat.airtel.co.zm${path}/${paymentId}`,
                {
                    method: 'GET',
                    headers: givenAirtelHeaders(),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it.each([
        { transaction: { status: 'TS' }, status: { success: false } },
        { transaction: { status: 'TS' }, status: { code: '500' } },
        { transaction: { status: 'SUCCESS' }, status: {} },
        { transaction: { id: undefined }, status: {} },
        { transaction: { status: undefined }, status: {} },
    ])('rejects an unsuccessful or contradictory envelope %j', async ({ transaction, status }) => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse(transaction, status))

        await expectOperatorTokenError(
            client.getPaymentStatus(type, givenAirtelPaymentInput().paymentId),
            'airtel payment status request failed',
        )
    })

    it('rejects another transaction ID', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenAirtelResponse({ id: '00000000-0000-4000-8000-000000000004' }))

        await expectAdminError(
            client.getPaymentStatus(type, givenAirtelPaymentInput().paymentId),
            new ConflictError('airtel payment status does not match payment'),
        )
    })

    it.each([401, 404, 500])('rejects HTTP %i without trusting its response body', async (status) => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'TS' }), { status }))

        await expectOperatorTokenError(
            client.getPaymentStatus(type, givenAirtelPaymentInput().paymentId),
            'airtel payment status request failed',
        )
    })

    it('rejects an invalid reference before fetching', async () => {
        const { client, dependencies } = givenAirtelClient()

        await expectAdminError(
            client.getPaymentStatus(type, 'invalid'),
            new ValidationError({ _root: ['Invalid UUID'] }),
        )
        expect(dependencies.fetch).not.toHaveBeenCalled()
    })
})
