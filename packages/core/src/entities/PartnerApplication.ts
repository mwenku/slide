import type { PartnerApiKey, PartnerCursor } from './Partner'
import type { ApplicationContext } from './Payment'

export type PartnerApplication = {
    id: string
    partnerId: string
    name: string
    active: boolean
    createdAt: Date
}

export type UpdatePartnerApplication = {
    name?: string
    active?: boolean
}

export type PartnerApplicationConfig = PartnerApplication & {
    collectionWebhookUrl: string | null
    payoutWebhookUrl: string | null
    webhookSecretConfigured: boolean
    collateral: string
    reservedCollateral: string
    currency: 'ZMW'
}

export type UpdatePartnerApplicationWebhookConfiguration = {
    collectionWebhookUrl?: string | null
    payoutWebhookUrl?: string | null
    webhookSecret?: string
}

export interface PartnerApplicationRepository {
    create(application: PartnerApplication, apiKey: PartnerApiKey): Promise<PartnerApplication>
    get(context: ApplicationContext): Promise<PartnerApplication | null>
    list(partnerId: string, limit: number, cursor?: PartnerCursor): Promise<PartnerApplication[]>
    update(context: ApplicationContext, input: UpdatePartnerApplication): Promise<PartnerApplication>
    getConfig(context: ApplicationContext): Promise<PartnerApplicationConfig | null>
    updateWebhookConfiguration(
        context: ApplicationContext,
        input: UpdatePartnerApplicationWebhookConfiguration,
    ): Promise<PartnerApplicationConfig>
    rotateApiKey(context: ApplicationContext, apiKey: PartnerApiKey, currentApiKeyId?: string): Promise<void>
    revokeApiKey(context: ApplicationContext): Promise<void>
}
