import { z } from 'zod'
import { kwachaToNgwee } from './utils/money'

export const createPartnerSchema = z
    .object({
        name: z.string().trim().min(1).max(120),
        email: z.email().max(254),
    })
    .strict()

export const AdminPartnerParams = z.object({ partnerId: z.uuid() }).strict()

export const GetAdminPartnersQueryParams = z
    .object({
        limit: z
            .string()
            .regex(/^[1-9]\d*$/)
            .transform(Number)
            .pipe(z.number().int().max(100))
            .default(20),
        cursor: z.string().min(1).max(512).optional(),
    })
    .strict()

export const PatchAdminPartnerRequest = z
    .object({
        name: z.string().trim().min(1).max(120).optional(),
        email: z.email().max(254).optional(),
        active: z.boolean().optional(),
    })
    .strict()
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })

export const PartnerCursorSchema = z
    .object({
        id: z.uuid(),
        createdAt: z.iso.datetime({ precision: 3 }),
    })
    .strict()

const applicationName = z.string().trim().min(1).max(120)
const webhookUrl = z
    .string()
    .max(2048)
    .refine(
        (value) => {
            const authority = value.split(/[/?#]/)[2]
            if (
                !/^https:\/\//i.test(value) ||
                /\s/.test(value) ||
                value.includes('\\') ||
                !authority ||
                authority.includes('@')
            ) {
                return false
            }
            try {
                const url = new URL(value)
                return url.protocol === 'https:' && !url.username && !url.password && !value.includes('#')
            } catch {
                return false
            }
        },
        { message: 'Webhook URL must use HTTPS without credentials or fragments' },
    )

export const PartnerApplicationParams = z.object({ appId: z.uuid() }).strict()
export const GetPartnerApplicationsQueryParams = GetAdminPartnersQueryParams
const webhookConfigurationFields = {
    webhookUrl: webhookUrl.nullable().optional(),
    collectionWebhookUrl: webhookUrl.nullable().optional(),
    payoutWebhookUrl: webhookUrl.nullable().optional(),
    webhookSecret: z.string().min(32).max(256).optional(),
}
const webhookUrlCombination = {
    message: 'webhookUrl cannot be combined with collectionWebhookUrl or payoutWebhookUrl',
    path: ['webhookUrl'],
}
function hasSeparateWebhookUrls(input: {
    webhookUrl?: string | null
    collectionWebhookUrl?: string | null
    payoutWebhookUrl?: string | null
}) {
    return (
        input.webhookUrl === undefined ||
        (input.collectionWebhookUrl === undefined && input.payoutWebhookUrl === undefined)
    )
}
export const CreatePartnerApplicationRequest = z
    .object({ name: applicationName, ...webhookConfigurationFields })
    .strict()
    .refine(hasSeparateWebhookUrls, webhookUrlCombination)
export const PatchPartnerApplicationRequest = z
    .object({
        name: applicationName.optional(),
        active: z.boolean().optional(),
        ...webhookConfigurationFields,
    })
    .strict()
    .refine(hasSeparateWebhookUrls, webhookUrlCombination)
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })

export const PatchPartnerApplicationWebhookConfigurationRequest = z
    .object(webhookConfigurationFields)
    .strict()
    .refine(hasSeparateWebhookUrls, webhookUrlCombination)
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })

export const createPaymentSchema = z
    .object({
        amount: z
            .number()
            .positive()
            .max(Number.MAX_SAFE_INTEGER / 100)
            .refine((amount) => kwachaToNgwee(amount) !== undefined, {
                message: 'Amount must be representable as a positive whole number of ngwee',
            }),
        currency: z.literal('ZMW'),
        reference: z.string().trim().min(1).max(100),
        phoneNumber: z
            .string()
            .length(13)
            .regex(/^\+260\d{9}$/),
        operator: z.enum(['airtel', 'mtn']),
    })
    .strict()

export const PaymentParams = z.object({ paymentId: z.uuid() }).strict()
export const TransactionParams = z.object({ transactionId: z.uuid() }).strict()
export const RecoveryJobParams = z.object({ jobId: z.uuid() }).strict()
export const GetRecoveryJobsQueryParams = GetAdminPartnersQueryParams
export const UserInfoParams = z
    .object({
        phoneNumber: z
            .string()
            .regex(/^\+?260\d{9}$/)
            .refine((value) => value.trim() === value)
            .transform((value) => value.replace(/^\+/, '')),
    })
    .strict()
