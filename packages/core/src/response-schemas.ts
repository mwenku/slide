import { z } from 'zod'
import { PartnerApplicationParams, PatchPartnerApplicationWebhookConfigurationRequest } from './application-schemas'
import { PaymentParams, ProviderNotificationSchema, TransactionParams } from './payment-schemas'
import { ApiKeySchema } from './request-schemas'
import { AdminPartnerParams, GetAdminPartnersQueryParams, PartnerCursorSchema } from './zod-schemas'

const timestampSchema = PartnerCursorSchema.shape.createdAt.length(24)
const partnerSchema = z
    .object({
        id: AdminPartnerParams.shape.partnerId,
        name: z.string().min(1).max(120),
        email: z.email().max(254),
        active: z.boolean(),
        createdAt: timestampSchema,
    })
    .strict()

const partnerApplicationSchema = partnerSchema.omit({ email: true }).extend({
    partnerId: AdminPartnerParams.shape.partnerId,
})

const moneyStringSchema = z
    .string()
    .regex(/^(0|[1-9]\d*)$/)
    .refine((value) => value === value.trim())
const partnerApplicationConfigSchema = partnerApplicationSchema.extend({
    collectionWebhookUrl: PatchPartnerApplicationWebhookConfigurationRequest.shape.collectionWebhookUrl.unwrap(),
    payoutWebhookUrl: PatchPartnerApplicationWebhookConfigurationRequest.shape.payoutWebhookUrl.unwrap(),
    webhookSecretConfigured: z.boolean(),
    collateral: moneyStringSchema,
    reservedCollateral: moneyStringSchema,
    currency: ProviderNotificationSchema.shape.currency,
})

const cursorSchema = GetAdminPartnersQueryParams.shape.cursor

export const PaymentSchema = z
    .object({
        id: PaymentParams.shape.paymentId,
        partnerId: AdminPartnerParams.shape.partnerId,
        applicationId: PartnerApplicationParams.shape.appId,
        type: z.enum(['collection', 'payout']),
        status: z.enum(['created', ...ProviderNotificationSchema.shape.status.options]),
        amount: ProviderNotificationSchema.shape.amount,
        currency: ProviderNotificationSchema.shape.currency,
        reference: z.string().min(1).max(100),
        phoneNumber: z
            .string()
            .length(13)
            .regex(/^\+260\d{9}$/),
        operator: ProviderNotificationSchema.shape.operator,
        providerReference: ProviderNotificationSchema.shape.reference.nullable(),
        sandbox: z.boolean(),
        createdAt: timestampSchema,
        updatedAt: timestampSchema,
    })
    .strict()

const collectionSchema = PaymentSchema.extend({ type: z.literal('collection') })
const payoutSchema = PaymentSchema.extend({ type: z.literal('payout') })
const transactionSchema = PaymentSchema.pick({
    partnerId: true,
    applicationId: true,
    type: true,
    amount: true,
    currency: true,
    reference: true,
    operator: true,
    createdAt: true,
}).extend({
    id: TransactionParams.shape.transactionId,
    paymentId: PaymentParams.shape.paymentId,
})

function responseSchema<Data extends z.ZodRawShape>(data: Data) {
    return z.object({ message: z.literal('Ok'), data: z.object(data).strict() }).strict()
}

export const PartnerResponseSchema = responseSchema({ partner: partnerSchema })
export const CreatePartnerResponseSchema = responseSchema({ partner: partnerSchema, apiKey: ApiKeySchema })
export const PartnersResponseSchema = responseSchema({ partners: z.array(partnerSchema), cursor: cursorSchema })
export const ApiKeyResponseSchema = responseSchema({ apiKey: ApiKeySchema })
export const PartnerApplicationResponseSchema = responseSchema({ application: partnerApplicationSchema })
export const CreatePartnerApplicationResponseSchema = responseSchema({
    application: partnerApplicationSchema,
    apiKey: ApiKeySchema,
})
export const PartnerApplicationsResponseSchema = responseSchema({
    apps: z.array(partnerApplicationSchema),
    cursor: cursorSchema,
})
export const PartnerApplicationConfigResponseSchema = responseSchema({ config: partnerApplicationConfigSchema })
export const EmptyResponseSchema = responseSchema({})
export const CollectionResponseSchema = responseSchema({ collection: collectionSchema })
export const PayoutResponseSchema = responseSchema({ payout: payoutSchema })
export const CollectionsResponseSchema = responseSchema({
    collections: z.array(collectionSchema),
    cursor: cursorSchema,
})
export const PayoutsResponseSchema = responseSchema({ payouts: z.array(payoutSchema), cursor: cursorSchema })
export const TransactionResponseSchema = responseSchema({ transaction: transactionSchema })
export const TransactionsResponseSchema = responseSchema({
    transactions: z.array(transactionSchema),
    cursor: cursorSchema,
})
export const ProviderWebhookResponseSchema = responseSchema({ received: z.literal(true) })
export const HealthResponseSchema = z.object({ status: z.literal('ok'), service: z.literal('partners') }).strict()
export const ErrorResponseSchema = z.object({ message: z.string().min(1) }).strict()
export const ValidationErrorResponseSchema = z
    .object({
        message: z.literal('Validation error'),
        validationErrors: z.record(z.string(), z.array(z.string().min(1))),
    })
    .strict()

export const PaymentWebhookSchema = z
    .object({
        type: z.enum(['collection.successful', 'collection.failed', 'payout.successful', 'payout.failed']),
        payment: PaymentSchema,
    })
    .strict()
    .refine((input) => input.type === `${input.payment.type}.${input.payment.status}`, {
        message: 'Webhook type must match payment type and status',
        path: ['type'],
    })
