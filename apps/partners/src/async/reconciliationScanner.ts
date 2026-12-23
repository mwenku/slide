import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { logger } from '../logger'
import { RecoveryRepository } from './recoveryRepository'

@Injectable()
export class ReconciliationScanner implements OnModuleInit, OnModuleDestroy {
    private timer?: ReturnType<typeof setInterval>
    private current?: Promise<void>

    constructor(private readonly recovery: RecoveryRepository) {}

    onModuleInit() {
        if (process.env.WORKER_ENABLED === 'false') {
            return
        }
        this.timer = setInterval(() => {
            if (this.current) {
                return
            }
            this.current = this.recovery
                .scanReconciliation()
                .catch(() => {
                    logger.error('Payment reconciliation scan failed')
                })
                .finally(() => {
                    this.current = undefined
                })
        }, 60000)
        this.timer.unref()
    }

    async onModuleDestroy() {
        if (this.timer) {
            clearInterval(this.timer)
        }
        await this.current
    }
}
