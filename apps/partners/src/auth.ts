import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    ServiceUnavailableException,
    UnauthorizedException,
} from '@nestjs/common'
import { AdminAuthorizationSchema, ApiKeySchema, digestApiKey } from '@slide/core'
import { Request } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { Database } from './database'
import { logger } from './logger'

export type PartnerRequest = Request & { partnerId: string; applicationId?: string; apiKeyId?: string }
export type ApplicationRequest = PartnerRequest & { applicationId: string; apiKeyId: string }

export { digestApiKey }

async function getApiKey(database: Database, request: Request) {
    const apiKey = ApiKeySchema.safeParse(request.get('x-api-key'))
    if (!apiKey.success) {
        logger.warn({ message: 'Rejecting malformed partner API key' })
        throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
    }
    logger.debug({ message: 'Looking up partner API key' })
    const key = await database.apiKey.findUnique({
        where: { digest: digestApiKey(apiKey.data) },
        include: { partner: true, application: true },
    })
    if (!key || !key.active || !key.partner.active) {
        logger.warn({ message: 'Rejecting unknown or inactive partner API key' })
        throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
    }
    return key
}

@Injectable()
export class AdminGuard implements CanActivate {
    canActivate(context: ExecutionContext) {
        const adminApiKey = process.env.ADMIN_API_KEY
        if (!adminApiKey || adminApiKey.length < 32) {
            logger.warn({ message: 'Rejecting admin authentication because it is not configured' })
            throw new ServiceUnavailableException({ code: 'ADMIN_NOT_CONFIGURED' })
        }
        const request = context.switchToHttp().getRequest<Request>()
        const authorization = request.get('authorization')
        if (!AdminAuthorizationSchema.safeParse(authorization).success) {
            logger.warn({ message: 'Rejecting malformed admin authorization' })
            throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
        }
        const expected = Buffer.from(`Bearer ${adminApiKey}`)
        const received = Buffer.from(authorization ?? '')
        if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
            logger.warn({ message: 'Rejecting incorrect admin authorization' })
            throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
        }
        logger.log({ message: 'Admin authentication accepted' })
        return true
    }
}

@Injectable()
export class PartnerGuard implements CanActivate {
    constructor(private readonly database: Database) {}

    async canActivate(context: ExecutionContext) {
        const request = context.switchToHttp().getRequest<PartnerRequest>()
        const key = await getApiKey(this.database, request)
        if (key.applicationId !== null) {
            logger.warn({ message: 'Rejecting application API key for partner management', partnerId: key.partnerId })
            throw new ForbiddenException({ code: 'FORBIDDEN' })
        }
        request.partnerId = key.partnerId
        logger.log({ message: 'Partner management authentication accepted', partnerId: key.partnerId })
        return true
    }
}

@Injectable()
export class ApplicationGuard implements CanActivate {
    constructor(private readonly database: Database) {}

    async canActivate(context: ExecutionContext) {
        const request = context.switchToHttp().getRequest<ApplicationRequest>()
        const key = await getApiKey(this.database, request)
        if (
            key.applicationId === null ||
            !key.application ||
            !key.application.active ||
            key.application.partnerId !== key.partnerId
        ) {
            logger.warn({
                message: 'Rejecting application API key ownership or active state',
                partnerId: key.partnerId,
            })
            throw new ForbiddenException({ code: 'FORBIDDEN' })
        }
        request.partnerId = key.partnerId
        request.applicationId = key.applicationId
        request.apiKeyId = key.id
        logger.log({
            message: 'Application authentication accepted',
            partnerId: key.partnerId,
            applicationId: key.applicationId,
        })
        return true
    }
}
