import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type {
    ApplicationContext,
    PartnerApiKey,
    PartnerApplication,
    PartnerApplicationRepository,
    PartnerCursor,
    UpdatePartnerApplication,
    UpdatePartnerApplicationWebhookConfiguration,
} from '@slide/core'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import { moneyNumber, ngweeToKwacha } from '../../utils/money'
import { encryptWebhookSecret } from '../clients/webhookSecrets'
import { Database } from '../database'
import { logger } from '../logger'

const applicationAttributes = { id: true, partnerId: true, name: true, active: true, createdAt: true } as const
const applicationAccessAttributes = {
    ...applicationAttributes,
    collectionWebhookUrl: true,
    payoutWebhookUrl: true,
    webhookSecretEncrypted: true,
} as const
const configurationAttributes = {
    ...applicationAccessAttributes,
    collateral: true,
    reservedCollateral: true,
    collectionFee: true,
    payoutFee: true,
} as const

type ApplicationWebhookConfigurationRecord = {
    collectionWebhookUrl: string | null
    payoutWebhookUrl: string | null
    webhookSecretEncrypted: string | null
}

type ApplicationConfigurationRecord = PartnerApplication &
    ApplicationWebhookConfigurationRecord & {
        collateral: bigint
        reservedCollateral: bigint
        collectionFee: bigint
        payoutFee: bigint
    }

function applicationConfiguration(application: ApplicationConfigurationRecord) {
    const { collateral, reservedCollateral, collectionFee, payoutFee, webhookSecretEncrypted, ...configuration } =
        application
    return {
        ...configuration,
        webhookSecretConfigured: webhookSecretEncrypted !== null,
        collateral: ngweeToKwacha(moneyNumber(collateral)),
        reservedCollateral: ngweeToKwacha(moneyNumber(reservedCollateral)),
        collectionFee: ngweeToKwacha(moneyNumber(collectionFee)),
        payoutFee: ngweeToKwacha(moneyNumber(payoutFee)),
        currency: 'ZMW' as const,
    }
}

@Injectable()
export class PrismaPartnerApplicationRepository implements PartnerApplicationRepository {
    constructor(private readonly database: Database) {}

