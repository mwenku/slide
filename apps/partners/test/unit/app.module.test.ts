import { GUARDS_METADATA, MODULE_METADATA } from '@nestjs/common/constants'
import { APP_FILTER } from '@nestjs/core'
import 'reflect-metadata'
import { AppModule } from '../../src/app.module'
import { AdminGuard, ApplicationGuard, PartnerGuard } from '../../src/auth'
import { AirtelClient } from '../../src/clients/airtel/airtelClient'
import { MtnClient } from '../../src/clients/mtn/mtnClient'
import { AdminController } from '../../src/handlers/admin/adminController'
import { PartnerApplicationsController } from '../../src/handlers/applications/partnerApplicationsController'
import { HealthController } from '../../src/handlers/health/getHealth'
import { PartnerController } from '../../src/handlers/partner/partnerController'
import { PaymentController } from '../../src/handlers/payments/paymentController'
import { ProviderWebhookController } from '../../src/handlers/payments/providerWebhookController'
import { RecoveryController } from '../../src/handlers/recovery/recoveryController'
import { UsersController } from '../../src/handlers/users/usersController'
import { ApiExceptionFilter } from '../../src/middleware/apiExceptionFilter'

describe('partner API route registration', () => {
    it('registers exactly the supported controllers', () => {
        expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AppModule)).toStrictEqual([
            AdminController,
            PartnerApplicationsController,
            PartnerController,
            PaymentController,
            ProviderWebhookController,
            UsersController,
            HealthController,
            RecoveryController,
        ])
    })

    it('requires staff authentication for administration and developer recovery', () => {
        expect(Reflect.getMetadata(GUARDS_METADATA, AdminController)).toStrictEqual([AdminGuard])
        expect(Reflect.getMetadata(GUARDS_METADATA, RecoveryController)).toStrictEqual([AdminGuard])
    })

    it('keeps process health public', () => {
        expect(Reflect.getMetadata(GUARDS_METADATA, HealthController)).toBeUndefined()
        expect(new HealthController().getHealth()).toStrictEqual({ status: 'ok', service: 'partners' })
    })

    it('separates partner management credentials from application credentials', () => {
        expect(Reflect.getMetadata(GUARDS_METADATA, PartnerApplicationsController)).toStrictEqual([PartnerGuard])
        expect(Reflect.getMetadata(GUARDS_METADATA, PartnerController)).toStrictEqual([ApplicationGuard])
        expect(Reflect.getMetadata(GUARDS_METADATA, PaymentController)).toStrictEqual([ApplicationGuard])
        expect(Reflect.getMetadata(GUARDS_METADATA, UsersController)).toStrictEqual([ApplicationGuard])
    })

    it('registers the public error sanitizer as the global exception filter', () => {
        const providers: unknown[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule)
        const filters = providers.filter(
            (provider) =>
                provider && typeof provider === 'object' && 'provide' in provider && provider.provide === APP_FILTER,
        )

        expect(filters).toStrictEqual([{ provide: APP_FILTER, useClass: ApiExceptionFilter }])
    })

    it.each([MtnClient, AirtelClient])('registers %p through a lazy factory', (clientClass) => {
        const providers: unknown[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule)
        const clientProviders = providers.filter(
            (provider) =>
                provider && typeof provider === 'object' && 'provide' in provider && provider.provide === clientClass,
        )

        expect(clientProviders).toStrictEqual([{ provide: clientClass, useFactory: expect.any(Function) }])
        const provider = clientProviders[0] as { useFactory: () => MtnClient | AirtelClient }
        expect(provider.useFactory()).toBeInstanceOf(clientClass)
    })
})
