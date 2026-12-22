import { ValidationError } from '../../../src/errors'

export function expectPaymentValidationError(action: () => unknown, validationErrors: Record<string, string[]>) {
    try {
        action()
    } catch (error) {
        expect(error).toBeInstanceOf(ValidationError)
        const validationError = error as ValidationError
        expect({ ...validationError, message: validationError.message }).toStrictEqual({
            statusCode: 400,
            message: 'Validation error',
            validationErrors,
        })
        return
    }
    throw new Error('Expected validation error')
}
