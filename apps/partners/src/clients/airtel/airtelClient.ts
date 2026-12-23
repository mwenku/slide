import type { PaymentType } from '@slide/core'
import { ConflictError, NotFoundError, ServiceUnavailableError, validateInput } from '@slide/core'
import type { z } from 'zod'
import { OperatorToken, readOperatorJsonResponse, type OperatorTokenDependencies } from '../../../utils/operatorToken'
import {
    AirtelAuthenticationParamsSchema as authenticationParamsSchema,
    AirtelCredentialSchema as credentialSchema,
    AirtelTokenRequestSchema as tokenRequestSchema,
} from '../../../zod-schemas'
import { logger } from '../../logger'
import { airtelPublicKey, encryptAirtelPin, signAirtelRequest } from './airtelEncryption'
import { toAirtelAmount } from './airtelMoney'
import {
    AirtelBaseUrlSchema,
    AirtelClientSettingsSchema,
    AirtelEncryptionKeysSchema,
    AirtelPaymentIdSchema,
    AirtelPaymentInputSchema,
    AirtelPaymentStatusSchema,
    AirtelPaymentTypeSchema,
    AirtelSubmissionResponseSchema,
    AirtelUrlSchema,
    AirtelUserInfoInputSchema,
    AirtelUserInfoResponseSchema,
} from './airtelSchemas'

export type AirtelClientParams = {
    tokenUrl?: string
    clientId: string
    clientSecret: string
    environment?: string
    baseUrl?: string
    pin?: string
    pinPublicKey?: string
    payoutWalletType?: string
    payoutTransactionType?: string
    signRequests?: boolean
}

export type AirtelPaymentInput = z.infer<typeof AirtelPaymentInputSchema>
export type AirtelPaymentStatus = z.infer<typeof AirtelPaymentStatusSchema>['data']['transaction']

export class AirtelClient {
    private token?: OperatorToken
    private readonly params: AirtelClientParams

    constructor(
        params: AirtelClientParams = {
            tokenUrl: process.env.AIRTEL_TOKEN_URL || undefined,
            clientId: process.env.AIRTEL_CLIENT_ID ?? '',
            clientSecret: process.env.AIRTEL_CLIENT_SECRET ?? '',
            environment: process.env.AIRTEL_ENVIRONMENT,
            baseUrl: process.env.AIRTEL_BASE_URL || undefined,
            pin: process.env.AIRTEL_PIN || undefined,
            pinPublicKey: process.env.AIRTEL_PIN_PUBLIC_KEY || undefined,
            payoutWalletType: process.env.AIRTEL_PAYOUT_WALLET_TYPE || undefined,
            payoutTransactionType: process.env.AIRTEL_PAYOUT_TRANSACTION_TYPE || undefined,
            signRequests: process.env.AIRTEL_SIGN_REQUESTS === 'true',
        },
        private readonly dependencies: OperatorTokenDependencies = { fetch, now: Date.now },
    ) {
        this.params = Object.freeze({ ...params })
    }

    get sandbox(): boolean {
        return this.params.environment === 'sandbox'
    }

    isConfigured(type?: PaymentType): boolean {
        if (
            !AirtelClientSettingsSchema.safeParse(this.params).success ||
            !['sandbox', 'production'].includes(this.params.environment ?? '') ||
            !AirtelBaseUrlSchema.safeParse(this.getBaseUrl()).success ||
            (this.params.tokenUrl !== undefined && !AirtelUrlSchema.safeParse(this.params.tokenUrl).success) ||
            (type !== undefined && !AirtelPaymentTypeSchema.safeParse(type).success)
        ) {
            return false
        }
        if (type === 'collection') {
            return true
        }
        if (!/^\d{4}$/.test(this.params.pin ?? '') || !this.params.pinPublicKey) {
            return false
        }
        if (
            !credentialSchema.safeParse(this.params.payoutWalletType).success ||
            !credentialSchema.safeParse(this.params.payoutTransactionType).success
        ) {
            return false
        }
        try {
            airtelPublicKey(this.params.pinPublicKey)
            return true
        } catch {
            return false
        }
    }

