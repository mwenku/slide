import { Module } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { AdminGuard, ApplicationGuard, PartnerGuard } from './auth'
import { AirtelClient } from './clients/airtelClient'
import { MtnClient } from './clients/mtnClient'
import { PaymentProviders } from './clients/paymentProviders'
import { Database } from './database'
import { AdminController } from './handlers/admin/adminController'
import { PartnerApplicationsController } from './handlers/applications/partnerApplicationsController'
import { HealthController } from './handlers/health/getHealth'
import { PartnerController } from './handlers/partner/partnerController'
import { PaymentController } from './handlers/payments/paymentController'
import { ProviderWebhookController } from './handlers/payments/providerWebhookController'
import { UsersController } from './handlers/users/usersController'
import { PaymentWorker } from './jobs/paymentWorker'
import { ApiExceptionFilter } from './middleware/apiExceptionFilter'
import { SchemaValidationInterceptor } from './middleware/schemaValidationInterceptor'
import { PrismaPartnerApplicationRepository } from './repositories/applicationRepository'
import { PrismaPartnerRepository } from './repositories/partnerRepository'
import { PrismaPaymentRepository } from './repositories/paymentRepository'

@Module({
    controllers: [
        AdminController,
        PartnerApplicationsController,
        PartnerController,
        PaymentController,
        ProviderWebhookController,
        UsersController,
        HealthController,
    ],
    providers: [
        Database,
        AdminGuard,
        PartnerGuard,
        ApplicationGuard,
        PrismaPartnerRepository,
        PrismaPartnerApplicationRepository,
        PrismaPaymentRepository,
        PaymentProviders,
        { provide: MtnClient, useFactory: () => new MtnClient() },
        { provide: AirtelClient, useFactory: () => new AirtelClient() },
        PaymentWorker,
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: SchemaValidationInterceptor },
    ],
})
export class AppModule {}
