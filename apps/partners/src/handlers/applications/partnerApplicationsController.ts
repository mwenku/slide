import {
    Body,
    Controller,
    Delete,
    Get,
    Header,
    HttpCode,
    Param,
    Patch,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common'
import type { PartnerRequest } from '../../auth'
import { PartnerGuard } from '../../auth'
import { PrismaPartnerApplicationRepository } from '../../repositories/applicationRepository'
import { deletePartnerApplicationApiKey } from './deletePartnerApplicationApiKey'
import { getPartnerApplication } from './getPartnerApplication'
import { getPartnerApplications } from './getPartnerApplications'
import { patchPartnerApplication } from './patchPartnerApplication'
import { postPartnerApplication } from './postPartnerApplication'
import { postPartnerApplicationApiKey } from './postPartnerApplicationApiKey'

@Controller('apps')
@UseGuards(PartnerGuard)
export class PartnerApplicationsController {
    constructor(private readonly applicationRepository: PrismaPartnerApplicationRepository) {}

    @Post()
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postPartnerApplication(@Req() request: PartnerRequest, @Body() body: unknown) {
        return postPartnerApplication(request.partnerId, body, this.applicationRepository)
    }

    @Get()
    getPartnerApplications(@Req() request: PartnerRequest, @Query() query: unknown) {
        return getPartnerApplications(request.partnerId, query, this.applicationRepository)
    }

    @Get(':appId')
    getPartnerApplication(@Req() request: PartnerRequest, @Param('appId') appId: string) {
        return getPartnerApplication(request.partnerId, appId, this.applicationRepository)
    }

    @Patch(':appId')
    patchPartnerApplication(@Req() request: PartnerRequest, @Param('appId') appId: string, @Body() body: unknown) {
        return patchPartnerApplication(request.partnerId, appId, body, this.applicationRepository)
    }

    @Post(':appId/key/generate')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postPartnerApplicationApiKey(@Req() request: PartnerRequest, @Param('appId') appId: string) {
        return postPartnerApplicationApiKey(request.partnerId, appId, this.applicationRepository)
    }

    @Delete(':appId/key')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    deletePartnerApplicationApiKey(@Req() request: PartnerRequest, @Param('appId') appId: string) {
        return deletePartnerApplicationApiKey(request.partnerId, appId, this.applicationRepository)
    }
}
