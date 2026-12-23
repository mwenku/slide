import type { PaymentType } from '@slide/core'
import { ConflictError, NotFoundError, ServiceUnavailableError, validateInput } from '@slide/core'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import { OperatorToken, readOperatorJsonResponse, type OperatorTokenDependencies } from '../../../utils/operatorToken'
import {
    MtnApiKeyResponseSchema as apiKeyResponseSchema,
    MtnApiUserIdSchema as apiUserIdSchema,
    MtnApiUserRequestSchema as apiUserRequestSchema,
    MtnAuthenticationParamsSchema as authenticationParamsSchema,
    MtnBasicUserInfoSchema as basicUserInfoSchema,
    MtnCallbackUrlSchema as callbackUrlSchema,
    MtnCredentialSchema as credentialSchema,
    MtnCredentialsSchema as credentialsSchema,
    MtnPaymentInputSchema as paymentInputSchema,
    MtnPaymentStatusSchema as paymentStatusSchema,
    MtnPaymentTypeSchema as paymentTypeSchema,
    MtnSandboxParamsSchema as sandboxParamsSchema,
    MtnUserInfoParamsSchema as userInfoParamsSchema,
} from '../../../zod-schemas'
import { logger } from '../../logger'

export type MtnCredentials = {
    userId: string
    credential: string
    subscriptionKey: string
}

export type MtnClientParams = {
    environment: string
    collection?: MtnCredentials
    payout?: MtnCredentials
    callbackHost?: string
    callbackUrl?: string
}

export type MtnPaymentInput = {
    referenceId: string
    externalId: string
    amount: string
    currency: string
    phoneNumber: string
}

export type MtnPaymentStatus = z.infer<typeof paymentStatusSchema>
export type MtnBasicUserInfo = z.infer<typeof basicUserInfoSchema>

function getMtnEnvironmentParams(): MtnClientParams {
    const serviceUrl = callbackUrlSchema.safeParse(process.env.PARTNER_SERVICE_LIVE_URL)
    const callbackUrl =
        process.env.MTN_CALLBACK_URL ||
        (serviceUrl.success
            ? new URL('/v1/webhooks/mtn', serviceUrl.data).href
            : process.env.PARTNER_SERVICE_LIVE_URL || undefined)
    const parsedCallbackUrl = callbackUrlSchema.safeParse(callbackUrl)
    const credentials = {
        userId: process.env.MTN_API_USER_ID ?? '',
        credential: process.env.MTN_API_USER_API_KEY ?? '',
    }
    return {
        environment: process.env.MTN_ENVIRONMENT ?? '',
        collection: { ...credentials, subscriptionKey: process.env.MTN_API_COLLECTIONS_SUBSCRIPTION_KEY ?? '' },
        payout: { ...credentials, subscriptionKey: process.env.MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY ?? '' },
        callbackHost:
            process.env.MTN_CALLBACK_HOST ||
            (parsedCallbackUrl.success ? new URL(parsedCallbackUrl.data).hostname : undefined),
        callbackUrl,
    }
}

export class MtnClient {
    private readonly params: MtnClientParams
    private readonly tokens: Partial<Record<PaymentType, OperatorToken>> = {}

    constructor(
        params: MtnClientParams = getMtnEnvironmentParams(),
        private readonly dependencies: OperatorTokenDependencies = { fetch, now: Date.now },
    ) {
        this.params = Object.freeze({
            environment: params.environment,
            collection: params.collection && Object.freeze({ ...params.collection }),
            payout: params.payout && Object.freeze({ ...params.payout }),
            callbackHost: params.callbackHost,
            callbackUrl: params.callbackUrl,
        })
    }

    get sandbox(): boolean {
        return this.params.environment === 'sandbox'
    }

    isConfigured(type?: PaymentType): boolean {
        if (!this.isCallbackConfigured()) {
            return false
        }
        const paymentTypes: PaymentType[] = type ? [type] : ['collection', 'payout']
        return paymentTypes.every(
            (paymentType) =>
                authenticationParamsSchema.safeParse({ environment: this.params.environment, type: paymentType })
                    .success && credentialsSchema.safeParse(this.params[paymentType]).success,
        )
    }

    async getAccessToken(type: PaymentType): Promise<string> {
        const params = authenticationParamsSchema.safeParse({ environment: this.params.environment, type })
        if (!params.success) {
            logger.warn({ message: 'MTN authentication configuration rejected', operator: 'mtn' })
            throw new ServiceUnavailableError('mtn authentication is not configured')
        }

        const existingToken = this.tokens[type]
        if (existingToken) {
            logger.debug({ message: 'Using existing MTN token client', operator: 'mtn', type })
            return existingToken.getAccessToken()
        }

        const parsedCredentials = credentialsSchema.safeParse(this.params[type])
        if (!parsedCredentials.success) {
            logger.warn({ message: 'MTN authentication credentials rejected', operator: 'mtn', type })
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
            logger.warn({ message: 'MTN token invalidation type rejected', operator: 'mtn' })
            return
        }
        logger.log({ message: 'Invalidating MTN product token', operator: 'mtn', type })
        this.tokens[type]?.invalidateAccessToken()
    }