    async getAccessToken() {
        const settings = AirtelClientSettingsSchema.safeParse(this.params)
        const params = settings.success
            ? authenticationParamsSchema.safeParse({
                  tokenUrl: this.params.tokenUrl ?? `${this.getBaseUrl()}/auth/oauth2/token`,
                  clientId: this.params.clientId,
                  clientSecret: this.params.clientSecret,
              })
            : undefined
        if (!params?.success) {
            logger.warn({ message: 'Airtel authentication configuration rejected', operator: 'airtel' })
            throw new ServiceUnavailableError('airtel authentication is not configured')
        }
        const { tokenUrl, clientId, clientSecret } = params.data
        const request = tokenRequestSchema.safeParse({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'client_credentials',
        })
        if (!request.success) {
            logger.warn({ message: 'Airtel token request configuration rejected', operator: 'airtel' })
            throw new ServiceUnavailableError('airtel authentication is not configured')
        }
        this.token ??= new OperatorToken(
            'airtel',
            {
                url: tokenUrl,
                headers: {
                    'Content-Type': 'application/json',
                    ...(this.params.environment && { Accept: '*/*', 'X-Country': 'ZM', 'X-Currency': 'ZMW' }),
                },
                body: JSON.stringify(request.data),
            },
            this.dependencies,
        )
        return this.token.getAccessToken()
    }

    invalidateAccessToken() {
        this.token?.invalidateAccessToken()
    }

    async submitPayment(type: PaymentType, input: AirtelPaymentInput): Promise<void> {
        const submit = await this.preparePayment(type, input)
        await submit()
    }

    async preparePayment(type: PaymentType, input: AirtelPaymentInput): Promise<() => Promise<void>> {
        const payment = validateInput(AirtelPaymentInputSchema, input)
        if (!this.isConfigured(type)) {
            throw new ServiceUnavailableError(`airtel ${type} provider is not configured`)
        }
        const amount = toAirtelAmount(payment.amount)
        const msisdn = payment.phoneNumber.slice(4)
        try {
            const body = JSON.stringify(
                type === 'collection'
                    ? {
                          reference: payment.reference,
                          subscriber: { country: 'ZM', currency: 'ZMW', msisdn },
                          transaction: { amount, country: 'ZM', currency: 'ZMW', id: payment.paymentId },
                      }
                    : {
                          payee: { msisdn, wallet_type: this.params.payoutWalletType },
                          reference: payment.reference,
                          pin: encryptAirtelPin(this.params.pin!, this.params.pinPublicKey!),
                          transaction: { amount, id: payment.paymentId, type: this.params.payoutTransactionType },
                      },
            )
            const path = type === 'collection' ? '/merchant/v1/payments/' : '/standard/v3/disbursements'
            const headers = await this.paymentHeaders(path, 'POST', body)
            return async () => {
                try {
                    const response = AirtelSubmissionResponseSchema.parse(
                        await this.request(path, 'POST', headers, body),
                    )
                    if (response.data.transaction.id !== payment.paymentId) {
                        throw new Error()
                    }
                } catch {
                    throw this.submissionError(type)
                }
            }
        } catch {
            throw this.submissionError(type)
        }
    }

    async getPaymentStatus(type: PaymentType, paymentId: string): Promise<AirtelPaymentStatus> {
        validateInput(AirtelPaymentIdSchema, paymentId)
        validateInput(AirtelPaymentTypeSchema, type)
        if (!this.isConfigured('collection')) {
            throw new ServiceUnavailableError('airtel payment status is not configured')
        }
        const path = type === 'collection' ? '/standard/v1/payments' : '/standard/v3/disbursements'
        try {
            const response = AirtelPaymentStatusSchema.parse(await this.paymentRequest(`${path}/${paymentId}`, 'GET'))
            if (response.data.transaction.id !== paymentId) {
                throw new ConflictError('airtel payment status does not match payment')
            }
            return response.data.transaction
        } catch (error) {
            if (error instanceof ConflictError) {
                throw error
            }
            logger.warn({ message: 'Airtel payment status response rejected', operator: 'airtel', type })
            throw new ServiceUnavailableError('airtel payment status request failed')
        }
    }

