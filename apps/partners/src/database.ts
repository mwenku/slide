import { Injectable, OnModuleDestroy } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import { logger } from './logger'

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
    async onModuleDestroy() {
        logger.log({ message: 'Disconnecting partner database' })
        await this.$disconnect()
        logger.log({ message: 'Partner database disconnected' })
    }
}