    private applicationUpdateData(
        context: ApplicationContext,
        input: UpdatePartnerApplication,
        currentApplication?: ApplicationWebhookConfigurationRecord,
    ) {
        const { webhookUrl, webhookSecret, ...configuration } = input
        if (
            webhookUrl === undefined &&
            configuration.collectionWebhookUrl === undefined &&
            configuration.payoutWebhookUrl === undefined &&
            webhookSecret === undefined
        ) {
            return configuration
        }
        if (webhookUrl !== undefined) {
            configuration.collectionWebhookUrl = webhookUrl
            configuration.payoutWebhookUrl = webhookUrl
        }
        const collectionWebhookUrl =
            configuration.collectionWebhookUrl === undefined
                ? currentApplication?.collectionWebhookUrl
                : configuration.collectionWebhookUrl
        const payoutWebhookUrl =
            configuration.payoutWebhookUrl === undefined
                ? currentApplication?.payoutWebhookUrl
                : configuration.payoutWebhookUrl
        if (
            (collectionWebhookUrl || payoutWebhookUrl) &&
            webhookSecret === undefined &&
            !currentApplication?.webhookSecretEncrypted
        ) {
            logger.warn({
                message: 'Application webhook configuration rejected without a signing secret',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            throw new ValidationError({
                webhookSecret: ['Webhook secret is required when a webhook URL is configured'],
            })
        }
        return {
            ...configuration,
            ...(webhookSecret !== undefined && { webhookSecretEncrypted: encryptWebhookSecret(webhookSecret) }),
        }
    }

    private async transaction<Result>(operation: (transaction: Prisma.TransactionClient) => Promise<Result>) {
        try {
            return await this.database.$transaction(operation, { isolationLevel: 'Serializable' })
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                (error.code === 'P2034' || error.code === 'P2002')
            ) {
                logger.warn({ message: 'Application transaction conflicted' })
                throw new ConflictError()
            }
            throw error
        }
    }

    private async activePartner(transaction: Prisma.TransactionClient, partnerId: string) {
        const partner = await transaction.partner.findUnique({ where: { id: partnerId }, select: { active: true } })
        if (!partner) {
            logger.warn({ message: 'Application action rejected for missing partner', partnerId })
            throw new NotFoundError()
        }
        if (!partner.active) {
            logger.warn({ message: 'Application action rejected for inactive partner', partnerId })
            throw new ForbiddenError()
        }
    }

    private async ownedApplication(
        transaction: Prisma.TransactionClient,
        context: ApplicationContext,
        requireActive = false,
    ) {
        await this.activePartner(transaction, context.partnerId)
        const application = await transaction.application.findFirst({
            where: { id: context.applicationId, partnerId: context.partnerId },
            select: applicationAccessAttributes,
        })
        if (!application) {
            logger.warn({
                message: 'Application action rejected for missing or unowned application',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            throw new NotFoundError()
        }
        if (requireActive && !application.active) {
            logger.warn({
                message: 'Application action rejected for inactive application',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            throw new ForbiddenError()
        }
        return application
    }

    async create(
        application: PartnerApplication,
        apiKey: PartnerApiKey,
        configuration: UpdatePartnerApplicationWebhookConfiguration = {},
    ) {
        return this.transaction(async (transaction) => {
            await this.activePartner(transaction, application.partnerId)
            const applicationConfiguration = this.applicationUpdateData(
                { partnerId: application.partnerId, applicationId: application.id },
                configuration,
            )
            logger.log({
                message: 'Creating partner application',
                partnerId: application.partnerId,
                applicationId: application.id,
            })
            return transaction.application.create({
                data: {
                    ...application,
                    ...applicationConfiguration,
                    apiKeys: { create: { ...apiKey, partnerId: application.partnerId } },
                },
                select: applicationAttributes,
            })
        })
    }

    async get(context: ApplicationContext) {
        return this.database.application.findFirst({
            where: { id: context.applicationId, partnerId: context.partnerId, partner: { active: true } },
            select: applicationAttributes,
        })
    }

    async list(partnerId: string, limit: number, cursor?: PartnerCursor) {
        return this.database.application.findMany({
            where: {
                partnerId,
                partner: { active: true },
                ...(cursor && {
                    OR: [
                        { createdAt: { lt: new Date(cursor.createdAt) } },
                        { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
                    ],
                }),
            },
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: applicationAttributes,
        })
    }

    async update(context: ApplicationContext, input: UpdatePartnerApplication) {
        return this.transaction(async (transaction) => {
            const currentApplication = await this.ownedApplication(transaction, context)
            const applicationConfiguration = this.applicationUpdateData(context, input, currentApplication)
            logger.log({
                message: 'Updating partner application',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            return transaction.application.update({
                where: { id: context.applicationId, partnerId: context.partnerId },
                data: applicationConfiguration,
                select: applicationAttributes,
            })
        })
    }

    async getConfig(context: ApplicationContext) {
        const application = await this.database.application.findFirst({
            where: { id: context.applicationId, partnerId: context.partnerId, active: true, partner: { active: true } },
            select: configurationAttributes,
        })
        if (!application) {
            return null
        }
        return applicationConfiguration(application)
    }

    async updateWebhookConfiguration(context: ApplicationContext, input: UpdatePartnerApplicationWebhookConfiguration) {
        return this.transaction(async (transaction) => {
            const currentApplication = await this.ownedApplication(transaction, context, true)
            const configuration = this.applicationUpdateData(context, input, currentApplication)
            logger.log({
                message: 'Updating application webhook configuration',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            const application = await transaction.application.update({
                where: { id: context.applicationId, partnerId: context.partnerId },
                data: configuration,
                select: configurationAttributes,
            })
            return applicationConfiguration(application)
        })
    }

    async rotateApiKey(context: ApplicationContext, apiKey: PartnerApiKey, currentApiKeyId?: string) {
        await this.transaction(async (transaction) => {
            await this.ownedApplication(transaction, context, currentApiKeyId !== undefined)
            if (currentApiKeyId !== undefined) {
                const currentApiKey = await transaction.apiKey.findFirst({
                    where: {
                        id: currentApiKeyId,
                        partnerId: context.partnerId,
                        applicationId: context.applicationId,
                        active: true,
                    },
                    select: { id: true },
                })
                if (!currentApiKey) {
                    logger.warn({
                        message: 'Application API key rotation rejected for an unavailable current key',
                        partnerId: context.partnerId,
                        applicationId: context.applicationId,
                    })
                    throw new ForbiddenError()
                }
            }
            logger.log({
                message: 'Rotating application API key',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            await transaction.apiKey.updateMany({
                where: { partnerId: context.partnerId, applicationId: context.applicationId, active: true },
                data: { active: false },
            })
            await transaction.apiKey.create({
                data: { ...apiKey, partnerId: context.partnerId, applicationId: context.applicationId },
            })
        })
        logger.log({
            message: 'Application API key rotated',
            partnerId: context.partnerId,
            applicationId: context.applicationId,
        })
    }

    async revokeApiKey(context: ApplicationContext) {
        await this.transaction(async (transaction) => {
            await this.ownedApplication(transaction, context)
            logger.log({
                message: 'Revoking application API keys',
                partnerId: context.partnerId,
                applicationId: context.applicationId,
            })
            await transaction.apiKey.updateMany({
                where: { partnerId: context.partnerId, applicationId: context.applicationId, active: true },
                data: { active: false },
            })
        })
        logger.log({
            message: 'Application API key revocation completed',
            partnerId: context.partnerId,
            applicationId: context.applicationId,
        })
    }
}