    async submitPayment(type: PaymentType, input: MtnPaymentInput): Promise<void> {
        const submit = await this.preparePayment(type, input)
        await submit()
    }

    async preparePayment(type: PaymentType, input: MtnPaymentInput): Promise<() => Promise<void>> {
        const payment = validateInput(paymentInputSchema, input)
        if (payment.currency !== (this.sandbox ? 'EUR' : 'ZMW')) {
            throw new ServiceUnavailableError('mtn payment currency does not match environment')
        }
        if (!this.isCallbackConfigured()) {
            throw new ServiceUnavailableError('mtn callback URL is not configured')
        }
        const body = {
            amount: payment.amount,
            currency: payment.currency,
            externalId: payment.externalId,
            [type === 'collection' ? 'payer' : 'payee']: { partyIdType: 'MSISDN', partyId: payment.phoneNumber },
            payerMessage: payment.externalId,
            payeeNote: payment.externalId,
        }
        const headers = await this.getRequestHeaders(type)
        return async () => {
            const response = await this.paymentRequest(type, payment.referenceId, 'POST', body, headers)
            await response.body?.cancel().catch(() => undefined)
            logger.log({ message: 'MTN payment submitted', operator: 'mtn', type, referenceId: payment.referenceId })
        }
    }

    async getPaymentStatus(type: PaymentType, referenceId: string): Promise<MtnPaymentStatus> {
        validateInput(apiUserIdSchema, { apiUserId: referenceId })
        const response = await this.paymentRequest(type, referenceId, 'GET')
        try {
            const paymentStatus = paymentStatusSchema.parse(await readOperatorJsonResponse(response))
            logger.debug({
                message: 'MTN payment status received',
                operator: 'mtn',
                type,
                referenceId,
                status: paymentStatus.status,
            })
            return paymentStatus
        } catch {
            logger.warn({ message: 'MTN payment status response rejected', operator: 'mtn', type, referenceId })
            throw new ServiceUnavailableError('mtn payment status request failed')
        }
    }

