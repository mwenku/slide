import type { CreatePayment } from '@slide/core'
import { randomUUID } from 'node:crypto'

export function givenPartner() {
    return {
        id: randomUUID(),
        name: 'Partner',
        email: 'partner@example.com',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
    }
}

export function givenApplication(partnerId: string, applicationId = randomUUID()) {
    return {
        id: applicationId,
        partnerId,
        name: 'Application',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
    }
}

export function givenPaymentInput(): CreatePayment {
    return { amount: 1500, currency: 'ZMW', reference: 'order-123', phoneNumber: '+260977123456', operator: 'airtel' }
}

export function givenPayment(applicationId: string) {
    return {
        ...givenPaymentInput(),
        id: randomUUID(),
        applicationId,
        type: 'collection' as const,
        status: 'pending' as const,
        amount: 1500n,
        providerReference: null,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
        updatedAt: new Date('2026-12-20T00:00:00.000Z'),
    }
}
