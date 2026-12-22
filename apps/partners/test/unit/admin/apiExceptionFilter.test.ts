import type { ArgumentsHost } from '@nestjs/common'
import { HttpException } from '@nestjs/common'
import { ApplicationError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import { logger } from '../../../src/logger'
import { ApiExceptionFilter } from '../../../src/middleware/apiExceptionFilter'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

function givenFilter() {
    const logError = jest.fn()
    logger.error = logError
    const response = { status: jest.fn(), json: jest.fn() }
    response.status.mockReturnValueOnce(response)
    const getResponse = jest.fn(() => response)
    const switchToHttp = jest.fn(() => ({ getResponse }))
    const host = { switchToHttp } as unknown as ArgumentsHost

    return { filter: new ApiExceptionFilter(), host, response, logError, getResponse, switchToHttp }
}

function givenSensitiveError() {
    return Object.assign(new Error('Database password: private-password'), {
        name: 'DatabaseError',
        stack: 'Sensitive database stack trace',
        cause: new Error('API key: private-api-key'),
        query: 'SELECT secret FROM credentials',
        token: 'private-token',
    })
}

describe('ApiExceptionFilter', () => {
    it.each<Record<string, string[]>>([
        { name: ['Required', 'Too long'], email: ['Invalid email'] },
        { '': ['Expected an object'] },
        {},
    ])('returns every validation message without logging: %j', (validationErrors) => {
        const { filter, host, response, logError, getResponse, switchToHttp } = givenFilter()

        expect(filter.catch(new ValidationError(validationErrors), host)).toBeUndefined()
        expect(switchToHttp.mock.calls).toStrictEqual([[]])
        expect(getResponse.mock.calls).toStrictEqual([[]])
        expect(response.status.mock.calls).toStrictEqual([[400]])
        expect(response.json.mock.calls).toStrictEqual([[{ message: 'Validation error', validationErrors }]])
        expect(logError.mock.calls).toStrictEqual([])
    })

    it.each([
        { error: new ApplicationError(400, 'Invalid partner'), statusCode: 400, message: 'Invalid partner' },
        {
            error: new ApplicationError(422, 'Partner cannot be processed'),
            statusCode: 422,
            message: 'Partner cannot be processed',
        },
        { error: new ApplicationError(500, 'Application failure'), statusCode: 500, message: 'Application failure' },
        { error: new NotFoundError(), statusCode: 404, message: 'Not found' },
        { error: new ForbiddenError(), statusCode: 403, message: 'Forbidden' },
        { error: new ConflictError(), statusCode: 409, message: 'Concurrent change; retry the request' },
    ])('returns only the application message for status $statusCode: $message', ({ error, statusCode, message }) => {
        const { filter, host, response, logError } = givenFilter()

        expect(filter.catch(error, host)).toBeUndefined()
        expect(response.status.mock.calls).toStrictEqual([[statusCode]])
        expect(response.json.mock.calls).toStrictEqual([[{ message }]])
        expect(logError.mock.calls).toStrictEqual([])
    })

    describe.each([
        { statusCode: 400, message: 'Validation error' },
        { statusCode: 401, message: 'Unauthorised' },
        { statusCode: 403, message: 'Forbidden' },
        { statusCode: 404, message: 'Not found' },
        { statusCode: 413, message: 'Payload too large' },
        { statusCode: 415, message: 'Unsupported media type' },
        { statusCode: 503, message: 'Service unavailable' },
    ])('HTTP status $statusCode', ({ statusCode, message }) => {
        it.each([
            'Sensitive HTTP error message',
            {
                message: 'Sensitive HTTP error message',
                token: 'private-token',
                validationErrors: { secret: ['private-value'] },
            },
        ])('returns the public mapping and suppresses the source response: %j', (sourceResponse) => {
            const { filter, host, response, logError } = givenFilter()
            const error = new HttpException(sourceResponse, statusCode, { cause: givenSensitiveError() })

            expect(filter.catch(error, host)).toBeUndefined()
            expect(response.status.mock.calls).toStrictEqual([[statusCode]])
            expect(response.json.mock.calls).toStrictEqual([[{ message }]])
            expect(logError.mock.calls).toStrictEqual([])
        })
    })

    it.each([409, 418, 422, 500, 502, 504])(
        'maps an unsupported HTTP status %i to the generic internal response',
        (statusCode) => {
            const { filter, host, response, logError } = givenFilter()
            const error = new HttpException(
                { message: 'Sensitive HTTP error message', token: 'private-token' },
                statusCode,
                { cause: givenSensitiveError() },
            )

            expect(filter.catch(error, host)).toBeUndefined()
            expect(response.status.mock.calls).toStrictEqual([[500]])
            expect(response.json.mock.calls).toStrictEqual([[{ message: 'Internal error' }]])
            expect(logError.mock.calls).toStrictEqual([['Unhandled request error', 'HttpException']])
        },
    )

    it.each([
        { error: givenSensitiveError(), name: 'DatabaseError' },
        { error: new Error('Sensitive error message'), name: 'Error' },
        { error: new TypeError('Sensitive type error'), name: 'TypeError' },
    ])('suppresses error details and logs only the error name $name', ({ error, name }) => {
        const { filter, host, response, logError } = givenFilter()

        expect(filter.catch(error, host)).toBeUndefined()
        expect(response.status.mock.calls).toStrictEqual([[500]])
        expect(response.json.mock.calls).toStrictEqual([[{ message: 'Internal error' }]])
        expect(logError.mock.calls).toStrictEqual([['Unhandled request error', name]])
    })

    it.each([
        undefined,
        null,
        'Sensitive thrown string',
        400,
        false,
        {
            name: 'ValidationError',
            statusCode: 400,
            message: 'Sensitive validation details',
            validationErrors: { secret: ['private-value'] },
        },
        { name: 'ApplicationError', statusCode: 403, message: 'Sensitive application details' },
        { name: 'HttpException', getStatus: () => 401, message: 'Sensitive HTTP details' },
    ])('uses UnknownError and the generic internal response for a non-error value: %p', (error) => {
        const { filter, host, response, logError } = givenFilter()

        expect(filter.catch(error, host)).toBeUndefined()
        expect(response.status.mock.calls).toStrictEqual([[500]])
        expect(response.json.mock.calls).toStrictEqual([[{ message: 'Internal error' }]])
        expect(logError.mock.calls).toStrictEqual([['Unhandled request error', 'UnknownError']])
    })
})
