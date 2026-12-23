import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
    ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants'
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum'
import { NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import 'reflect-metadata'
import { ApplicationGuard } from '../../../src/auth'
import type { AirtelClient } from '../../../src/clients/airtel/airtelClient'
import type { MtnClient } from '../../../src/clients/mtn/mtnClient'
import { UsersController } from '../../../src/handlers/users/usersController'
import { expectUserInfoError, givenMtnBasicUserInfo, givenUserInfoClient } from './givenUserInfo'

jest.mock('../../../src/auth', () => ({ ApplicationGuard: class {} }))

function givenUsersController() {
    const client = givenUserInfoClient()
    const airtelClient = givenUserInfoClient()
    return {
        client,
        airtelClient,
        controller: new UsersController(client as unknown as MtnClient, airtelClient as unknown as AirtelClient),
    }
}

describe('UsersController', () => {
    it.each([
        { phoneNumber: '260571234567', normalized: '260571234567' },
        { phoneNumber: '+260571234567', normalized: '260571234567' },
        { phoneNumber: '+260971234567', normalized: '260971234567' },
    ])('routes $phoneNumber to the injected Airtel client', async ({ phoneNumber, normalized }) => {
        const { controller, client, airtelClient } = givenUsersController()
        const user = { given_name: 'Example', status: 'ACTIVE' }
        airtelClient.getBasicUserInfo.mockResolvedValueOnce(user)

        await expect(controller.getUserInfo(phoneNumber)).resolves.toStrictEqual({
            message: 'Ok',
            data: { operator: 'airtel', phoneNumber: normalized, user },
        })
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([[normalized]])
    })

    it.each(['260571234567', '260771234567'])(
        'preserves Airtel failure for %s without calling MTN',
        async (phoneNumber) => {
            const { controller, client, airtelClient } = givenUsersController()
            const error = new ServiceUnavailableError('airtel user information request failed')
            airtelClient.getBasicUserInfo.mockRejectedValueOnce(error)

            await expect(controller.getUserInfo(phoneNumber)).rejects.toBe(error)

            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
            expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([[phoneNumber]])
        },
    )
    it('requires ApplicationGuard on the users route group', () => {
        expect(Reflect.getMetadata(PATH_METADATA, UsersController)).toBe('users')
        expect(Reflect.getMetadata(GUARDS_METADATA, UsersController)).toStrictEqual([ApplicationGuard])
    })

    it('registers a non-cached GET with exactly one phone-number path parameter', () => {
        const handler = UsersController.prototype.getUserInfo

        expect({
            path: Reflect.getMetadata(PATH_METADATA, handler),
            method: Reflect.getMetadata(METHOD_METADATA, handler),
            statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
            headers: Reflect.getMetadata(HEADERS_METADATA, handler),
            guards: Reflect.getMetadata(GUARDS_METADATA, handler),
        }).toStrictEqual({
            path: ':phoneNumber',
            method: RequestMethod.GET,
            statusCode: undefined,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
            guards: undefined,
        })
        expect(Reflect.getMetadata(ROUTE_ARGS_METADATA, UsersController, 'getUserInfo')).toStrictEqual({
            [`${RouteParamtypes.PARAM}:0`]: { index: 0, data: 'phoneNumber', pipes: [] },
        })
    })

    it.each([
        { phoneNumber: '260761234567', normalized: '260761234567' },
        { phoneNumber: '+260961234567', normalized: '260961234567' },
    ])('forwards $phoneNumber and returns the exact handler response', async ({ phoneNumber, normalized }) => {
        const { controller, client } = givenUsersController()
        const user = givenMtnBasicUserInfo()
        client.getBasicUserInfo.mockResolvedValueOnce(user)

        await expect(controller.getUserInfo(phoneNumber)).resolves.toStrictEqual({
            message: 'Ok',
            data: { operator: 'mtn', phoneNumber: normalized, user },
        })
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([[normalized]])
    })

    it.each([
        { phoneNumber: 260961234567, message: 'Invalid input: expected string, received number' },
        {
            phoneNumber: '26057123456',
            message: 'Invalid string: must match pattern /^\\+?260\\d{9}$/',
        },
        {
            phoneNumber: '+2605712345678',
            message: 'Invalid string: must match pattern /^\\+?260\\d{9}$/',
        },
        {
            phoneNumber: '26057a234567',
            message: 'Invalid string: must match pattern /^\\+?260\\d{9}$/',
        },
        { phoneNumber: '260751234567', message: 'Unsupported mobile operator' },
        { phoneNumber: '260951234567', message: 'Unsupported mobile operator' },
    ])('preserves validation failure for $phoneNumber without provider calls', async ({ phoneNumber, message }) => {
        const { controller, client, airtelClient } = givenUsersController()

        await expectUserInfoError(controller.getUserInfo(phoneNumber), new ValidationError({ phoneNumber: [message] }))

        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
    })

    it.each([new NotFoundError(), new ServiceUnavailableError('mtn user information request failed')])(
        'preserves provider failure %p',
        async (error) => {
            const { controller, client } = givenUsersController()
            client.getBasicUserInfo.mockRejectedValueOnce(error)

            await expect(controller.getUserInfo('+260961234567')).rejects.toBe(error)

            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([['260961234567']])
        },
    )
})
