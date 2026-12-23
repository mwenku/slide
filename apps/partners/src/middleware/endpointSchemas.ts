import {
    AdminPartnerParams,
    ApiKeyResponseSchema,
    CollectionParams,
    CollectionResponseSchema,
    CollectionsResponseSchema,
    CreatePartnerApplicationRequest,
    CreatePartnerApplicationResponseSchema,
    CreatePartnerResponseSchema,
    EmptyBodySchema,
    EmptyInputSchema,
    EmptyResponseSchema,
    GetAdminPartnersQueryParams,
    GetPartnerApplicationsQueryParams,
    GetRecoveryJobsQueryParams,
    HealthResponseSchema,
    HttpHeadersSchema,
    PartnerApplicationConfigResponseSchema,
    PartnerApplicationParams,
    PartnerApplicationResponseSchema,
    PartnerApplicationsResponseSchema,
    PartnerResponseSchema,
    PartnersResponseSchema,
    PatchAdminPartnerRequest,
    PatchPartnerApplicationRequest,
    PatchPartnerApplicationWebhookConfigurationRequest,
    PaymentHeadersSchema,
    PaymentParams,
    PayoutParams,
    PayoutResponseSchema,
    PayoutsResponseSchema,
    ProviderWebhookBodySchema,
    ProviderWebhookRawBodySchema,
    ProviderWebhookResponseSchema,
    RecoveryJobParams,
    RecoveryJobResponseSchema,
    RecoveryJobsResponseSchema,
    TransactionParams,
    TransactionResponseSchema,
    TransactionsResponseSchema,
    UserInfoParams,
    UserInfoResponseSchema,
    createPartnerSchema,
    createPaymentSchema,
} from '@slide/core'
import { z } from 'zod'
import { AdminController } from '../handlers/admin/adminController'
import { PartnerApplicationsController } from '../handlers/applications/partnerApplicationsController'
import { HealthController } from '../handlers/health/getHealth'
import { PartnerController } from '../handlers/partner/partnerController'
import { PaymentController } from '../handlers/payments/paymentController'
import { ProviderWebhookController } from '../handlers/payments/providerWebhookController'
import { RecoveryController } from '../handlers/recovery/recoveryController'
import { UsersController } from '../handlers/users/usersController'

type EndpointSchema = {
    body: z.ZodType
    params: z.ZodType
    query: z.ZodType
    headers: z.ZodType
    rawBody?: z.ZodType
    response: z.ZodType
}

function endpoint(response: z.ZodType, input: Partial<Omit<EndpointSchema, 'response'>> = {}): EndpointSchema {
    return {
        body: EmptyBodySchema,
        params: EmptyInputSchema,
        query: EmptyInputSchema,
        headers: HttpHeadersSchema,
        ...input,
        response,
    }
}

