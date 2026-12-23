import { Module } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { PaymentWorker } from './async/paymentWorker'
import { ReconciliationScanner } from './async/reconciliationScanner'
import { RecoveryRepository } from './async/recoveryRepository'
import { AdminGuard, ApplicationGuard, PartnerGuard } from './auth'
import { AirtelClient } from './clients/airtel/airtelClient'
import { MtnClient } from './clients/mtn/mtnClient'
import { PaymentProviders } from './clients/paymentProviders'
import { Database } from './database'
import { AdminController } from './handlers/admin/adminController'
import { PartnerApplicationsController } from './handlers/applications/partnerApplicationsController'
import { HealthController } from './handlers/health/getHealth'
import { PartnerController } from './handlers/partner/partnerController'
import { PaymentController } from './handlers/payments/paymentController'
import { ProviderWebhookController } from './handlers/payments/providerWebhookController'
import { RecoveryController } from './handlers/recovery/recoveryController'
import { UsersController } from './handlers/users/usersController'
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
        RecoveryController,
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
        RecoveryRepository,
        ReconciliationScanner,
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: SchemaValidationInterceptor },
    ],
})
export class AppModule {}
