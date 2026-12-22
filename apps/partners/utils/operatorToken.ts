import type { Operator } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { z } from 'zod'

export type OperatorTokenRequest = {
    url: string
    headers: Record<string, string>
    body?: string
}

export type OperatorTokenDependencies = {
    fetch: typeof fetch
    now: () => number
}

const tokenRequestSchema = z
    .object({
        url: z.string().refine((value) => {
            const authority = value.split(/[/?#]/)[2]
            if (
                !authority ||
                authority.includes('@') ||
                !/^https:\/\//i.test(value) ||
                /\s/.test(value) ||
                value.includes('\\') ||
                value.includes('#')
            ) {
                return false
            }
            try {
                const destination = new URL(value)
                return destination.protocol === 'https:' && !destination.username && !destination.password
            } catch {
                return false
            }
        }),
        headers: z.record(z.string(), z.string()),
        body: z.string().optional(),
    })
    .strict()

const tokenResponseSchema = z
    .object({
        access_token: z
            .string()
            .min(1)
            .max(16384)
            .regex(/^[A-Za-z0-9._~+/-]+=*$/)
            .refine((value) => !/\s/.test(value)),
        token_type: z.string().refine((value) => value.toLowerCase() === 'bearer'),
        expires_in: z
            .union([
                z.number(),
                z
                    .string()
                    .regex(/^[1-9]\d*$/)
                    .refine((value) => value.trim() === value)
                    .transform(Number),
            ])
            .pipe(z.number().int().positive().max(31536000)),
    })
    .strict()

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
            return Promise.resolve(this.cachedToken.accessToken)
        }
        if (this.pendingToken) {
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
        this.generation += 1
        this.cachedToken = undefined
        this.pendingToken = undefined
    }

    private async requestAccessToken(generation: number) {
        const request = tokenRequestSchema.safeParse(this.request)
        if (!request.success) {
            throw new ServiceUnavailableError(`${this.operator} authentication is not configured`)
        }
        const destination = new URL(request.data.url)
        const startedAt = this.dependencies.now()
        try {
            const response = await this.dependencies.fetch(destination.toString(), {
                method: 'POST',
                headers: { Accept: 'application/json', ...request.data.headers },
                ...(request.data.body !== undefined && { body: request.data.body }),
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
            })
            if (!response.ok) {
                await response.body?.cancel().catch(() => undefined)
                throw new Error()
            }
            const responseBody = tokenResponseSchema.parse(await readOperatorJsonResponse(response))
            const lifetime = responseBody.expires_in * 1000
            const expiresAt = startedAt + lifetime - Math.min(30000, lifetime / 10)
            if (this.dependencies.now() >= expiresAt) {
                throw new Error()
            }
            if (this.generation === generation) {
                this.cachedToken = { accessToken: responseBody.access_token, expiresAt }
            }
            return responseBody.access_token
        } catch {
            throw new ServiceUnavailableError(`${this.operator} authentication failed`)
        }
    }
}
