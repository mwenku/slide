import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common'
import { ApiErrorResponseSchema, ApplicationError, ErrorResponseSchema, ValidationError } from '@slide/core'
import type { Response } from 'express'
import { internalError } from '../../utils/endpointResponses'
import { logger } from '../logger'

const responseMessages: Record<number, string> = {
    400: 'Validation error',
    401: 'Unauthorised',
    403: 'Forbidden',
    404: 'Not found',
    413: 'Payload too large',
    415: 'Unsupported media type',
    503: 'Service unavailable',
}

const parserErrorStatuses: Record<string, number> = {
    'entity.parse.failed': 400,
    'entity.too.large': 413,
    'charset.unsupported': 415,
    'encoding.unsupported': 415,
    'request.aborted': 400,
    'request.size.invalid': 400,
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
    catch(error: unknown, host: ArgumentsHost) {
        const response = host.switchToHttp().getResponse<Response>()
        if (
            error &&
            typeof error === 'object' &&
            'type' in error &&
            typeof error.type === 'string' &&
            Object.hasOwn(parserErrorStatuses, error.type)
        ) {
            const statusCode = parserErrorStatuses[error.type]
            logger.warn({ message: 'Rejecting malformed HTTP request', statusCode })
            this.respond(response, statusCode, { message: responseMessages[statusCode] })
            return
        }
        if (error instanceof ValidationError) {
            logger.warn({ message: 'Returning request validation error', statusCode: error.statusCode })
            this.respond(response, error.statusCode, {
                message: error.message,
                validationErrors: error.validationErrors,
            })
            return
        }
        if (error instanceof ApplicationError) {
            logger.warn({ message: 'Returning application error response', statusCode: error.statusCode })
            this.respond(response, error.statusCode, { message: error.message })
            return
        }
        if (error instanceof HttpException && responseMessages[error.getStatus()]) {
            logger.warn({ message: 'Returning mapped HTTP error response', statusCode: error.getStatus() })
            this.respond(response, error.getStatus(), { message: responseMessages[error.getStatus()] })
            return
        }
        logger.error('Unhandled request error', error instanceof Error ? error.name : 'UnknownError')
        this.respond(response, 500, internalError())
    }

    private respond(response: Response, statusCode: number, body: unknown) {
        const parsed = ApiErrorResponseSchema.safeParse(body)
        if (!parsed.success) {
            logger.error('Error response contract validation failed')
            response.status(500).json(ErrorResponseSchema.parse(internalError()))
            return
        }
        logger.debug({ message: 'Sending partner error response', statusCode })
        response.status(statusCode).json(parsed.data)
    }
}
