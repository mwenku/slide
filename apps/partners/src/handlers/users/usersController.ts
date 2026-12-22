import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common'
import { ApplicationGuard } from '../../auth'
import { MtnClient } from '../../clients/mtnClient'
import { getUserInfo } from './getUserInfo'

@Controller('users')
@UseGuards(ApplicationGuard)
export class UsersController {
    constructor(private readonly mtnClient: MtnClient) {}

    @Get(':phoneNumber')
    @Header('Cache-Control', 'no-store')
    getUserInfo(@Param('phoneNumber') phoneNumber: unknown) {
        return getUserInfo(phoneNumber, this.mtnClient)
    }
}
