import type { CallHandler, ExecutionContext, NestInterceptor, RawBodyRequest } from '@nestjs/common'
import { Injectable } from '@nestjs/common'
import { ApplicationError, validateInput } from '@slide/core'
import type { Request } from 'express'
import { map, tap } from 'rxjs'
import { logger } from '../logger'
import { endpointSchemas } from './endpointSchemas'

@Injectable()
export class SchemaValidationInterceptor implements NestInterceptor {
    intercept(context: ExecutionContext, next: CallHandler) {
        const handler = context.getHandler().name
        const schema = endpointSchemas.get(context.getHandler())
        if (!schema) {
            logger.error({ message: 'Cannot handle request without an endpoint schema', handler })
            throw new Error('Endpoint schema is not configured')
        }
        logger.log({ message: 'Handling partner request', handler })
        const request = context.switchToHttp().getRequest<RawBodyRequest<Request>>()
        try {
            validateInput(schema.body, request.body)
            validateInput(schema.params, request.params)
            validateInput(schema.query, request.query)
            validateInput(schema.headers, request.headers)
            if (schema.rawBody) {
                validateInput(schema.rawBody, request.rawBody)
            }
        } catch (error) {
            logger.warn({ message: 'Rejecting request validation', handler })
            throw error
        }
        return next.handle().pipe(
            map((response: unknown) => {
                const parsed = schema.response.safeParse(JSON.parse(JSON.stringify(response)))
                if (!parsed.success) {
                    logger.error({
                        message: 'Response contract validation failed',
                        handler: context.getHandler().name,
                        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
                    })
                    throw new Error('Response contract validation failed')
                }
                logger.log({ message: 'Partner request completed', handler })
                return parsed.data
            }),
            tap({
                error: (error: unknown) =>
                    logger.warn({
                        message: 'Partner request failed',
                        handler,
                        statusCode: error instanceof ApplicationError ? error.statusCode : 500,
                    }),
            }),
        )
    }
}
