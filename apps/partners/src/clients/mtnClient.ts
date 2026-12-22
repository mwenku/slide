import type { PaymentType } from '@slide/core'
import { ConflictError, NotFoundError, ServiceUnavailableError, validateInput } from '@slide/core'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import { OperatorToken, readOperatorJsonResponse, type OperatorTokenDependencies } from '../../utils/operatorToken'
import {
    MtnApiKeyResponseSchema as apiKeyResponseSchema,
    MtnApiUserIdSchema as apiUserIdSchema,
    MtnApiUserRequestSchema as apiUserRequestSchema,
    MtnAuthenticationParamsSchema as authenticationParamsSchema,
    MtnCredentialSchema as credentialSchema,
    MtnCredentialsSchema as credentialsSchema,
    MtnPaymentInputSchema as paymentInputSchema,
    MtnPaymentStatusSchema as paymentStatusSchema,
    MtnPaymentTypeSchema as paymentTypeSchema,
    MtnSandboxParamsSchema as sandboxParamsSchema,
} from '../../zod-schemas'

export type MtnCredentials = {
    userId: string
    credential: string
    subscriptionKey: string
}

export type MtnClientParams = {
    environment: string
    collection?: MtnCredentials
    payout?: MtnCredentials
    provisioningSubscriptionKey?: string
    callbackHost?: string
}

export type MtnPaymentInput = {
    referenceId: string
    externalId: string
    amount: string
    currency: string
    phoneNumber: string
}

export type MtnPaymentStatus = z.infer<typeof paymentStatusSchema>

export class MtnClient {
    private readonly params: MtnClientParams
    private readonly tokens: Partial<Record<PaymentType, OperatorToken>> = {}

    constructor(
        params: MtnClientParams = {
            environment: process.env.MTN_ENVIRONMENT ?? '',
            collection: {
                userId: process.env.MTN_COLLECTION_USER_ID || process.env.MTN_API_USER_ID || '',
                credential: process.env.MTN_COLLECTION_CREDENTIAL || process.env.MTN_API_USER_API_KEY || '',
                subscriptionKey: process.env.MTN_COLLECTION_SUBSCRIPTION_KEY ?? '',
            },
            payout: {
                userId: process.env.MTN_PAYOUT_USER_ID || process.env.MTN_API_USER_ID || '',
                credential: process.env.MTN_PAYOUT_CREDENTIAL || process.env.MTN_API_USER_API_KEY || '',
                subscriptionKey: process.env.MTN_PAYOUT_SUBSCRIPTION_KEY ?? '',
            },
            provisioningSubscriptionKey: process.env.MTN_API_USER_SUBSCRIPTION_KEY || undefined,
            callbackHost: process.env.MTN_CALLBACK_HOST || undefined,
        },
        private readonly dependencies: OperatorTokenDependencies = { fetch, now: Date.now },
    ) {
        this.params = Object.freeze({
            environment: params.environment,
            collection: params.collection && Object.freeze({ ...params.collection }),
            payout: params.payout && Object.freeze({ ...params.payout }),
            provisioningSubscriptionKey: params.provisioningSubscriptionKey,
            callbackHost: params.callbackHost,
        })
    }

    async getAccessToken(type: PaymentType): Promise<string> {
        const params = authenticationParamsSchema.safeParse({ environment: this.params.environment, type })
        if (!params.success) {
            throw new ServiceUnavailableError('mtn authentication is not configured')
        }

        const existingToken = this.tokens[type]
        if (existingToken) {
            return existingToken.getAccessToken()
        }

        const parsedCredentials = credentialsSchema.safeParse(this.params[type])
        if (!parsedCredentials.success) {
            throw new ServiceUnavailableError('mtn authentication is not configured')
        }

        const credentials = parsedCredentials.data
        const { environment } = params.data
        const product = type === 'collection' ? 'collection' : 'disbursement'
        const tokenPath = `/${product}/token${environment === 'sandbox' ? '/' : ''}`
        const token = new OperatorToken(
            'mtn',
            {
                url: `${this.getBaseUrl()}${tokenPath}`,
                headers: {
                    Authorization: `Basic ${Buffer.from(`${credentials.userId}:${credentials.credential}`).toString('base64')}`,
                    'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
                    'X-Target-Environment': this.getTargetEnvironment(),
                },
            },
            this.dependencies,
        )
        this.tokens[type] = token
        return token.getAccessToken()
    }

    invalidateAccessToken(type: PaymentType): void {
        if (!paymentTypeSchema.safeParse(type).success) {
            return
        }
        this.tokens[type]?.invalidateAccessToken()
    }

    async submitPayment(type: PaymentType, input: MtnPaymentInput): Promise<void> {
        const payment = validateInput(paymentInputSchema, input)
        const response = await this.paymentRequest(type, payment.referenceId, 'POST', {
            amount: payment.amount,
            currency: payment.currency,
            externalId: payment.externalId,
            [type === 'collection' ? 'payer' : 'payee']: { partyIdType: 'MSISDN', partyId: payment.phoneNumber },
            payerMessage: payment.externalId,
            payeeNote: payment.externalId,
        })
        await response.body?.cancel().catch(() => undefined)
    }

