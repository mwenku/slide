import type { RawBodyRequest } from '@nestjs/common'
import { Controller, HttpCode, Post, Req } from '@nestjs/common'
import type { Request } from 'express'
import { PaymentProviders } from '../../clients/paymentProviders'
import { PrismaPaymentRepository } from '../../repositories/paymentRepository'
import { postProviderWebhook } from './postProviderWebhook'

@Controller('webhooks')
export class ProviderWebhookController {
    constructor(
        private readonly providers: PaymentProviders,
        private readonly payments: PrismaPaymentRepository,
    ) {}

    @Post('mtn')
    @HttpCode(200)
    postMtnWebhook(@Req() request: RawBodyRequest<Request>) {
        return postProviderWebhook(
            'mtn',
            request.rawBody ?? Buffer.alloc(0),
            request.headers,
            this.providers,
            this.payments,
        )
    }

    @Post('airtel')
    @HttpCode(200)
    postAirtelWebhook(@Req() request: RawBodyRequest<Request>) {
        return postProviderWebhook(
            'airtel',
            request.rawBody ?? Buffer.alloc(0),
            request.headers,
            this.providers,
            this.payments,
        )
    }
}