export const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/)
export const ProviderNotificationSchema = z
    .object({
        paymentId: z.uuid(),
        operator: z.enum(['airtel', 'mtn']),
        reference: z.string().min(1).max(200),
        amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        currency: z.literal('ZMW'),
        status: z.enum(['pending', 'successful', 'failed', 'unknown']),
    })
    .strict()

const headerValueSchema = z.union([z.string(), z.array(z.string()), z.undefined()])

export const EmptyInputSchema = z.object({}).strict()
export const EmptyBodySchema = EmptyInputSchema.optional()
export const HttpHeadersSchema = z.record(z.string(), headerValueSchema)
export const PaymentHeadersSchema = z.object({ 'idempotency-key': IdempotencyKey }).catchall(headerValueSchema)
export const ApiKeySchema = z
    .string()
    .length(73)
    .regex(/^slide_sk_[a-f0-9]{64}$/)
export const AdminAuthorizationSchema = z
    .string()
    .startsWith('Bearer ')
    .min(8)
    .refine((value) => !/[\r\n]/.test(value))
export const CollectionParams = z.object({ collectionId: PaymentParams.shape.paymentId }).strict()
export const PayoutParams = z.object({ payoutId: PaymentParams.shape.paymentId }).strict()
export const ProviderWebhookBodySchema = z.json().optional()
export const ProviderWebhookRawBodySchema = z.instanceof(Uint8Array).optional()

export const ProviderRequestSchema = createPaymentSchema
    .extend({
        amount: ProviderNotificationSchema.shape.amount,
        paymentId: ProviderNotificationSchema.shape.paymentId,
    })
    .strict()

export const ProviderResultSchema = ProviderNotificationSchema.pick({ reference: true, status: true }).strict()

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

const moneySchema = z
    .number()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER / 100)
    .refine((amount) => amount === 0 || kwachaToNgwee(amount) !== undefined, {
        message: 'Amount must be representable as a whole number of ngwee',
    })
const partnerApplicationConfigSchema = partnerApplicationSchema.extend({
    collectionWebhookUrl: PatchPartnerApplicationWebhookConfigurationRequest.shape.collectionWebhookUrl.unwrap(),
    payoutWebhookUrl: PatchPartnerApplicationWebhookConfigurationRequest.shape.payoutWebhookUrl.unwrap(),
    webhookSecretConfigured: z.boolean(),
    collateral: moneySchema,
    reservedCollateral: moneySchema,
    collectionFee: moneySchema,
    payoutFee: moneySchema,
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
        amount: createPaymentSchema.shape.amount,
        feeAmount: moneySchema,
        feeApplied: z.boolean(),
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
    feeAmount: PaymentSchema.shape.feeAmount,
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
    webhookSecret: z.string().min(32).max(256).optional(),
})
export const RecoveryJobSchema = z
    .object({
        id: RecoveryJobParams.shape.jobId,
        paymentId: PaymentParams.shape.paymentId,
        type: z.enum(['submitPayment', 'deliverWebhook']),
        status: z.enum(['queued', 'processing', 'completed', 'dead']),
        attempts: z.number().int().nonnegative(),
        availableAt: timestampSchema,
        createdAt: timestampSchema,
        lastError: z.string().nullable(),
    })
    .strict()
export const RecoveryJobsResponseSchema = responseSchema({ jobs: z.array(RecoveryJobSchema), cursor: cursorSchema })
export const RecoveryJobResponseSchema = responseSchema({ job: RecoveryJobSchema })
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

export const ApiErrorResponseSchema = z.union([ErrorResponseSchema, ValidationErrorResponseSchema])

