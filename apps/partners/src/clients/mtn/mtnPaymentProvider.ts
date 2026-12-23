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
import { MtnApiUserIdSchema, MtnProviderCallbackSchema } from '../../../zod-schemas'
import type { Database } from '../../database'
import type { MtnClient, MtnPaymentStatus } from './mtnClient'
import { fromMtnAmount, toMtnAmount } from './mtnMoney'

export class MtnPaymentProvider implements PaymentProvider {
    constructor(
        private readonly client: MtnClient,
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
            throw new ValidationError({ body: ['Invalid MTN callback'] })
        }
        const reference = validateInput(MtnProviderCallbackSchema, callback).externalId
        const payment = await this.getPayment(reference, expectedType)
        const status = await this.client.getPaymentStatus(payment.type, payment.id)
        return {
            paymentId: payment.id,
            operator: 'mtn',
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
        if (request.operator !== 'mtn') {
            throw new ConflictError('mtn payment operator does not match')
        }
        const submit = await this.client.preparePayment(type, {
            referenceId: request.paymentId,
            externalId: request.paymentId,
            amount: toMtnAmount(request.amount),
            currency: this.sandbox ? 'EUR' : 'ZMW',
            phoneNumber: request.phoneNumber.replace(/^\+/, ''),
        })
        return async () => {
            try {
                await submit()
            } catch (error) {
                if (!(error instanceof ConflictError)) {
                    throw error
                }
                return this.getStatus(request.paymentId, type)
            }
            return { reference: request.paymentId, status: 'pending' }
        }
    }

    private async getPayment(reference: string, type?: PaymentType): Promise<Payment> {
        validateInput(MtnApiUserIdSchema, { apiUserId: reference })
        const payment = await this.database.payment.findFirst({
            where: { id: reference, operator: 'mtn', ...(type && { type }) },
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
            throw new ServiceUnavailableError('mtn payment does not match environment')
        }
        return payment
    }

    private getResult(payment: Payment, response: MtnPaymentStatus): ProviderResult {
        const terminal = response.status !== 'PENDING'
        if (
            ((terminal || response.externalId !== undefined) && response.externalId !== payment.id) ||
            ((terminal || response.currency !== undefined) && response.currency !== (this.sandbox ? 'EUR' : 'ZMW')) ||
            ((terminal || response.amount !== undefined) &&
                (response.amount === undefined || fromMtnAmount(response.amount) !== Number(payment.amount)))
        ) {
            throw new ConflictError('mtn payment status does not match payment')
        }
        return {
            reference: payment.id,
            status:
                response.status === 'SUCCESSFUL' ? 'successful' : response.status === 'FAILED' ? 'failed' : 'pending',
        }
    }
}
