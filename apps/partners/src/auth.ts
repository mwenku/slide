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

export type PartnerRequest = Request & { partnerId: string; applicationId?: string; apiKeyId?: string }
export type ApplicationRequest = PartnerRequest & { applicationId: string; apiKeyId: string }

export { digestApiKey }

async function getApiKey(database: Database, request: Request) {
    const apiKey = ApiKeySchema.safeParse(request.get('x-api-key'))
    if (!apiKey.success) {
        throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
    }
    const key = await database.apiKey.findUnique({
        where: { digest: digestApiKey(apiKey.data) },
        include: { partner: true, application: true },
    })
    if (!key || !key.active || !key.partner.active) {
        throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
    }
    return key
}

@Injectable()
export class AdminGuard implements CanActivate {
    canActivate(context: ExecutionContext) {
        const adminApiKey = process.env.ADMIN_API_KEY
        if (!adminApiKey || adminApiKey.length < 32) {
            throw new ServiceUnavailableException({ code: 'ADMIN_NOT_CONFIGURED' })
        }
        const request = context.switchToHttp().getRequest<Request>()
        const authorization = request.get('authorization')
        if (!AdminAuthorizationSchema.safeParse(authorization).success) {
            throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
        }
        const expected = Buffer.from(`Bearer ${adminApiKey}`)
        const received = Buffer.from(authorization ?? '')
        if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
            throw new UnauthorizedException({ code: 'UNAUTHORIZED' })
        }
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
            throw new ForbiddenException({ code: 'FORBIDDEN' })
        }
        request.partnerId = key.partnerId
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
            throw new ForbiddenException({ code: 'FORBIDDEN' })
        }
        request.partnerId = key.partnerId
        request.applicationId = key.applicationId
        request.apiKeyId = key.id
        return true
    }
}
