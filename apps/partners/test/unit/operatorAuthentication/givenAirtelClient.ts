import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto'
import type { AirtelClientParams, AirtelPaymentInput } from '../../../src/clients/airtel/airtelClient'
import { AirtelClient } from '../../../src/clients/airtel/airtelClient'
import { givenOperatorTokenDependencies } from './givenOperatorToken'

const encryptionKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })

export function givenAirtelClient(changes: Partial<AirtelClientParams> = {}) {
    const params = {
        environment: 'sandbox',
        clientId: 'fixture-client-id',
        clientSecret: 'fixture-client-secret',
        ...changes,
    }
    const { dependencies, clock } = givenOperatorTokenDependencies()
    return { client: new AirtelClient(params, dependencies), dependencies, clock, params }
}

export function givenAirtelEncryptionKeys() {
    return {
        publicKey: encryptionKeys.publicKey.export({ format: 'pem', type: 'spki' }).toString(),
        encodedPublicKey: encryptionKeys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    }
}

export function givenDecryptedAirtelValue(value: string): string {
    const decrypted = privateDecrypt(
        { key: encryptionKeys.privateKey, padding: constants.RSA_NO_PADDING },
        Buffer.from(value, 'base64'),
    )
    expect(decrypted.subarray(0, 2)).toStrictEqual(Buffer.from([0, 2]))
    const separator = decrypted.indexOf(0, 2)
    expect(separator).toBeGreaterThanOrEqual(10)
    return decrypted.subarray(separator + 1).toString('utf8')
}

export function givenAirtelPayoutConfiguration() {
    return {
        pin: '1234',
        pinPublicKey: givenAirtelEncryptionKeys().publicKey,
        payoutWalletType: 'fixture-wallet',
        payoutTransactionType: 'fixture-transaction-type',
    }
}

export function givenAirtelPaymentInput(changes: Partial<AirtelPaymentInput> = {}): AirtelPaymentInput {
    return {
        paymentId: '00000000-0000-4000-8000-000000000003',
        reference: 'order-123',
        amount: 125,
        phoneNumber: '+260977123456',
        ...changes,
    }
}

export function givenAirtelResponseBody(
    transaction: Record<string, unknown> = {},
    status: Record<string, unknown> = {},
) {
    return {
        data: { transaction: { id: givenAirtelPaymentInput().paymentId, status: 'TS', ...transaction } },
        status: { code: '200', success: true, response_code: 'DP00800001001', result_code: 'ESB000010', ...status },
    }
}

export function givenAirtelResponse(transaction: Record<string, unknown> = {}, status: Record<string, unknown> = {}) {
    return new Response(JSON.stringify(givenAirtelResponseBody(transaction, status)))
}

export function givenAirtelHeaders() {
    return {
        Authorization: 'Bearer fixture-access-token',
        Accept: '*/*',
        'X-Country': 'ZM',
        'X-Currency': 'ZMW',
    }
}

export function givenAirtelTokenRequest(baseUrl = 'https://openapiuat.airtel.co.zm') {
    return [
        `${baseUrl}/auth/oauth2/token`,
        {
            method: 'POST',
            headers: { Accept: '*/*', 'Content-Type': 'application/json', 'X-Country': 'ZM', 'X-Currency': 'ZMW' },
            body: JSON.stringify({
                client_id: 'fixture-client-id',
                client_secret: 'fixture-client-secret',
                grant_type: 'client_credentials',
            }),
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}
