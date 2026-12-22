import { z } from 'zod'

export const createPaymentSchema = z
    .object({
        amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        currency: z.literal('ZMW'),
        reference: z.string().trim().min(1).max(100),
        phoneNumber: z.string().regex(/^\+260\d{9}$/),
        operator: z.enum(['airtel', 'mtn']),
    })
    .strict()

export const PaymentParams = z.object({ paymentId: z.uuid() }).strict()
export const TransactionParams = z.object({ transactionId: z.uuid() }).strict()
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
