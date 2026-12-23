import { createHash } from 'node:crypto'
import type {
    ApplicationContext,
    Operator,
    PaymentInput,
    PaymentRecord,
    PaymentType,
    ProviderNotification,
} from '../../../src/entities/Payment'

export const paymentTypes = ['collection', 'payout'] as const
export const paymentStatuses = ['created', 'pending', 'successful', 'failed', 'unknown'] as const
export const paymentOperators = ['airtel', 'mtn'] as const
export const idempotencyKey = 'order_12345'
export const paymentCursor = { id: '30000000-0000-4000-8000-000000000002', createdAt: '2026-12-20T00:00:00.000Z' }
const paymentRequests = {
    collection: {
        airtel: '["collection",2500,"ZMW","Order 123","+260971234567","airtel"]',
        mtn: '["collection",2500,"ZMW","Order 123","+260971234567","mtn"]',
    },
    payout: {
        airtel: '["payout",2500,"ZMW","Order 123","+260971234567","airtel"]',
        mtn: '["payout",2500,"ZMW","Order 123","+260971234567","mtn"]',
    },
}

export function givenPaymentContext(input: Partial<ApplicationContext> = {}): ApplicationContext {
    return {
        partnerId: '10000000-0000-4000-8000-000000000001',
        applicationId: '20000000-0000-4000-8000-000000000001',
        ...input,
    }
}

export function givenPaymentInput(input: Partial<PaymentInput> = {}): PaymentInput {
    return {
        amount: 2500,
        currency: 'ZMW',
        reference: 'Order 123',
        phoneNumber: '+260971234567',
        operator: 'airtel',
        ...input,
    }
}

export function givenPayment(input: Partial<PaymentRecord> = {}): PaymentRecord {
    return {
        ...givenPaymentContext(),
        ...givenPaymentInput(),
        id: paymentCursor.id,
        type: 'collection',
        status: 'created',
        feeAmount: 0,
        feeApplied: false,
        providerReference: null,
        sandbox: false,
        createdAt: new Date(paymentCursor.createdAt),
        updatedAt: new Date(paymentCursor.createdAt),
        ...input,
    }
}

export function givenPayments(paymentCount: number, input: Partial<PaymentRecord> = {}) {
    return Array.from({ length: paymentCount }, (payment, paymentIndex) =>
        givenPayment({
            id: `30000000-0000-4000-8000-${String(paymentCount - paymentIndex).padStart(12, '0')}`,
            ...input,
        }),
    )
}

export function givenPaymentRequestDigest(type: PaymentType, operator: Operator = 'airtel') {
    return createHash('sha256').update(paymentRequests[type][operator]).digest('hex')
}

export function givenEncodedPaymentCursor(value: unknown = paymentCursor) {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function givenInvalidPaymentCursors() {
    return [
        '!',
        Buffer.from('not json').toString('base64url'),
        givenEncodedPaymentCursor({ ...paymentCursor, createdAt: 'invalid-date' }),
        givenEncodedPaymentCursor({ ...paymentCursor, applicationId: givenPaymentContext().applicationId }),
    ]
}

export function givenProviderNotification(input: Partial<ProviderNotification> = {}): ProviderNotification {
    return {
        paymentId: paymentCursor.id,
        operator: 'airtel',
        reference: 'provider-reference-123',
        amount: 2500,
        currency: 'ZMW',
        status: 'successful',
        ...input,
    }
}

export function givenInvalidPaymentAmounts() {
    return [
        { amount: '2500', errors: ['Invalid input: expected number, received string'] },
        { amount: 1.005, errors: ['Amount must be representable as a positive whole number of ngwee'] },
        { amount: 0.001, errors: ['Amount must be representable as a positive whole number of ngwee'] },
        {
            amount: 0,
            errors: [
                'Too small: expected number to be >0',
                'Amount must be representable as a positive whole number of ngwee',
            ],
        },
        {
            amount: -1,
            errors: [
                'Too small: expected number to be >0',
                'Amount must be representable as a positive whole number of ngwee',
            ],
        },
        {
            amount: Number.MAX_SAFE_INTEGER / 100 + 1,
            errors: [
                `Too big: expected number to be <=${Number.MAX_SAFE_INTEGER / 100}`,
                'Amount must be representable as a positive whole number of ngwee',
            ],
        },
    ]
}

export function givenInvalidPaymentPhoneNumbers() {
    const invalidPhoneNumber = 'Invalid string: must match pattern /^\\+260\\d{9}$/'
    const phoneNumberTooShort = 'Too small: expected string to have exactly 13 characters'
    const phoneNumberTooLong = 'Too big: expected string to have exactly 13 characters'
    return [
        { phoneNumber: '', errors: [phoneNumberTooShort, invalidPhoneNumber] },
        { phoneNumber: '260971234567', errors: [phoneNumberTooShort, invalidPhoneNumber] },
        { phoneNumber: '+26097123456', errors: [phoneNumberTooShort, invalidPhoneNumber] },
        { phoneNumber: '+2609712345678', errors: [phoneNumberTooLong, invalidPhoneNumber] },
        { phoneNumber: '+261971234567', errors: [invalidPhoneNumber] },
        { phoneNumber: '+26097123456a', errors: [invalidPhoneNumber] },
        { phoneNumber: ' +260971234567', errors: [phoneNumberTooLong, invalidPhoneNumber] },
        { phoneNumber: '+260971234567 ', errors: [phoneNumberTooLong, invalidPhoneNumber] },
    ]
}
