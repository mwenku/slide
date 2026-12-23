import type { PartnerApiKey, PartnerCursor } from './Partner'
import type { ApplicationContext } from './Payment'

export type PartnerApplication = {
    id: string
    partnerId: string
    name: string
    active: boolean
    createdAt: Date
}

export type UpdatePartnerApplication = UpdatePartnerApplicationWebhookConfiguration & {
    name?: string
    active?: boolean
}

export type PartnerApplicationConfig = PartnerApplication & {
    collectionWebhookUrl: string | null
    payoutWebhookUrl: string | null
    webhookSecretConfigured: boolean
    collateral: number
    reservedCollateral: number
    currency: 'ZMW'
    collectionFee: number
    payoutFee: number
}

export type UpdatePartnerApplicationWebhookConfiguration = {
    webhookUrl?: string | null
    collectionWebhookUrl?: string | null
    payoutWebhookUrl?: string | null
    webhookSecret?: string
}

export interface PartnerApplicationRepository {
    create(
        application: PartnerApplication,
        apiKey: PartnerApiKey,
        configuration?: UpdatePartnerApplicationWebhookConfiguration,
    ): Promise<PartnerApplication>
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