export const OperatorTokenRequestSchema = z
    .object({
        url: z.string().refine((value) => {
            const authority = value.split(/[/?#]/)[2]
            if (
                !authority ||
                authority.includes('@') ||
                !/^https:\/\//i.test(value) ||
                /\s/.test(value) ||
                value.includes('\\') ||
                value.includes('#')
            ) {
                return false
            }
            try {
                const destination = new URL(value)
                return destination.protocol === 'https:' && !destination.username && !destination.password
            } catch {
                return false
            }
        }),
        headers: z.record(z.string(), z.string()),
        body: z.string().optional(),
    })
    .strict()

export const OperatorTokenResponseSchema = z
    .object({
        access_token: z
            .string()
            .min(1)
            .max(16384)
            .regex(/^[A-Za-z0-9._~+/-]+=*$/)
            .refine((value) => !/\s/.test(value)),
        token_type: z.string().refine((value) => value.toLowerCase() === 'bearer' || value === 'access_token'),
        expires_in: z
            .union([
                z.number(),
                z
                    .string()
                    .regex(/^[1-9]\d*$/)
                    .refine((value) => value.trim() === value)
                    .transform(Number),
            ])
            .pipe(z.number().int().positive().max(31536000)),
    })
    .strict()

export const AirtelCredentialSchema = z
    .string()
    .refine((value) => value.trim().length > 0 && !/[\x00-\x1F\x7F]/.test(value))
export const AirtelAuthenticationParamsSchema = z
    .object({
        tokenUrl: z.string().min(1),
        clientId: AirtelCredentialSchema,
        clientSecret: AirtelCredentialSchema,
    })
    .strict()
export const AirtelTokenRequestSchema = z
    .object({
        client_id: AirtelCredentialSchema,
        client_secret: AirtelCredentialSchema,
        grant_type: z.literal('client_credentials'),
    })
    .strict()

export const MtnApiUserIdSchema = z
    .object({
        apiUserId: z
            .string()
            .refine(
                (value) =>
                    value.length === 36 &&
                    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value),
                { message: 'Invalid UUID' },
            ),
    })
    .strict()

export const MtnCallbackUrlSchema = webhookUrl
export const MtnProviderCallbackSchema = z.object({ externalId: MtnApiUserIdSchema.shape.apiUserId })
export const MtnApiUserRequestSchema = z
    .object({
        providerCallbackHost: z
            .string()
            .max(253)
            .refine(
                (value) =>
                    value.trim() === value &&
                    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value),
                { message: 'Expected a hostname without a scheme, port, or path' },
            )
            .optional(),
    })
    .strict()
export const MtnApiKeyResponseSchema = z
    .object({
        apiKey: z
            .string()
            .min(1)
            .max(4096)
            .refine((value) => !/[^\x21-\x7E]/.test(value)),
    })
    .strict()
export const MtnCredentialSchema = z
    .string()
    .min(1)
    .refine((value) => !/[\s\u0000-\u001f\u007f-\u009f]/.test(value))
export const MtnCredentialsSchema = z
    .object({
        userId: MtnCredentialSchema.refine((value) => !value.includes(':')),
        credential: MtnCredentialSchema,
        subscriptionKey: MtnCredentialSchema,
    })
    .strict()
export const MtnPaymentTypeSchema = z.enum(['collection', 'payout'])
export const MtnAuthenticationParamsSchema = z
    .object({
        environment: z.enum(['sandbox', 'production']),
        type: MtnPaymentTypeSchema,
    })
    .strict()
export const MtnSandboxParamsSchema = MtnAuthenticationParamsSchema.extend({ environment: z.literal('sandbox') })
export const MtnPaymentInputSchema = z
    .object({
        referenceId: MtnApiUserIdSchema.shape.apiUserId,
        externalId: z.string().min(1).max(100),
        amount: z
            .string()
            .regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/)
            .refine((value) => Number(value) > 0 && Number.isFinite(Number(value))),
        currency: z.string().regex(/^[A-Z]{3}$/),
        phoneNumber: z.string().regex(/^\d{5,15}$/),
    })
    .strict()
export const MtnUserInfoParamsSchema = MtnPaymentInputSchema.pick({ phoneNumber: true }).extend({
    phoneNumber: MtnPaymentInputSchema.shape.phoneNumber.refine((value) => value.trim() === value),
})
export const MtnBasicUserInfoSchema = z.object({
    given_name: z.string().optional(),
    family_name: z.string().optional(),
    birthdate: z.string().optional(),
    locale: z.string().optional(),
    gender: z.string().optional(),
    status: z.string().optional(),
})
export const UserInfoSchema = MtnBasicUserInfoSchema.extend({
    grade: z.string().optional(),
    is_barred: z.boolean().optional(),
    is_pin_set: z.boolean().optional(),
})
export const UserInfoResponseSchema = responseSchema({
    operator: z.enum(['mtn', 'airtel']),
    phoneNumber: z.string().regex(/^260(?:76|96|57|77|97)\d{7}$/),
    user: UserInfoSchema,
})
export const MtnAccountHolderSchema = z.object({ partyIdType: z.string(), partyId: z.string() }).strict()
export const MtnPaymentStatusSchema = z
    .object({
        status: z.enum(['PENDING', 'SUCCESSFUL', 'FAILED']),
        amount: z.string().optional(),
        currency: z.string().optional(),
        externalId: z.string().optional(),
        financialTransactionId: z.string().optional(),
        payerMessage: z.string().optional(),
        payeeNote: z.string().optional(),
        payer: MtnAccountHolderSchema.optional(),
        payee: MtnAccountHolderSchema.optional(),
        reason: z
            .union([z.string(), z.object({ code: z.string(), message: z.string().optional() }).strict()])
            .optional(),
    })
    .strict()
