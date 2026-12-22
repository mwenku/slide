import type { PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { postProviderWebhook } from './postProviderWebhook'

export function postAirtelPayoutProviderCallback(
    rawBody: Uint8Array,
    headers: Record<string, string | string[] | undefined>,
    providers: PaymentProviderRegistry,
    repository: PaymentRepository,
) {
    return postProviderWebhook('airtel', rawBody, headers, providers, repository, 'payout')
}
