import type { Operator } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { ZodError } from 'zod'
import { logger } from '../src/logger'
import {
    OperatorTokenRequestSchema as tokenRequestSchema,
    OperatorTokenResponseSchema as tokenResponseSchema,
} from '../zod-schemas'

export type OperatorTokenRequest = {
    url: string
    headers: Record<string, string>
    body?: string
}

export type OperatorTokenDependencies = {
    fetch: typeof fetch
    now: () => number
}

export async function readOperatorJsonResponse(response: Response) {
    if (!response.body) {
        throw new Error()
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    try {
        while (true) {
            const chunk = await reader.read()
            if (chunk.done) {
                break
            }
            length += chunk.value.byteLength
            if (length > 65536) {
                throw new Error()
            }
            chunks.push(chunk.value)
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
    } catch (error) {
        await reader.cancel().catch(() => undefined)
        throw error
    } finally {
        reader.releaseLock()
    }
}

export class OperatorToken {
    private cachedToken?: { accessToken: string; expiresAt: number }
    private pendingToken?: Promise<string>
    private generation = 0

    constructor(
        private readonly operator: Operator,
        private readonly request: OperatorTokenRequest,
        private readonly dependencies: OperatorTokenDependencies = { fetch, now: Date.now },
    ) {}

    getAccessToken(): Promise<string> {
        if (this.cachedToken && this.dependencies.now() < this.cachedToken.expiresAt) {
            logger.debug({ message: 'Using cached operator token', operator: this.operator })
            return Promise.resolve(this.cachedToken.accessToken)
        }
        if (this.pendingToken) {
            logger.debug({ message: 'Awaiting pending operator token request', operator: this.operator })
            return this.pendingToken
        }
        const generation = this.generation
        const pendingToken = this.requestAccessToken(generation).finally(() => {
            if (this.pendingToken === pendingToken) {
                this.pendingToken = undefined
            }
        })
        this.pendingToken = pendingToken
        return pendingToken
    }

    invalidateAccessToken() {
        logger.log({ message: 'Invalidating operator token', operator: this.operator })
        this.generation += 1
        this.cachedToken = undefined
        this.pendingToken = undefined
    }

    private async requestAccessToken(generation: number) {
        const request = tokenRequestSchema.safeParse(this.request)
        if (!request.success) {
            logger.warn({ message: 'Operator token configuration rejected', operator: this.operator })
            throw new ServiceUnavailableError(`${this.operator} authentication is not configured`)
        }
        const destination = new URL(request.data.url)
        const startedAt = this.dependencies.now()
        let responseRejected = false
        try {
            logger.log({ message: 'Requesting operator token', operator: this.operator })
            const response = await this.dependencies.fetch(destination.toString(), {
                method: 'POST',
                headers: { Accept: 'application/json', ...request.data.headers },
                ...(request.data.body !== undefined && { body: request.data.body }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (!response.ok) {
                responseRejected = true
                logger.warn({
                    message: 'Operator token HTTP response rejected',
                    operator: this.operator,
                    status: response.status,
                })
                await response.body?.cancel().catch(() => undefined)
                throw new Error()
            }
            const responseBody = tokenResponseSchema.parse(await readOperatorJsonResponse(response))
            if (responseBody.token_type === 'access_token' && this.operator !== 'mtn') {
                responseRejected = true
                logger.warn({ message: 'Operator token response type rejected', operator: this.operator })
                throw new Error()
            }
            const lifetime = responseBody.expires_in * 1000
            const expiresAt = startedAt + lifetime - Math.min(30000, lifetime / 10)
            if (this.dependencies.now() >= expiresAt) {
                responseRejected = true
                logger.warn({ message: 'Operator token expired before use', operator: this.operator })
                throw new Error()
            }
            if (this.generation === generation) {
                this.cachedToken = { accessToken: responseBody.access_token, expiresAt }
                logger.debug({ message: 'Operator token cached', operator: this.operator })
            } else {
                logger.debug({ message: 'Invalidated operator token response not cached', operator: this.operator })
            }
            return responseBody.access_token
        } catch (error) {
            if (error instanceof ZodError) {
                logger.warn({ message: 'Operator token response schema rejected', operator: this.operator })
            } else if (!responseRejected) {
                logger.error({ message: 'Operator token request failed', operator: this.operator })
            }
            throw new ServiceUnavailableError(`${this.operator} authentication failed`)
        }
    }
}
