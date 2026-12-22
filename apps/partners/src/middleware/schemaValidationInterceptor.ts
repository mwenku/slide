import type { CallHandler, ExecutionContext, NestInterceptor, RawBodyRequest } from '@nestjs/common'
import { Injectable } from '@nestjs/common'
import { validateInput } from '@slide/core'
import type { Request } from 'express'
import { map } from 'rxjs'
import { logger } from '../logger'
import { endpointSchemas } from './endpointSchemas'

@Injectable()
export class SchemaValidationInterceptor implements NestInterceptor {
    intercept(context: ExecutionContext, next: CallHandler) {
        const schema = endpointSchemas.get(context.getHandler())
        if (!schema) {
            throw new Error('Endpoint schema is not configured')
        }
        const request = context.switchToHttp().getRequest<RawBodyRequest<Request>>()
        validateInput(schema.body, request.body)
        validateInput(schema.params, request.params)
        validateInput(schema.query, request.query)
        validateInput(schema.headers, request.headers)
        if (schema.rawBody) {
            validateInput(schema.rawBody, request.rawBody)
        }
        return next.handle().pipe(
            map((response: unknown) => {
                const parsed = schema.response.safeParse(JSON.parse(JSON.stringify(response)))
                if (!parsed.success) {
                    logger.error('Response contract validation failed', {
                        handler: context.getHandler().name,
                        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
                    })
                    throw new Error('Response contract validation failed')
                }
                return parsed.data
            }),
        )
    }
}
