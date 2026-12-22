import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common'
import { AdminGuard } from '../../auth'
import { PrismaPartnerRepository } from '../../repositories/partnerRepository'
import { getAdminPartner } from './getAdminPartner'
import { getAdminPartners } from './getAdminPartners'
import { patchAdminPartner } from './patchAdminPartner'
import { postAdminGeneratePartnerApiKey } from './postAdminGeneratePartnerApiKey'
import { postAdminPartner } from './postAdminPartner'

@Controller('admin/partners')
@UseGuards(AdminGuard)
export class AdminController {
    constructor(private readonly partnerRepository: PrismaPartnerRepository) {}

    @Post()
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postAdminPartner(@Body() body: unknown) {
        return postAdminPartner(body, this.partnerRepository)
    }

    @Get()
    getAdminPartners(@Query() query: unknown) {
        return getAdminPartners(query, this.partnerRepository)
    }

    @Get(':partnerId')
    getAdminPartner(@Param('partnerId') partnerId: string) {
        return getAdminPartner(partnerId, this.partnerRepository)
    }

    @Patch(':partnerId')
    patchAdminPartner(@Param('partnerId') partnerId: string, @Body() body: unknown) {
        return patchAdminPartner(partnerId, body, this.partnerRepository)
    }

    @Post(':partnerId/key/generate')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postAdminGeneratePartnerApiKey(@Param('partnerId') partnerId: string) {
        return postAdminGeneratePartnerApiKey(partnerId, this.partnerRepository)
    }
}
