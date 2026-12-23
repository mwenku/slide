import type { Payment } from '@prisma/client'
import type { PaymentProvider, PaymentType, ProviderNotification, ProviderRequest, ProviderResult } from '@slide/core'
import {
    ConflictError,
    NotFoundError,
    ProviderRequestSchema,
    ServiceUnavailableError,
    ValidationError,
    validateInput,
} from '@slide/core'
import { Buffer } from 'node:buffer'
import type { Database } from '../../database'
import type { AirtelClient, AirtelPaymentStatus } from './airtelClient'
import { toAirtelAmount } from './airtelMoney'
import { AirtelCallbackSchema, AirtelPaymentIdSchema, AirtelPaymentTypeSchema } from './airtelSchemas'

export class AirtelPaymentProvider implements PaymentProvider {
    readonly pollIntervalMs = 180000

    constructor(
        private readonly client: AirtelClient,
        private readonly database: Database,
    ) {}

    get sandbox(): boolean {
        return this.client.sandbox
    }

    collect(request: ProviderRequest): Promise<ProviderResult> {
        return this.submit('collection', request)
    }

    payout(request: ProviderRequest): Promise<ProviderResult> {
        return this.submit('payout', request)
    }

    async getStatus(reference: string, type?: PaymentType): Promise<ProviderResult> {
        const payment = await this.getPayment(reference, type)
        const status = await this.client.getPaymentStatus(payment.type, payment.id)
        return this.getResult(payment, status)
    }

    async parseNotification(
        body: Uint8Array,
        _headers: Record<string, string | string[] | undefined>,
        expectedType?: PaymentType,
    ): Promise<ProviderNotification> {
        let callback: unknown
        try {
            callback = JSON.parse(Buffer.from(body).toString('utf8'))
        } catch {
            throw new ValidationError({ body: ['Invalid Airtel callback'] })
        }
        const reference = validateInput(AirtelCallbackSchema, callback).transaction.id
        const payment = await this.getPayment(reference, expectedType)
        const status = await this.client.getPaymentStatus(payment.type, payment.id)
        return {
            paymentId: payment.id,
            operator: 'airtel',
            ...this.getResult(payment, status),
            amount: Number(payment.amount),
            currency: 'ZMW',
        }
    }

    private async submit(type: PaymentType, input: ProviderRequest): Promise<ProviderResult> {
        const submit = await this.prepareSubmission(input, type)
        return submit()
    }

    async prepareSubmission(input: ProviderRequest, type: PaymentType): Promise<() => Promise<ProviderResult>> {
        const request = validateInput(ProviderRequestSchema, input)
        if (request.operator !== 'airtel') {
            throw new ConflictError('airtel payment operator does not match')
        }
        toAirtelAmount(request.amount)
        const submit = await this.client.preparePayment(type, {
            paymentId: request.paymentId,
            reference: request.reference,
            amount: request.amount,
            phoneNumber: request.phoneNumber,
        })
        return async () => {
            await submit()
            return { reference: request.paymentId, status: 'pending' }
        }
    }

    private async getPayment(reference: string, type?: PaymentType): Promise<Payment> {
        validateInput(AirtelPaymentIdSchema, reference)
        if (type !== undefined) {
            validateInput(AirtelPaymentTypeSchema, type)
        }
        const payment = await this.database.payment.findFirst({
            where: { id: reference, operator: 'airtel', ...(type && { type }) },
        })
        if (!payment) {
            throw new NotFoundError()
        }
        if (
            payment.sandbox !== this.sandbox ||
            payment.currency !== 'ZMW' ||
            payment.amount <= 0n ||
            payment.amount > BigInt(Number.MAX_SAFE_INTEGER) ||
            (payment.providerReference && payment.providerReference !== payment.id)
        ) {
            throw new ServiceUnavailableError('airtel payment does not match environment')
        }
        toAirtelAmount(Number(payment.amount))
        return payment
    }

    private getResult(payment: Payment, response: AirtelPaymentStatus): ProviderResult {
        if (response.id !== payment.id) {
            throw new ConflictError('airtel payment status does not match payment')
        }
        return {
            reference: payment.id,
            status:
                response.status === 'TS'
                    ? 'successful'
                    : response.status === 'TF' || response.status === 'TE'
                      ? 'failed'
                      : response.status === 'TA'
                        ? 'unknown'
                        : 'pending',
        }
    }
}
