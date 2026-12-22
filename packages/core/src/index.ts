import type { z } from 'zod'
import type { createPartnerSchema, createPaymentSchema } from '../../../apps/partners/zod-schemas'

export type CreatePartner = z.infer<typeof createPartnerSchema>
export type CreatePayment = z.infer<typeof createPaymentSchema>
export * from '../../../apps/partners/zod-schemas'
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
export type { PaymentProvider, PaymentProviderRegistry, ProviderRequest, ProviderResult } from './provider'
export { digestApiKey, generateApiKey } from './utils/apiKeys'
export { decodeCursor, paginate } from './utils/pagination'
export { digestPaymentRequest } from './utils/paymentRequests'
export { validateInput } from './utils/validateInput'
