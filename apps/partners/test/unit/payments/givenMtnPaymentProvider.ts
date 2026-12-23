import type { Payment } from '@prisma/client'
import type { ProviderRequest } from '@slide/core'
import { Buffer } from 'node:buffer'
import type { MtnClient } from '../../../src/clients/mtn/mtnClient'
import { MtnPaymentProvider } from '../../../src/clients/mtn/mtnPaymentProvider'
import { givenDatabase } from '../givenDatabase'
import { givenPaymentHttpRecord } from './givenPaymentHttp'

export { expectPaymentHttpError as expectMtnProviderError } from './givenPaymentHttp'

export function givenMtnProviderRequest(changes: Partial<ProviderRequest> = {}): ProviderRequest {
    const { id, amount, currency, reference, phoneNumber } = givenPaymentHttpRecord({ amount: 1500 })
    return { paymentId: id, amount, currency, reference, phoneNumber, operator: 'mtn', ...changes }
}

export function givenMtnStoredPayment(changes: Partial<Payment> = {}): Payment {
    const payment = givenPaymentHttpRecord({ operator: 'mtn', amount: 1500 })
    return {
        ...payment,
        amount: BigInt(payment.amount),
        feeAmount: 0n,
        feeApplied: false,
        idempotencyKey: 'fixture-idempotency-key',
        requestDigest: 'fixture-request-digest',
        submissionAttempted: true,
        collateralReserved: false,
        collateralApplied: false,
        ...changes,
    }
}

export function givenMtnPaymentProvider(sandbox = true) {
    const database = givenDatabase()
    const submitPayment = jest.fn<ReturnType<MtnClient['submitPayment']>, Parameters<MtnClient['submitPayment']>>()
    const client = {
        sandbox,
        submitPayment,
        preparePayment: jest.fn(
            async (...parameters: Parameters<MtnClient['preparePayment']>) =>
                () =>
                    submitPayment(...parameters),
        ),
        getPaymentStatus: jest.fn<
            ReturnType<MtnClient['getPaymentStatus']>,
            Parameters<MtnClient['getPaymentStatus']>
        >(),
    }
    const provider = new MtnPaymentProvider(client as unknown as MtnClient, database.database)
    return { provider, client, payment: database.payment }
}

export function givenMtnCanonicalStatus() {
    return {
        status: 'SUCCESSFUL' as const,
        amount: '15.00',
        currency: 'EUR',
        externalId: givenMtnProviderRequest().paymentId,
    }
}

export function givenMtnCallback(body: unknown = { externalId: givenMtnProviderRequest().paymentId }) {
    return Buffer.from(JSON.stringify(body))
}
