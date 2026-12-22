import type { z } from 'zod'
import type { ProviderRequestSchema, ProviderResultSchema } from '../../../apps/partners/zod-schemas'
import type { Operator, PaymentType, ProviderNotification } from './entities/Payment'

export type ProviderRequest = z.infer<typeof ProviderRequestSchema>
export type ProviderResult = z.infer<typeof ProviderResultSchema>

export interface PaymentProvider {
    sandbox: boolean
    collect(request: ProviderRequest): Promise<ProviderResult>
    payout(request: ProviderRequest): Promise<ProviderResult>
    getStatus(reference: string): Promise<ProviderResult>
    parseNotification(
        body: Uint8Array,
        headers: Record<string, string | string[] | undefined>,
        expectedType?: PaymentType,
    ): Promise<ProviderNotification>
}

export interface PaymentProviderRegistry {
    get(operator: Operator): PaymentProvider
}