    async getBasicUserInfo(phoneNumber: string): Promise<MtnBasicUserInfo> {
        const input = validateInput(userInfoParamsSchema, { phoneNumber })
        const headers = await this.getRequestHeaders('collection')
        try {
            const response = await this.dependencies.fetch(
                `${this.getBaseUrl()}/collection/v1_0/accountholder/MSISDN/${input.phoneNumber}/basicuserinfo`,
                {
                    method: 'GET',
                    headers,
                    redirect: 'error',
                    cache: 'no-store',
                    signal: AbortSignal.timeout(10000),
                },
            )
            if (response.status !== 200) {
                await response.body?.cancel().catch(() => undefined)
                if (response.status === 404) {
                    throw new NotFoundError()
                }
                throw new Error()
            }
            return basicUserInfoSchema.parse(await readOperatorJsonResponse(response))
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw error
            }
            logger.warn({ message: 'MTN user information request failed', operator: 'mtn' })
            throw new ServiceUnavailableError('mtn user information request failed')
        }
    }

    private getBaseUrl() {
        return this.params.environment === 'sandbox'
            ? 'https://sandbox.momodeveloper.mtn.com'
            : 'https://momoapi.momo.africa'
    }

    private isCallbackConfigured(): boolean {
        if (this.params.callbackUrl === undefined) {
            return true
        }
        if (!callbackUrlSchema.safeParse(this.params.callbackUrl).success) {
            return false
        }
        return (
            !this.params.callbackHost ||
            new URL(this.params.callbackUrl).hostname.toLowerCase() === this.params.callbackHost.toLowerCase()
        )
    }

    private getTargetEnvironment() {
        return this.params.environment === 'sandbox' ? 'sandbox' : 'mtnzambia'
    }

    private async getRequestHeaders(type: PaymentType) {
        const accessToken = await this.getAccessToken(type)
        return {
            Accept: 'application/json',
            Authorization: `Bearer ${accessToken}`,
            'Ocp-Apim-Subscription-Key': this.params[type]!.subscriptionKey,
            'X-Target-Environment': this.getTargetEnvironment(),
        }
    }

    private async paymentRequest(
        type: PaymentType,
        referenceId: string,
        method: 'GET' | 'POST',
        body?: Record<string, unknown>,
        preparedHeaders?: Record<string, string>,
    ) {
        const headers = preparedHeaders ?? (await this.getRequestHeaders(type))
        const product = type === 'collection' ? 'collection' : 'disbursement'
        const operation = type === 'collection' ? 'requesttopay' : 'transfer'
        const path = `/${product}/v1_0/${operation}${method === 'GET' ? `/${referenceId}` : ''}`
        let responseRejected = false
        try {
            if (method === 'POST') {
                logger.log({ message: 'Submitting MTN payment', operator: 'mtn', type, referenceId })
            } else {
                logger.log({ message: 'Reading MTN payment status', operator: 'mtn', type, referenceId })
            }
            const response = await this.dependencies.fetch(`${this.getBaseUrl()}${path}`, {
                method,
                headers: {
                    ...headers,
                    ...(method === 'POST' && { 'Content-Type': 'application/json', 'X-Reference-Id': referenceId }),
                    ...(method === 'POST' && this.params.callbackUrl && { 'X-Callback-Url': this.params.callbackUrl }),
                },
                ...(body && { body: JSON.stringify(body) }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (response.status !== (method === 'POST' ? 202 : 200)) {
                await response.body?.cancel().catch(() => undefined)
                if (method === 'GET' && response.status === 404) {
                    logger.warn({ message: 'MTN payment not found', operator: 'mtn', type, referenceId, status: 404 })
                    throw new NotFoundError()
                }
                if (method === 'POST' && response.status === 409) {
                    logger.warn({
                        message: 'MTN payment reference conflict',
                        operator: 'mtn',
                        type,
                        referenceId,
                        status: 409,
                    })
                    throw new ConflictError('MTN payment reference already exists')
                }
                responseRejected = true
                logger.warn({
                    message: 'MTN payment HTTP response rejected',
                    operator: 'mtn',
                    type,
                    referenceId,
                    status: response.status,
                })
                throw new Error()
            }
            return response
        } catch (error) {
            if (error instanceof NotFoundError || error instanceof ConflictError) {
                throw error
            }
            if (!responseRejected) {
                logger.error({
                    message: method === 'POST' ? 'MTN payment submission failed' : 'MTN payment status request failed',
                    operator: 'mtn',
                    type,
                    referenceId,
                })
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
        logger.log({ message: 'Creating MTN sandbox API user', operator: 'mtn', type })
        const response = await this.requestSandbox(subscriptionKey, '/v1_0/apiuser', apiUserId, body)
        await response.body?.cancel().catch(() => undefined)
        logger.log({ message: 'MTN sandbox API user created', operator: 'mtn', type })
        return { apiUserId }
    }

    async createSandboxApiKey(type: PaymentType, apiUserId: string): Promise<string> {
        const subscriptionKey = this.getSandboxSubscriptionKey(type)
        validateInput(apiUserIdSchema, { apiUserId })
        logger.log({ message: 'Creating MTN sandbox API key', operator: 'mtn', type })
        const response = await this.requestSandbox(subscriptionKey, `/v1_0/apiuser/${apiUserId}/apikey`)
        try {
            const body = apiKeyResponseSchema.parse(await readOperatorJsonResponse(response))
            logger.log({ message: 'MTN sandbox API key created', operator: 'mtn', type })
            return body.apiKey
        } catch {
            logger.warn({ message: 'MTN sandbox API key response rejected', operator: 'mtn', type })
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }

    private getSandboxSubscriptionKey(type: PaymentType) {
        if (!sandboxParamsSchema.safeParse({ environment: this.params.environment, type }).success) {
            logger.warn({ message: 'MTN sandbox provisioning configuration rejected', operator: 'mtn' })
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        return this.params[type]?.subscriptionKey ?? ''
    }

    private async requestSandbox(
        subscriptionKey: string,
        path: string,
        referenceId?: string,
        body?: { providerCallbackHost?: string },
    ) {
        if (!credentialSchema.safeParse(subscriptionKey).success) {
            logger.warn({ message: 'MTN sandbox subscription key configuration rejected', operator: 'mtn' })
            throw new ServiceUnavailableError('mtn sandbox provisioning is not configured')
        }
        let responseRejected = false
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
                    logger.warn({ message: 'MTN sandbox resource conflict', operator: 'mtn', status: 409 })
                    throw new ConflictError('MTN sandbox resource already exists')
                }
                responseRejected = true
                logger.warn({
                    message: 'MTN sandbox provisioning HTTP response rejected',
                    operator: 'mtn',
                    status: response.status,
                })
                throw new Error()
            }
            return response
        } catch (error) {
            if (error instanceof ConflictError) {
                throw error
            }
            if (!responseRejected) {
                logger.error({ message: 'MTN sandbox provisioning request failed', operator: 'mtn' })
            }
            throw new ServiceUnavailableError('mtn sandbox provisioning failed')
        }
    }
}