    async getPaymentStatus(type: PaymentType, referenceId: string): Promise<MtnPaymentStatus> {
        validateInput(apiUserIdSchema, { apiUserId: referenceId })
        const response = await this.paymentRequest(type, referenceId, 'GET')
        try {
            return paymentStatusSchema.parse(await readOperatorJsonResponse(response))
        } catch {
            throw new ServiceUnavailableError('mtn payment status request failed')
        }
    }

    private getBaseUrl() {
        return this.params.environment === 'sandbox'
            ? 'https://sandbox.momodeveloper.mtn.com'
            : 'https://momoapi.momo.africa'
    }

    private getTargetEnvironment() {
        return this.params.environment === 'sandbox' ? 'sandbox' : 'mtnzambia'
    }

    private async paymentRequest(
        type: PaymentType,
        referenceId: string,
        method: 'GET' | 'POST',
        body?: Record<string, unknown>,
    ) {
        const accessToken = await this.getAccessToken(type)
        const product = type === 'collection' ? 'collection' : 'disbursement'
        const operation = type === 'collection' ? 'requesttopay' : 'transfer'
        const path = `/${product}/v1_0/${operation}${method === 'GET' ? `/${referenceId}` : ''}`
        try {
            const response = await this.dependencies.fetch(`${this.getBaseUrl()}${path}`, {
                method,
                headers: {
                    Accept: 'application/json',
                    Authorization: `Bearer ${accessToken}`,
                    'Ocp-Apim-Subscription-Key': this.params[type]!.subscriptionKey,
                    'X-Target-Environment': this.getTargetEnvironment(),
                    ...(method === 'POST' && { 'Content-Type': 'application/json', 'X-Reference-Id': referenceId }),
                },
                ...(body && { body: JSON.stringify(body) }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (response.status !== (method === 'POST' ? 202 : 200)) {
                await response.body?.cancel().catch(() => undefined)
                if (method === 'GET' && response.status === 404) {
                    throw new NotFoundError()
                }
                if (method === 'POST' && response.status === 409) {
                    throw new ConflictError('MTN payment reference already exists')
                }
                throw new Error()
            }
            return response
        } catch (error) {
            if (error instanceof NotFoundError || error instanceof ConflictError) {
                throw error
            }
            throw new ServiceUnavailableError(
                method === 'POST' ? 'mtn payment request failed' : 'mtn payment status request failed',
            )
        }
    }

    async createSandboxApiUser(type: PaymentType, apiUserId: string = randomUUID()) {
        const subscriptionKey = this.getSandboxSubscriptionKey(type)
        validateInput(apiUserIdSchema, { apiUserId })
        const body = validateInput(apiUserRequestSchema, { providerCallbackHost: this.params.callbackHost })
        const response = await this.requestSandbox(subscriptionKey, '/v1_0/apiuser', apiUserId, body)
        await response.body?.cancel().catch(() => undefined)
        return { apiUserId }
    }

    async createSandboxApiKey(type: PaymentType, apiUserId: string): Promise<string> {
        const subscriptionKey = this.getSandboxSubscriptionKey(type)
        validateInput(apiUserIdSchema, { apiUserId })
        const response = await this.requestSandbox(subscriptionKey, `/v1_0/apiuser/${apiUserId}/apikey`)
        try {
            const body = apiKeyResponseSchema.parse(await readOperatorJsonResponse(response))
            return body.apiKey
        } catch {
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }

    private getSandboxSubscriptionKey(type: PaymentType) {
        if (!sandboxParamsSchema.safeParse({ environment: this.params.environment, type }).success) {
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        return this.params.provisioningSubscriptionKey ?? this.params[type]?.subscriptionKey ?? ''
    }

    private async requestSandbox(
        subscriptionKey: string,
        path: string,
        referenceId?: string,
        body?: { providerCallbackHost?: string },
    ) {
        if (!credentialSchema.safeParse(subscriptionKey).success) {
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        try {
            const response = await this.dependencies.fetch(`https://sandbox.momodeveloper.mtn.com${path}`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Ocp-Apim-Subscription-Key': subscriptionKey,
                    ...(referenceId && { 'X-Reference-Id': referenceId }),
                    ...(body && { 'Content-Type': 'application/json' }),
                },
                ...(body && { body: JSON.stringify(body) }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (response.status !== 201) {
                await response.body?.cancel().catch(() => undefined)
                if (response.status === 409) {
                    throw new ConflictError('MTN sandbox resource already exists')
                }
                throw new Error()
            }
            return response
        } catch (error) {
            if (error instanceof ConflictError) {
                throw error
            }
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }
}
