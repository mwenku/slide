import type { Payment } from '@prisma/client'
import type { ProviderRequest } from '@slide/core'
import type { AirtelClient, AirtelPaymentStatus } from '../../../src/clients/airtel/airtelClient'
import { AirtelPaymentProvider } from '../../../src/clients/airtel/airtelPaymentProvider'
import { givenDatabase } from '../givenDatabase'
import { givenPaymentHttpRecord } from './givenPaymentHttp'

export { expectPaymentHttpError as expectAirtelProviderError } from './givenPaymentHttp'

export function givenAirtelProviderRequest(changes: Partial<ProviderRequest> = {}): ProviderRequest {
    const { id, amount, currency, reference, phoneNumber } = givenPaymentHttpRecord({ amount: 1500 })
    return { paymentId: id, amount, currency, reference, phoneNumber, operator: 'airtel', ...changes }
}

export function givenAirtelStoredPayment(changes: Partial<Payment> = {}): Payment {
    const payment = givenPaymentHttpRecord({ operator: 'airtel', amount: 1500 })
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

export function givenAirtelPaymentProvider(sandbox = true) {
    const database = givenDatabase()
    const submitPayment = jest.fn<
        ReturnType<AirtelClient['submitPayment']>,
        Parameters<AirtelClient['submitPayment']>
    >()
    const client = {
        sandbox,
        submitPayment,
        preparePayment: jest.fn(
            async (...parameters: Parameters<AirtelClient['preparePayment']>) =>
                () =>
                    submitPayment(...parameters),
        ),
        getPaymentStatus: jest.fn<
            ReturnType<AirtelClient['getPaymentStatus']>,
            Parameters<AirtelClient['getPaymentStatus']>
        >(),
    }
    const provider = new AirtelPaymentProvider(client as unknown as AirtelClient, database.database)
    return { provider, client, payment: database.payment }
}

export function givenAirtelCanonicalStatus(changes: Partial<AirtelPaymentStatus> = {}): AirtelPaymentStatus {
    return { id: givenAirtelProviderRequest().paymentId, status: 'TS', ...changes }
}

export function givenAirtelCallback(body: unknown = { transaction: { id: givenAirtelProviderRequest().paymentId } }) {
    return Buffer.from(JSON.stringify(body))
}