    async getBasicUserInfo(phoneNumber: string) {
        const msisdn = validateInput(AirtelUserInfoInputSchema, phoneNumber).slice(3)
        if (!this.isConfigured('collection')) {
            throw new ServiceUnavailableError('airtel user information is not configured')
        }
        try {
            const response = AirtelUserInfoResponseSchema.parse(
                await this.paymentRequest(`/standard/v1/users/${msisdn}`, 'GET'),
            )
            const data = response.data
            if (![msisdn, `260${msisdn}`, `+260${msisdn}`].includes(data.msisdn)) {
                throw new Error()
            }
            return {
                ...(data.first_name !== undefined && { given_name: data.first_name }),
                ...(data.last_name !== undefined && { family_name: data.last_name }),
                ...(data.registration?.status !== undefined && { status: data.registration.status }),
                ...(data.grade !== undefined && { grade: data.grade }),
                ...(data.is_barred !== undefined && { is_barred: data.is_barred }),
                ...(data.is_pin_set !== undefined && { is_pin_set: data.is_pin_set }),
            }
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw error
            }
            logger.warn({ message: 'Airtel user information response rejected', operator: 'airtel' })
            throw new ServiceUnavailableError('airtel user information request failed')
        }
    }

    private getBaseUrl(): string {
        if (this.params.baseUrl !== undefined) {
            return this.params.baseUrl.replace(/\/$/, '')
        }
        if (this.params.environment === 'sandbox') {
            return 'https://openapiuat.airtel.co.zm'
        }
        return this.params.environment === 'production' ? 'https://openapi.airtel.co.zm' : ''
    }

    private async paymentRequest(path: string, method: 'GET' | 'POST', body?: string) {
        const headers = await this.paymentHeaders(path, method, body)
        return this.request(path, method, headers, body)
    }

    private submissionError(type: PaymentType) {
        logger.warn({ message: 'Airtel payment submission rejected', operator: 'airtel', type })
        return new ServiceUnavailableError('airtel payment request failed')
    }

    private async paymentHeaders(path: string, method: 'GET' | 'POST', body?: string) {
        const accessToken = await this.getAccessToken()
        const headers = {
            Authorization: `Bearer ${accessToken}`,
            Accept: '*/*',
            'X-Country': 'ZM',
            'X-Currency': 'ZMW',
        }
        let signingHeaders = {}
        if (method === 'POST' && path === '/standard/v3/disbursements' && body && this.params.signRequests) {
            const encryptionKeys = AirtelEncryptionKeysSchema.parse(
                await this.request('/v1/rsa/encryption-keys', 'GET', headers),
            )
            const expiresAt = Date.parse(encryptionKeys.data.valid_upto)
            if (!Number.isFinite(expiresAt) || expiresAt <= this.dependencies.now()) {
                throw new Error()
            }
            signingHeaders = signAirtelRequest(body, encryptionKeys.data.key)
        }
        return { ...headers, ...signingHeaders }
    }

    private async request(path: string, method: 'GET' | 'POST', headers: Record<string, string>, body?: string) {
        const response = await this.dependencies.fetch(`${this.getBaseUrl()}${path}`, {
            method,
            headers: { ...headers, ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
            ...(body !== undefined && { body }),
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(10000),
        })
        if (response.status !== 200) {
            await response.body?.cancel().catch(() => undefined)
            if (response.status === 404) {
                throw new NotFoundError()
            }
            if (response.status === 401) {
                this.invalidateAccessToken()
            }
            throw new Error()
        }
        return readOperatorJsonResponse(response)
    }
}
