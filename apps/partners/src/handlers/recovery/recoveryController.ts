import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common'
import { RecoveryRepository } from '../../async/recoveryRepository'
import { AdminGuard } from '../../auth'
import { getRecoveryJobs } from './getRecoveryJobs'
import { postPaymentReconciliation } from './postPaymentReconciliation'
import { postPaymentSubmissionRetry } from './postPaymentSubmissionRetry'
import { postWebhookDeliveryRetry } from './postWebhookDeliveryRetry'

@Controller('admin')
@UseGuards(AdminGuard)
export class RecoveryController {
    constructor(private readonly repository: RecoveryRepository) {}

    @Get('recovery/jobs')
    @Header('Cache-Control', 'no-store')
    getRecoveryJobs(@Query() query: unknown) {
        return getRecoveryJobs(query, this.repository)
    }

    @Post('payments/:paymentId/reconcile')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postPaymentReconciliation(@Param('paymentId') paymentId: string, @Body() body: unknown) {
        return postPaymentReconciliation(paymentId, body, this.repository)
    }

    @Post('webhook-deliveries/:jobId/retry')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postWebhookDeliveryRetry(@Param('jobId') jobId: string, @Body() body: unknown) {
        return postWebhookDeliveryRetry(jobId, body, this.repository)
    }

    @Post('payments/:paymentId/retry-submission')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    postPaymentSubmissionRetry(@Param('paymentId') paymentId: string, @Body() body: unknown) {
        return postPaymentSubmissionRetry(paymentId, body, this.repository)
    }
}
