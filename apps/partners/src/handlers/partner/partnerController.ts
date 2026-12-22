import { Body, Controller, Get, Header, HttpCode, Patch, Post, Req, UseGuards } from '@nestjs/common'
import type { ApplicationRequest } from '../../auth'
import { ApplicationGuard } from '../../auth'
import { PrismaPartnerApplicationRepository } from '../../repositories/applicationRepository'
import { getPartnerConfig } from './getPartnerConfig'
import { patchPartnerConfig } from './patchPartnerConfig'
import { postPartnerApiKey } from './postPartnerApiKey'

@Controller()
@UseGuards(ApplicationGuard)
export class PartnerController {
    constructor(private readonly applicationRepository: PrismaPartnerApplicationRepository) {}

    @Get('partner/config')
    getPartnerConfig(@Req() request: ApplicationRequest) {
        return getPartnerConfig(
            { partnerId: request.partnerId, applicationId: request.applicationId },
            this.applicationRepository,
        )
    }

    @Patch('partner/config')
    patchPartnerConfig(@Req() request: ApplicationRequest, @Body() body: unknown) {
        return patchPartnerConfig(
            { partnerId: request.partnerId, applicationId: request.applicationId },
            body,
            this.applicationRepository,
        )
    }

    @Post('key/generate')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postPartnerApiKey(@Req() request: ApplicationRequest) {
        return postPartnerApiKey(
            { partnerId: request.partnerId, applicationId: request.applicationId },
            request.apiKeyId,
            this.applicationRepository,
        )
    }
}
