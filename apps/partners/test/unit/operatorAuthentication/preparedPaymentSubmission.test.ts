import { ServiceUnavailableError } from '@slide/core'
import {
    givenAirtelClient,
    givenAirtelHeaders,
    givenAirtelPaymentInput,
    givenAirtelResponse,
    givenAirtelTokenRequest,
} from './givenAirtelClient'
import { givenMtnClient, givenMtnTokenResponse } from './givenMtnClient'
import { givenOperatorTokenResponse } from './givenOperatorToken'

function givenMtnPreparedPayment() {
    return {
        referenceId: '00000000-0000-4000-8000-000000000003',
        externalId: '00000000-0000-4000-8000-000000000003',
        amount: '1.25',
        currency: 'EUR',
        phoneNumber: '260977123456',
    }
}

describe('prepared MTN financial requests', () => {
    it('authenticates before dispatch and captures headers across token invalidation and expiry', async () => {
        const { client, fetch, advanceTime } = givenMtnClient()
        const input = givenMtnPreparedPayment()
        fetch.mockResolvedValueOnce(givenMtnTokenResponse())

        const submit = await client.preparePayment('collection', input)

        expect(fetch.mock.calls.map(([url]) => url)).toStrictEqual([
            'https://sandbox.momodeveloper.mtn.com/collection/token/',
        ])
        client.invalidateAccessToken('collection')
        advanceTime(3600000)
        fetch.mockResolvedValueOnce(new Response(null, { status: 202 }))
        await expect(submit()).resolves.toBeUndefined()

        expect(fetch.mock.calls).toHaveLength(2)
        expect(fetch.mock.calls[1]).toStrictEqual([
            'https://sandbox.momodeveloper.mtn.com/collection/v1_0/requesttopay',
            {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    Authorization: 'Bearer access-token',
                    'Ocp-Apim-Subscription-Key': 'collection-subscription-key',
                    'X-Target-Environment': 'sandbox',
                    'Content-Type': 'application/json',
                    'X-Reference-Id': input.referenceId,
                },
                body: JSON.stringify({
                    amount: '1.25',
                    currency: 'EUR',
                    externalId: input.externalId,
                    payer: { partyIdType: 'MSISDN', partyId: input.phoneNumber },
                    payerMessage: input.externalId,
                    payeeNote: input.externalId,
                }),
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ])
    })

    it('returns no prepared financial operation after authentication failure', async () => {
        const { client, fetch } = givenMtnClient()
        fetch.mockRejectedValueOnce(new Error('Token connection failed'))

        await expect(client.preparePayment('collection', givenMtnPreparedPayment())).rejects.toStrictEqual(
            new ServiceUnavailableError('mtn authentication failed'),
        )

        expect(fetch.mock.calls.map(([url]) => url)).toStrictEqual([
            'https://sandbox.momodeveloper.mtn.com/collection/token/',
        ])
    })
})

describe('prepared Airtel financial requests', () => {
    it('authenticates before dispatch and captures headers across token invalidation and expiry', async () => {
        const { client, dependencies, clock } = givenAirtelClient()
        const input = givenAirtelPaymentInput()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse())

        const submit = await client.preparePayment('collection', input)

        expect(dependencies.fetch.mock.calls).toStrictEqual([givenAirtelTokenRequest()])
        client.invalidateAccessToken()
        clock.now += 3600000
        dependencies.fetch.mockResolvedValueOnce(givenAirtelResponse())
        await expect(submit()).resolves.toBeUndefined()

        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenAirtelTokenRequest(),
            [
                'https://openapiuat.airtel.co.zm/merchant/v1/payments/',
                {
                    method: 'POST',
                    headers: { ...givenAirtelHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        reference: 'order-123',
                        subscriber: { country: 'ZM', currency: 'ZMW', msisdn: '977123456' },
                        transaction: { amount: 1.25, country: 'ZM', currency: 'ZMW', id: input.paymentId },
                    }),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    })

    it('returns no prepared financial operation after authentication failure', async () => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch.mockRejectedValueOnce(new Error('Token connection failed'))

        await expect(client.preparePayment('collection', givenAirtelPaymentInput())).rejects.toStrictEqual(
            new ServiceUnavailableError('airtel payment request failed'),
        )

        expect(dependencies.fetch.mock.calls).toStrictEqual([givenAirtelTokenRequest()])
    })
})
