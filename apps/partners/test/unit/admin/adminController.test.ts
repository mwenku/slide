import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
} from '@nestjs/common/constants'
import 'reflect-metadata'
import { AdminGuard } from '../../../src/auth'
import { AdminController } from '../../../src/handlers/admin/adminController'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/repositories/partnerRepository', () => ({ PrismaPartnerRepository: class {} }))

describe('AdminController metadata', () => {
    it('requires the admin guard for the entire partner route group', () => {
        expect(Reflect.getMetadata(PATH_METADATA, AdminController)).toBe('admin/partners')
        expect(Reflect.getMetadata(GUARDS_METADATA, AdminController)).toStrictEqual([AdminGuard])
    })

    it.each([
        {
            method: 'postAdminPartner',
            path: '/',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
        {
            method: 'getAdminPartners',
            path: '/',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'getAdminPartner',
            path: ':partnerId',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'patchAdminPartner',
            path: ':partnerId',
            requestMethod: RequestMethod.PATCH,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'postAdminGeneratePartnerApiKey',
            path: ':partnerId/key/generate',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
    ] as const)(
        'registers the exact $method route, status and headers',
        ({ method, path, requestMethod, statusCode, headers }) => {
            const handler = AdminController.prototype[method]

            expect({
                path: Reflect.getMetadata(PATH_METADATA, handler),
                requestMethod: Reflect.getMetadata(METHOD_METADATA, handler),
                statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
                headers: Reflect.getMetadata(HEADERS_METADATA, handler),
            }).toStrictEqual({ path, requestMethod, statusCode, headers })
            expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toBeUndefined()
        },
    )
})
