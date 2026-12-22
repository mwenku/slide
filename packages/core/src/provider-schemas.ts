import { createPaymentSchema, ProviderNotificationSchema } from './payment-schemas'

export const ProviderRequestSchema = createPaymentSchema
    .extend({
        paymentId: ProviderNotificationSchema.shape.paymentId,
    })
    .strict()

export const ProviderResultSchema = ProviderNotificationSchema.pick({ reference: true, status: true }).strict()
