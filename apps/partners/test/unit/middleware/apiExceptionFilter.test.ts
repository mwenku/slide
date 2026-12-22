import type { ArgumentsHost } from '@nestjs/common'
import { ApplicationError, ValidationError } from '@slide/core'
import { logger } from '../../../src/logger'
import { ApiExceptionFilter } from '../../../src/middleware/apiExceptionFilter'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

function givenResponse() {
    const response = { status: jest.fn(), json: jest.fn() }
    response.status.mockReturnValueOnce(response)
    const host = { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost
    return { host, response }
}

describe('API parser errors', () => {
    it.each([
        { type: 'entity.parse.failed', status: 400, message: 'Validation error' },
        { type: 'entity.too.large', status: 413, message: 'Payload too large' },
        { type: 'charset.unsupported', status: 415, message: 'Unsupported media type' },
        { type: 'encoding.unsupported', status: 415, message: 'Unsupported media type' },
        { type: 'request.aborted', status: 400, message: 'Validation error' },
        { type: 'request.size.invalid', status: 400, message: 'Validation error' },
    ])('preserves $type without exposing request data', ({ type, status, message }) => {
        const { host, response } = givenResponse()
        new ApiExceptionFilter().catch(
            { type, status, message: 'private request data', body: 'private credential' },
            host,
        )

        expect(response.status.mock.calls).toStrictEqual([[status]])
        expect(response.json.mock.calls).toStrictEqual([[{ message }]])
    })

    it.each([{}, { status: 413 }, { type: 'unknown', status: 400 }, { type: '__proto__' }, { type: 400 }, null])(
        'hides unrecognized error details %j',
        (error) => {
            const { host, response } = givenResponse()
            new ApiExceptionFilter().catch(error, host)

            expect(response.status.mock.calls).toStrictEqual([[500]])
            expect(response.json.mock.calls).toStrictEqual([[{ message: 'Internal error' }]])
        },
    )

    it.each([new ApplicationError(400, ''), new ValidationError({ field: [''] })])(
        'replaces invalid error contracts with the internal error response',
        (error) => {
            const { host, response } = givenResponse()
            const logError = jest.fn()
            logger.error = logError

            new ApiExceptionFilter().catch(error, host)

            expect(response.status.mock.calls).toStrictEqual([[500]])
            expect(response.json.mock.calls).toStrictEqual([[{ message: 'Internal error' }]])
            expect(logError.mock.calls).toStrictEqual([['Error response contract validation failed']])
        },
    )
})
