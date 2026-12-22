import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Partner, PartnerApiKey, PartnerCursor, PartnerRepository, UpdatePartner } from '@slide/core'
import { ConflictError } from '@slide/core'
import { Database } from '../database'
import { logger } from '../logger'

const partnerAttributes = { id: true, name: true, email: true, active: true, createdAt: true } as const

@Injectable()
export class PrismaPartnerRepository implements PartnerRepository {
    constructor(private readonly database: Database) {}

    async create(partner: Partner, apiKey: PartnerApiKey) {
        logger.log({ message: 'Creating partner', partnerId: partner.id })
        return this.database.partner.create({
            data: { ...partner, apiKeys: { create: apiKey } },
            select: partnerAttributes,
        })
    }

    async get(partnerId: string) {
        return this.database.partner.findUnique({ where: { id: partnerId }, select: partnerAttributes })
    }

    async list(limit: number, cursor?: PartnerCursor) {
        return this.database.partner.findMany({
            ...(cursor && {
                where: {
                    OR: [
                        { createdAt: { lt: new Date(cursor.createdAt) } },
                        { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
                    ],
                },
            }),
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: partnerAttributes,
        })
    }

    async update(partnerId: string, input: UpdatePartner) {
        logger.log({ message: 'Updating partner', partnerId })
        const partners = await this.database.partner.updateManyAndReturn({
            where: { id: partnerId },
            data: input,
            select: partnerAttributes,
        })
        return partners[0] ?? null
    }

    async rotateApiKey(partnerId: string, apiKey: PartnerApiKey) {
        try {
            const result = await this.database.$transaction(
                async (transaction) => {
                    const partner = await transaction.partner.findUnique({
                        where: { id: partnerId },
                        select: { active: true },
                    })
                    if (!partner) {
                        logger.warn({ message: 'Partner API key rotation rejected for missing partner', partnerId })
                        return 'notFound' as const
                    }
                    if (!partner.active) {
                        logger.warn({ message: 'Partner API key rotation rejected for inactive partner', partnerId })
                        return 'inactive' as const
                    }
                    logger.log({ message: 'Rotating partner API key', partnerId })
                    await transaction.apiKey.updateMany({
                        where: { partnerId, applicationId: null, active: true },
                        data: { active: false },
                    })
                    await transaction.apiKey.create({ data: { ...apiKey, partnerId } })
                    return 'rotated' as const
                },
                { isolationLevel: 'Serializable' },
            )
            if (result === 'rotated') {
                logger.log({ message: 'Partner API key rotated', partnerId })
            }
            return result
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
                logger.warn({ message: 'Partner API key rotation transaction conflicted', partnerId })
                throw new ConflictError()
            }
            throw error
        }
    }
}
