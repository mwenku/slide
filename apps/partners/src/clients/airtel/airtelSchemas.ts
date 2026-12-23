import { z } from 'zod'
import { AirtelCredentialSchema, OperatorTokenRequestSchema } from '../../../zod-schemas'

export const AirtelClientSettingsSchema = z
    .object({
        tokenUrl: z.string().optional(),
        clientId: AirtelCredentialSchema,
        clientSecret: AirtelCredentialSchema,
        environment: z.enum(['sandbox', 'production']).optional(),
        baseUrl: z.string().optional(),
        pin: z.string().optional(),
        pinPublicKey: z.string().optional(),
        payoutWalletType: z.string().optional(),
        payoutTransactionType: z.string().optional(),
        signRequests: z.boolean().optional(),
    })
    .strict()

export const AirtelUrlSchema = OperatorTokenRequestSchema.shape.url
export const AirtelBaseUrlSchema = AirtelUrlSchema.refine((value) => {
    try {
        const destination = new URL(value)
        return destination.pathname === '/' && !destination.search
    } catch {
        return false
    }
})
export const AirtelPaymentTypeSchema = z.enum(['collection', 'payout'])
export const AirtelPaymentIdSchema = z.uuid()
export const AirtelPaymentInputSchema = z
    .object({
        paymentId: AirtelPaymentIdSchema,
        reference: z.string().min(1).max(255),
        amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        phoneNumber: z.string().regex(/^\+260\d{9}$/),
    })
    .strict()

const responseStatus = z.object({ code: z.literal('200'), success: z.literal(true) }).passthrough()
const transaction = z
    .object({
        id: AirtelPaymentIdSchema,
        status: z.enum(['TF', 'TS', 'TA', 'TIP', 'TE']),
        airtel_money_id: z.string().optional(),
        message: z.string().optional(),
    })
    .passthrough()

export const AirtelPaymentStatusSchema = z
    .object({ data: z.object({ transaction }).passthrough(), status: responseStatus })
    .passthrough()
export const AirtelSubmissionResponseSchema = z
    .object({
        data: z.object({
            transaction: transaction.extend({ status: z.enum(['SUCCESS', 'TF', 'TS', 'TA', 'TIP', 'TE']) }),
        }),
        status: responseStatus,
    })
    .passthrough()
export const AirtelEncryptionKeysSchema = z
    .object({
        data: z.object({
            key_id: z.union([z.number().int().positive(), z.string().min(1)]),
            key: z.string().min(1),
            valid_upto: z.string().min(1),
        }),
        status: responseStatus,
    })
    .passthrough()
export const AirtelCallbackSchema = z
    .object({ transaction: z.object({ id: AirtelPaymentIdSchema }).passthrough() })
    .passthrough()
export const AirtelUserInfoInputSchema = z.string().regex(/^260\d{9}$/)
export const AirtelUserInfoResponseSchema = z
    .object({
        data: z
            .object({
                msisdn: z.string().regex(/^(?:\+?260)?\d{9}$/),
                first_name: z.string().optional(),
                last_name: z.string().optional(),
                grade: z.string().optional(),
                is_barred: z.boolean().optional(),
                is_pin_set: z.boolean().optional(),
                registration: z.object({ status: z.string().optional() }).passthrough().optional(),
            })
            .passthrough(),
        status: responseStatus,
    })
    .passthrough()
