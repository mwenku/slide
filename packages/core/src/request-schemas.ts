import { z } from 'zod'
import { IdempotencyKey, PaymentParams } from './payment-schemas'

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
