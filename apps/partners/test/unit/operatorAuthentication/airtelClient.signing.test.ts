import { createDecipheriv } from 'node:crypto'
import {
    givenAirtelClient,
    givenAirtelEncryptionKeys,
    givenAirtelHeaders,
    givenAirtelPaymentInput,
    givenAirtelPayoutConfiguration,
    givenAirtelResponse,
    givenAirtelTokenRequest,
    givenDecryptedAirtelValue,
} from './givenAirtelClient'
import { expectOperatorTokenError, givenOperatorTokenResponse } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

function givenEncryptionKeysResponse(changes: Record<string, unknown> = {}) {
    return new Response(
        JSON.stringify({
            data: {
                key_id: 100,
                key: givenAirtelEncryptionKeys().encodedPublicKey,
                valid_upto: '2099-01-01T00:00:00.000Z',
                ...changes,
            },
            status: { success: true, code: '200' },
        }),
    )
}

it('signs the exact payout body with fetched provider keys only when enabled', async () => {
    const { client, dependencies } = givenAirtelClient({ ...givenAirtelPayoutConfiguration(), signRequests: true })
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(givenEncryptionKeysResponse())
        .mockResolvedValueOnce(givenAirtelResponse())

    await expect(client.submitPayment('payout', givenAirtelPaymentInput())).resolves.toBeUndefined()
    const request = dependencies.fetch.mock.calls[2][1]!
    const headers = request.headers as Record<string, string>
    const [encryptionKey, initializationVector] = givenDecryptedAirtelValue(headers['x-key']).split(':')
    const decipher = createDecipheriv(
        'aes-256-cbc',
        Buffer.from(encryptionKey, 'base64'),
        Buffer.from(initializationVector, 'base64'),
    )
    const signedBody = Buffer.concat([
        decipher.update(Buffer.from(headers['x-signature'], 'base64')),
        decipher.final(),
    ]).toString('utf8')

    expect(signedBody).toBe(request.body)
    expect(dependencies.fetch.mock.calls).toStrictEqual([
        givenAirtelTokenRequest(),
        [
            'https://openapiuat.airtel.co.zm/v1/rsa/encryption-keys',
            {
                method: 'GET',
                headers: givenAirtelHeaders(),
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ],
        [
            'https://openapiuat.airtel.co.zm/standard/v3/disbursements',
            {
                method: 'POST',
                headers: {
                    ...givenAirtelHeaders(),
                    'x-signature': headers['x-signature'],
                    'x-key': headers['x-key'],
                    'Content-Type': 'application/json',
                },
                body: signedBody,
                redirect: 'error',
                cache: 'no-store',
                signal: expect.any(AbortSignal),
            },
        ],
    ])
})

it.each([{ valid_upto: '2000-01-01T00:00:00.000Z' }, { valid_upto: 'invalid' }, { key: 'invalid' }, { key_id: '' }])(
    'rejects unusable provider signing keys before sending the payout %j',
    async (changes) => {
        const { client, dependencies } = givenAirtelClient({ ...givenAirtelPayoutConfiguration(), signRequests: true })
        dependencies.fetch
            .mockResolvedValueOnce(givenOperatorTokenResponse())
            .mockResolvedValueOnce(givenEncryptionKeysResponse(changes))

        await expectOperatorTokenError(
            client.submitPayment('payout', givenAirtelPaymentInput()),
            'airtel payment request failed',
        )
        expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    },
)

it('does not use payout signing for collections', async () => {
    const { client, dependencies } = givenAirtelClient({ signRequests: true })
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(givenAirtelResponse({ status: 'SUCCESS' }))

    await expect(client.submitPayment('collection', givenAirtelPaymentInput())).resolves.toBeUndefined()
    expect(dependencies.fetch).toHaveBeenCalledTimes(2)
    expect(dependencies.fetch.mock.calls[1][1]!.headers).toStrictEqual({
        ...givenAirtelHeaders(),
        'Content-Type': 'application/json',
    })
})
