import type { ApplicationError } from '@slide/core'
import type { MtnBasicUserInfo, MtnClient } from '../../../src/clients/mtn/mtnClient'

export function givenMtnBasicUserInfo(overrides: Partial<MtnBasicUserInfo> = {}): MtnBasicUserInfo {
    return {
        given_name: 'Mwelwa',
        family_name: 'Mwila',
        birthdate: '1990-01-01',
        locale: 'en_ZM',
        gender: 'male',
        status: 'ACTIVE',
        ...overrides,
    }
}

export function givenUserInfoClient() {
    return {
        getBasicUserInfo: jest.fn<
            ReturnType<MtnClient['getBasicUserInfo']>,
            Parameters<MtnClient['getBasicUserInfo']>
        >(),
    }
}

export async function expectUserInfoError(result: Promise<unknown>, expected: ApplicationError) {
    const error = (await result.catch((error) => error)) as ApplicationError
    expect(error).toBeInstanceOf(expected.constructor)
    expect({ ...error, message: error.message }).toStrictEqual({ ...expected, message: expected.message })
    expect(error.cause).toBeUndefined()
}
