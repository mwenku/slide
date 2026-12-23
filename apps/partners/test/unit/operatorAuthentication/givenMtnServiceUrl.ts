import type { PaymentType } from '@slide/core'
import { MtnClient, type MtnClientParams, type MtnPaymentInput } from '../../../src/clients/mtn/mtnClient'

export function givenMtnServiceUrlClient(changes: NodeJS.ProcessEnv = {}, params?: MtnClientParams) {
    process.env = {
        MTN_ENVIRONMENT: 'sandbox',
        MTN_API_USER_ID: 'user',
        MTN_API_USER_API_KEY: 'password',
        MTN_API_COLLECTIONS_SUBSCRIPTION_KEY: 'collection-subscription-key',
        MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY: 'payout-subscription-key',
        PARTNER_SERVICE_LIVE_URL: 'https://partners.example.test',
        ...changes,
    }
    const fetch = jest.fn<ReturnType<typeof globalThis.fetch>, Parameters<typeof globalThis.fetch>>()
    return { client: new MtnClient(params, { fetch, now: Date.now }), fetch }
}

export function givenMtnServicePayment(): MtnPaymentInput {
    return {
        referenceId: '00000000-0000-4000-8000-000000000001',
        externalId: '00000000-0000-4000-8000-000000000001',
        amount: '1.25',
        currency: 'EUR',
        phoneNumber: '260961234567',
    }
}

function givenMtnServiceHeaders(type: PaymentType) {
    return {
        Accept: 'application/json',
        Authorization: 'Bearer access-token',
        'Ocp-Apim-Subscription-Key': `${type}-subscription-key`,
        'X-Target-Environment': 'sandbox',
    }
}

function givenMtnServiceOperation(type: PaymentType) {
    return type === 'collection' ? 'collection/v1_0/requesttopay' : 'disbursement/v1_0/transfer'
}

export function givenMtnServiceTokenRequest(type: PaymentType, authorization = 'Basic dXNlcjpwYXNzd29yZA==') {
    const product = type === 'collection' ? 'collection' : 'disbursement'
    return [
        `https://sandbox.momodeveloper.mtn.com/${product}/token/`,
        {
            method: 'POST',
            headers: { ...givenMtnServiceHeaders(type), Authorization: authorization },
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}

export function givenMtnServicePaymentRequest(type: PaymentType, callbackUrl?: string) {
    const payment = givenMtnServicePayment()
    return [
        `https://sandbox.momodeveloper.mtn.com/${givenMtnServiceOperation(type)}`,
        {
            method: 'POST',
            headers: {
                ...givenMtnServiceHeaders(type),
                'Content-Type': 'application/json',
                'X-Reference-Id': payment.referenceId,
                ...(callbackUrl && { 'X-Callback-Url': callbackUrl }),
            },
            body: JSON.stringify({
                amount: payment.amount,
                currency: payment.currency,
                externalId: payment.externalId,
                [type === 'collection' ? 'payer' : 'payee']: {
                    partyIdType: 'MSISDN',
                    partyId: payment.phoneNumber,
                },
                payerMessage: payment.externalId,
                payeeNote: payment.externalId,
            }),
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}

export function givenMtnServiceStatusRequest(type: PaymentType) {
    return [
        `https://sandbox.momodeveloper.mtn.com/${givenMtnServiceOperation(type)}/${givenMtnServicePayment().referenceId}`,
        {
            method: 'GET',
            headers: givenMtnServiceHeaders(type),
            redirect: 'error',
            cache: 'no-store',
            signal: expect.any(AbortSignal),
        },
    ]
}