export const endpointSchemas = new Map<Function, EndpointSchema>([
    [
        RecoveryController.prototype.getRecoveryJobs,
        endpoint(RecoveryJobsResponseSchema, { query: GetRecoveryJobsQueryParams }),
    ],
    [
        RecoveryController.prototype.postPaymentReconciliation,
        endpoint(RecoveryJobResponseSchema, { params: PaymentParams }),
    ],
    [
        RecoveryController.prototype.postPaymentSubmissionRetry,
        endpoint(RecoveryJobResponseSchema, { params: PaymentParams }),
    ],
    [
        RecoveryController.prototype.postWebhookDeliveryRetry,
        endpoint(RecoveryJobResponseSchema, { params: RecoveryJobParams }),
    ],
    [AdminController.prototype.postAdminPartner, endpoint(CreatePartnerResponseSchema, { body: createPartnerSchema })],
    [
        AdminController.prototype.getAdminPartners,
        endpoint(PartnersResponseSchema, { query: GetAdminPartnersQueryParams }),
    ],
    [AdminController.prototype.getAdminPartner, endpoint(PartnerResponseSchema, { params: AdminPartnerParams })],
    [
        AdminController.prototype.patchAdminPartner,
        endpoint(PartnerResponseSchema, { params: AdminPartnerParams, body: PatchAdminPartnerRequest }),
    ],
    [
        AdminController.prototype.postAdminGeneratePartnerApiKey,
        endpoint(ApiKeyResponseSchema, { params: AdminPartnerParams }),
    ],
    [
        PartnerApplicationsController.prototype.postPartnerApplication,
        endpoint(CreatePartnerApplicationResponseSchema, { body: CreatePartnerApplicationRequest }),
    ],
    [
        PartnerApplicationsController.prototype.getPartnerApplications,
        endpoint(PartnerApplicationsResponseSchema, { query: GetPartnerApplicationsQueryParams }),
    ],
    [
        PartnerApplicationsController.prototype.getPartnerApplication,
        endpoint(PartnerApplicationResponseSchema, { params: PartnerApplicationParams }),
    ],
    [
        PartnerApplicationsController.prototype.patchPartnerApplication,
        endpoint(PartnerApplicationResponseSchema, {
            params: PartnerApplicationParams,
            body: PatchPartnerApplicationRequest,
        }),
    ],
    [
        PartnerApplicationsController.prototype.postPartnerApplicationApiKey,
        endpoint(ApiKeyResponseSchema, { params: PartnerApplicationParams }),
    ],
    [
        PartnerApplicationsController.prototype.deletePartnerApplicationApiKey,
        endpoint(EmptyResponseSchema, { params: PartnerApplicationParams }),
    ],
    [PartnerController.prototype.getPartnerConfig, endpoint(PartnerApplicationConfigResponseSchema)],
    [
        PartnerController.prototype.patchPartnerConfig,
        endpoint(PartnerApplicationConfigResponseSchema, { body: PatchPartnerApplicationWebhookConfigurationRequest }),
    ],
    [PartnerController.prototype.postPartnerApiKey, endpoint(ApiKeyResponseSchema)],
    [
        PaymentController.prototype.postCollection,
        endpoint(CollectionResponseSchema, { body: createPaymentSchema, headers: PaymentHeadersSchema }),
    ],
    [
        PaymentController.prototype.postPayout,
        endpoint(PayoutResponseSchema, { body: createPaymentSchema, headers: PaymentHeadersSchema }),
    ],
    [
        PaymentController.prototype.getCollections,
        endpoint(CollectionsResponseSchema, { query: GetAdminPartnersQueryParams }),
    ],
    [PaymentController.prototype.getCollection, endpoint(CollectionResponseSchema, { params: CollectionParams })],
    [PaymentController.prototype.getPayouts, endpoint(PayoutsResponseSchema, { query: GetAdminPartnersQueryParams })],
    [PaymentController.prototype.getPayout, endpoint(PayoutResponseSchema, { params: PayoutParams })],
    [
        PaymentController.prototype.getTransactions,
        endpoint(TransactionsResponseSchema, { query: GetAdminPartnersQueryParams }),
    ],
    [PaymentController.prototype.getTransaction, endpoint(TransactionResponseSchema, { params: TransactionParams })],
    [
        ProviderWebhookController.prototype.postMtnProviderCallback,
        endpoint(ProviderWebhookResponseSchema, {
            body: ProviderWebhookBodySchema,
            rawBody: ProviderWebhookRawBodySchema,
        }),
    ],
    [
        ProviderWebhookController.prototype.postAirtelCollectionProviderCallback,
        endpoint(ProviderWebhookResponseSchema, {
            body: ProviderWebhookBodySchema,
            rawBody: ProviderWebhookRawBodySchema,
        }),
    ],
    [
        ProviderWebhookController.prototype.postAirtelPayoutProviderCallback,
        endpoint(ProviderWebhookResponseSchema, {
            body: ProviderWebhookBodySchema,
            rawBody: ProviderWebhookRawBodySchema,
        }),
    ],
    [UsersController.prototype.getUserInfo, endpoint(UserInfoResponseSchema, { params: UserInfoParams })],
    [HealthController.prototype.getHealth, endpoint(HealthResponseSchema)],
])
