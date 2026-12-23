import type { Operator, PaymentType, ProviderNotification } from '@slide/core'
import { postAirtelCollectionProviderCallback } from '../../../src/handlers/payments/postAirtelCollectionProviderCallback'
import { postAirtelPayoutProviderCallback } from '../../../src/handlers/payments/postAirtelPayoutProviderCallback'
import { postMtnProviderCallback } from '../../../src/handlers/payments/postMtnProviderCallback'
import {
    expectPaymentHttpProviderCalls,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpProvider,
    givenPaymentHttpProviders,
    givenPaymentHttpRepository,
} from './givenPaymentHttp'

export const providerCallbackRoutes = [
    {
        method: 'postMtnProviderCallback',
        path: 'mtn',
        operator: 'mtn',
        otherOperator: 'airtel',
        expectedType: undefined,
        handler: postMtnProviderCallback,
    },
    {
        method: 'postAirtelCollectionProviderCallback',
        path: 'airtel/collections',
        operator: 'airtel',
        otherOperator: 'mtn',
        expectedType: 'collection',
        handler: postAirtelCollectionProviderCallback,
    },
    {
        method: 'postAirtelPayoutProviderCallback',
        path: 'airtel/payouts',
        operator: 'airtel',
        otherOperator: 'mtn',
        expectedType: 'payout',
        handler: postAirtelPayoutProviderCallback,
    },
] as const

export function givenProviderCallbacks() {
    const headers: Record<string, string | string[] | undefined> = {
        'content-type': 'application/json',
        'x-signature': ['signature-one', 'signature-two'],
        'x-optional': undefined,
    }
    return {
        rawBody: new Uint8Array([0, 255, 123, 32, 125, 10]),
        headers,
        provider: givenPaymentHttpProvider(),
        providers: givenPaymentHttpProviders(),
        repository: givenPaymentHttpRepository(),
    }
}

export function expectProviderCallbackCalls(
    fixture: ReturnType<typeof givenProviderCallbacks>,
    operator: Operator,
    expectedType: PaymentType | undefined,
    notification?: ProviderNotification,
) {
    const { rawBody, headers, provider, providers, repository } = fixture
    const typeArguments = expectedType ? [expectedType] : []
    expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
    expectPaymentHttpProviderCalls(provider, [[rawBody, headers, ...typeArguments]])
    expect(provider.parseNotification.mock.calls[0][0]).toBe(rawBody)
    expect(provider.parseNotification.mock.calls[0][1]).toBe(headers)
    expectPaymentHttpRepositoryCalls(
        repository,
        notification ? { applyProviderNotification: [[notification, ...typeArguments]] } : {},
    )
}
