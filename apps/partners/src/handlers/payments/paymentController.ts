import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common'
import type { ApplicationRequest } from '../../auth'
import { ApplicationGuard } from '../../auth'
import { PaymentProviders } from '../../clients/paymentProviders'
import { PrismaPaymentRepository } from '../../repositories/paymentRepository'
import { getCollection } from './getCollection'
import { getCollections } from './getCollections'
import { getPayout } from './getPayout'
import { getPayouts } from './getPayouts'
import { getApplicationTransaction } from './getTransaction'
import { getTransactions } from './getTransactions'
import { postCollection } from './postCollection'
import { postPayout } from './postPayout'

@Controller()
@UseGuards(ApplicationGuard)
export class PaymentController {
    constructor(
        private readonly repository: PrismaPaymentRepository,
        private readonly providers: PaymentProviders,
    ) {}

    @Post('collections')
    @HttpCode(200)
    postCollection(
        @Req() request: ApplicationRequest,
        @Body() body: unknown,
        @Headers('idempotency-key') key: unknown,
    ) {
        return postCollection(
            { partnerId: request.partnerId, applicationId: request.applicationId },
            body,
            key,
            this.repository,
            this.providers,
        )
    }

    @Post('payouts')
    @HttpCode(200)
    postPayout(@Req() request: ApplicationRequest, @Body() body: unknown, @Headers('idempotency-key') key: unknown) {
        return postPayout(
            { partnerId: request.partnerId, applicationId: request.applicationId },
            body,
            key,
            this.repository,
            this.providers,
        )
    }

    @Get('collections')
    getCollections(@Req() request: ApplicationRequest, @Query() query: unknown) {
        return getCollections(request, query, this.repository)
    }

    @Get('collections/:collectionId')
    getCollection(@Req() request: ApplicationRequest, @Param('collectionId') paymentId: string) {
        return getCollection(request, paymentId, this.repository)
    }

    @Get('payouts')
    getPayouts(@Req() request: ApplicationRequest, @Query() query: unknown) {
        return getPayouts(request, query, this.repository)
    }

    @Get('payouts/:payoutId')
    getPayout(@Req() request: ApplicationRequest, @Param('payoutId') paymentId: string) {
        return getPayout(request, paymentId, this.repository)
    }

    @Get('transactions')
    getTransactions(@Req() request: ApplicationRequest, @Query() query: unknown) {
        return getTransactions(request, query, this.repository)
    }

    @Get('transactions/:transactionId')
    getTransaction(@Req() request: ApplicationRequest, @Param('transactionId') transactionId: string) {
        return getApplicationTransaction(request, transactionId, this.repository)
    }
}
