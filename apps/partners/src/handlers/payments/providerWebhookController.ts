import type { RawBodyRequest } from '@nestjs/common'
import { Controller, HttpCode, Post, Req } from '@nestjs/common'
import type { Request } from 'express'
import { PaymentProviders } from '../../clients/paymentProviders'
import { PrismaPaymentRepository } from '../../repositories/paymentRepository'
import { postAirtelCollectionProviderCallback } from './postAirtelCollectionProviderCallback'
import { postAirtelPayoutProviderCallback } from './postAirtelPayoutProviderCallback'
import { postMtnProviderCallback } from './postMtnProviderCallback'

@Controller('webhooks')
export class ProviderWebhookController {
    constructor(
        private readonly providers: PaymentProviders,
        private readonly payments: PrismaPaymentRepository,
    ) {}

    @Post('mtn')
    @HttpCode(200)
    postMtnProviderCallback(@Req() request: RawBodyRequest<Request>) {
        return postMtnProviderCallback(
            request.rawBody ?? Buffer.alloc(0),
            request.headers,
            this.providers,
            this.payments,
        )
    }

    @Post('airtel/collections')
    @HttpCode(200)
    postAirtelCollectionProviderCallback(@Req() request: RawBodyRequest<Request>) {
        return postAirtelCollectionProviderCallback(
            request.rawBody ?? Buffer.alloc(0),
            request.headers,
            this.providers,
            this.payments,
        )
    }

    @Post('airtel/payouts')
    @HttpCode(200)
    postAirtelPayoutProviderCallback(@Req() request: RawBodyRequest<Request>) {
        return postAirtelPayoutProviderCallback(
            request.rawBody ?? Buffer.alloc(0),
            request.headers,
            this.providers,
            this.payments,
        )
    }
}
