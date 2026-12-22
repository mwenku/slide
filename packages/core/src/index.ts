import { z } from 'zod'
import { createPaymentSchema } from './payment-schemas'

export const createPartnerSchema = z
    .object({
        name: z.string().trim().min(1).max(120),
        email: z.email().max(254),
    })
    .strict()

export type CreatePartner = z.infer<typeof createPartnerSchema>
export type CreatePayment = z.infer<typeof createPaymentSchema>
export {
    CreatePartnerApplicationRequest,
    GetPartnerApplicationsQueryParams,
    PartnerApplicationParams,
    PatchPartnerApplicationRequest,
    PatchPartnerApplicationWebhookConfigurationRequest,
} from './application-schemas'
export type { Partner, PartnerApiKey, PartnerCursor, PartnerRepository, UpdatePartner } from './entities/Partner'
export type {
    PartnerApplication,
    PartnerApplicationConfig,
    PartnerApplicationRepository,
    UpdatePartnerApplication,
    UpdatePartnerApplicationWebhookConfiguration,
} from './entities/PartnerApplication'
export type {
    ApplicationContext,
    Operator,
    PaymentInput,
    PaymentRecord,
    PaymentRepository,
    PaymentStatus,
    PaymentType,
    ProviderNotification,
    TransactionRecord,
} from './entities/Payment'
export { createTransactionRecord } from './entities/Transaction'
export {
    ApplicationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
    ValidationError,
} from './errors'
export {
    createPaymentSchema,
    IdempotencyKey,
    PaymentParams,
    ProviderNotificationSchema,
    TransactionParams,
} from './payment-schemas'
export type { PaymentProvider, PaymentProviderRegistry, ProviderRequest, ProviderResult } from './provider'
export * from './provider-schemas'
export * from './request-schemas'
export * from './response-schemas'
export { digestApiKey, generateApiKey } from './utils/apiKeys'
export { decodeCursor, paginate } from './utils/pagination'
export { digestPaymentRequest } from './utils/paymentRequests'
export { validateInput } from './utils/validateInput'
export { AdminPartnerParams, GetAdminPartnersQueryParams, PatchAdminPartnerRequest } from './zod-schemas'
