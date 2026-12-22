import type { ApplicationError, CreatePartner, PartnerRepository } from '@slide/core'
import { createHash } from 'node:crypto'

const partnerIdentifierPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

export function givenAdminRepository() {
    return { create: jest.fn(), get: jest.fn(), list: jest.fn(), update: jest.fn(), rotateApiKey: jest.fn() }
}

export function givenAdminApiKey(apiKey?: string) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        digest:
            apiKey === undefined
                ? expect.stringMatching(/^[a-f0-9]{64}$/)
                : createHash('sha256').update(apiKey).digest('hex'),
        createdAt: expect.any(Date),
    }
}

export function givenStoredAdminPartner(input: CreatePartner) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        name: input.name,
        email: input.email,
        active: true,
        createdAt: expect.any(Date),
    }
}

export function givenEncodedAdminCursor(value: unknown) {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function expectNoRepositoryCalls(repository: PartnerRepository) {
    for (const method of Object.values(repository)) {
        expect(method).not.toHaveBeenCalled()
    }
}

export async function expectAdminError(operation: Promise<unknown>, expectedError: ApplicationError) {
    const error = (await operation.catch((error) => error)) as ApplicationError
    expect(error).toBeInstanceOf(expectedError.constructor)
    expect({ ...error, message: error.message }).toStrictEqual({ ...expectedError, message: expectedError.message })
}
