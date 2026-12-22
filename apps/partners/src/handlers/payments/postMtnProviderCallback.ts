import type { PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { postProviderWebhook } from './postProviderWebhook'

export function postMtnProviderCallback(
    rawBody: Uint8Array,
    headers: Record<string, string | string[] | undefined>,
    providers: PaymentProviderRegistry,
    repository: PaymentRepository,
) {
    return postProviderWebhook('mtn', rawBody, headers, providers, repository)
}
