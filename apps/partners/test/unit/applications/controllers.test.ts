import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
} from '@nestjs/common/constants'
import { ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import 'reflect-metadata'
import type { ApplicationRequest, PartnerRequest } from '../../../src/auth'
import { ApplicationGuard, PartnerGuard } from '../../../src/auth'
import { PartnerApplicationsController } from '../../../src/handlers/applications/partnerApplicationsController'
import { PartnerController } from '../../../src/handlers/partner/partnerController'
import type { PrismaPartnerApplicationRepository } from '../../../src/repositories/applicationRepository'
import {
    expectApplicationError,
    expectNoApplicationRepositoryCalls,
    givenApplication,
    givenApplicationApiKey,
    givenApplicationConfig,
    givenApplicationContext,
    givenApplicationRepository,
} from './givenApplications'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/repositories/applicationRepository', () => ({ PrismaPartnerApplicationRepository: class {} }))

function givenControllers() {
    const repository = givenApplicationRepository()
    const applicationRepository = repository as unknown as PrismaPartnerApplicationRepository
    const context = givenApplicationContext()
    const partnerRequest = { partnerId: context.partnerId } as PartnerRequest
    const applicationRequest = { ...context, apiKeyId: 'current-api-key-id' } as ApplicationRequest
    return {
        repository,
        context,
        partnerRequest,
        applicationRequest,
        applicationsController: new PartnerApplicationsController(applicationRepository),
        partnerController: new PartnerController(applicationRepository),
    }
}

describe('application controller metadata', () => {
    it('requires management credentials for the complete apps route group', () => {
        expect(Reflect.getMetadata(PATH_METADATA, PartnerApplicationsController)).toBe('apps')
        expect(Reflect.getMetadata(GUARDS_METADATA, PartnerApplicationsController)).toStrictEqual([PartnerGuard])
    })

    it('requires runtime credentials for config and self-rotation', () => {
        expect(Reflect.getMetadata(PATH_METADATA, PartnerController)).toBe('/')
        expect(Reflect.getMetadata(GUARDS_METADATA, PartnerController)).toStrictEqual([ApplicationGuard])
    })

    it.each([
        {
            method: 'postPartnerApplication',
            path: '/',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
        {
            method: 'getPartnerApplications',
            path: '/',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'getPartnerApplication',
            path: ':appId',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'patchPartnerApplication',
            path: ':appId',
            requestMethod: RequestMethod.PATCH,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'postPartnerApplicationApiKey',
            path: ':appId/key/generate',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
        {
            method: 'deletePartnerApplicationApiKey',
            path: ':appId/key',
            requestMethod: RequestMethod.DELETE,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
    ] as const)(
        'registers management method $method with exact routing and headers',
        ({ method, path, requestMethod, statusCode, headers }) => {
            const handler = PartnerApplicationsController.prototype[method]

            expect({
                path: Reflect.getMetadata(PATH_METADATA, handler),
                requestMethod: Reflect.getMetadata(METHOD_METADATA, handler),
                statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
                headers: Reflect.getMetadata(HEADERS_METADATA, handler),
            }).toStrictEqual({ path, requestMethod, statusCode, headers })
            expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toBeUndefined()
        },
    )

    it.each([
        {
            method: 'getPartnerConfig',
            path: 'partner/config',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'patchPartnerConfig',
            path: 'partner/config',
            requestMethod: RequestMethod.PATCH,
            statusCode: undefined,
            headers: undefined,
        },
        {
            method: 'postPartnerApiKey',
            path: 'key/generate',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            headers: [{ name: 'Cache-Control', value: 'no-store' }],
        },
    ] as const)(
        'registers runtime method $method with exact routing and headers',
        ({ method, path, requestMethod, statusCode, headers }) => {
            const handler = PartnerController.prototype[method]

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

describe('PartnerApplicationsController requests', () => {
    it('creates an application for the request partner and returns its issued key', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        const application = givenApplication()
        repository.create.mockResolvedValueOnce(application)

        const response = await applicationsController.postPartnerApplication(partnerRequest, { name: ' Application ' })

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { application, apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.create.mock.calls).toStrictEqual([
            [
                {
                    id: expect.any(String),
                    partnerId: context.partnerId,
                    name: 'Application',
                    active: true,
                    createdAt: expect.any(Date),
                },
                givenApplicationApiKey(response.data.apiKey),
            ],
        ])
    })

    it('rejects an invalid creation before repository calls', async () => {
        const { repository, applicationsController, partnerRequest } = givenControllers()

        await expectApplicationError(
            applicationsController.postPartnerApplication(partnerRequest, { name: ' ' }),
            new ValidationError({ name: ['Too small: expected string to have >=1 characters'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it('lists applications for the request partner using validated pagination', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        const application = givenApplication()
        repository.list.mockResolvedValueOnce([application])

        await expect(
            applicationsController.getPartnerApplications(partnerRequest, { limit: '1' }),
        ).resolves.toStrictEqual({ message: 'Ok', data: { apps: [application] } })
        expect(repository.list.mock.calls).toStrictEqual([[context.partnerId, 2, undefined]])
    })

    it('rejects invalid pagination before repository calls', async () => {
        const { repository, applicationsController, partnerRequest } = givenControllers()

        await expectApplicationError(
            applicationsController.getPartnerApplications(partnerRequest, { limit: '101' }),
            new ValidationError({ limit: ['Too big: expected number to be <=100'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it('fetches the path application in the request partner scope', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        const application = givenApplication({ active: false })
        repository.get.mockResolvedValueOnce(application)

        await expect(
            applicationsController.getPartnerApplication(partnerRequest, context.applicationId),
        ).resolves.toStrictEqual({ message: 'Ok', data: { application } })
        expect(repository.get.mock.calls).toStrictEqual([[context]])
    })

    it('propagates a missing scoped application', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        repository.get.mockResolvedValueOnce(null)

        await expectApplicationError(
            applicationsController.getPartnerApplication(partnerRequest, context.applicationId),
            new NotFoundError(),
        )
        expect(repository.get.mock.calls).toStrictEqual([[context]])
    })

    it('updates the path application with the validated request body', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        const application = givenApplication({ name: 'Renamed', active: true })
        repository.update.mockResolvedValueOnce(application)

        await expect(
            applicationsController.patchPartnerApplication(partnerRequest, context.applicationId, {
                name: ' Renamed ',
                active: true,
            }),
        ).resolves.toStrictEqual({ message: 'Ok', data: { application } })
        expect(repository.update.mock.calls).toStrictEqual([[context, { name: 'Renamed', active: true }]])
    })

    it('rejects an attempt to transfer ownership before updating', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()

        await expectApplicationError(
            applicationsController.patchPartnerApplication(partnerRequest, context.applicationId, {
                active: false,
                partnerId: 'other',
            }),
            new ValidationError({ _root: ['Unrecognized key: "partnerId"'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it('rotates the selected app key without runtime self-rotation credentials', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        repository.rotateApiKey.mockResolvedValueOnce(undefined)

        const response = await applicationsController.postPartnerApplicationApiKey(
            partnerRequest,
            context.applicationId,
        )

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([
            [context, givenApplicationApiKey(response.data.apiKey), undefined],
        ])
    })

    it('propagates a forbidden app rotation', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        repository.rotateApiKey.mockRejectedValueOnce(new ForbiddenError())

        await expectApplicationError(
            applicationsController.postPartnerApplicationApiKey(partnerRequest, context.applicationId),
            new ForbiddenError(),
        )
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[context, givenApplicationApiKey(), undefined]])
    })

    it('revokes the selected app key for the request partner', async () => {
        const { repository, applicationsController, partnerRequest, context } = givenControllers()
        repository.revokeApiKey.mockResolvedValueOnce(undefined)

        await expect(
            applicationsController.deletePartnerApplicationApiKey(partnerRequest, context.applicationId),
        ).resolves.toStrictEqual({ message: 'Ok', data: {} })
        expect(repository.revokeApiKey.mock.calls).toStrictEqual([[context]])
    })

    it('rejects invalid key revocation paths', async () => {
        const { repository, applicationsController, partnerRequest } = givenControllers()

        await expectApplicationError(
            applicationsController.deletePartnerApplicationApiKey(partnerRequest, 'invalid'),
            new ValidationError({ appId: ['Invalid UUID'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })
})

describe('PartnerController requests', () => {
    it('reads config using only the authenticated application context', async () => {
        const { repository, partnerController, applicationRequest, context } = givenControllers()
        const config = givenApplicationConfig()
        repository.getConfig.mockResolvedValueOnce(config)

        await expect(partnerController.getPartnerConfig(applicationRequest)).resolves.toStrictEqual({
            message: 'Ok',
            data: { config },
        })
        expect(repository.getConfig.mock.calls).toStrictEqual([[context]])
    })

    it('propagates missing runtime config', async () => {
        const { repository, partnerController, applicationRequest, context } = givenControllers()
        repository.getConfig.mockResolvedValueOnce(null)

        await expectApplicationError(partnerController.getPartnerConfig(applicationRequest), new NotFoundError())
        expect(repository.getConfig.mock.calls).toStrictEqual([[context]])
    })

    it('updates webhook config for the authenticated application', async () => {
        const { repository, partnerController, applicationRequest, context } = givenControllers()
        const config = givenApplicationConfig()
        const input = { collectionWebhookUrl: 'https://example.com/collection', webhookSecret: 's'.repeat(32) }
        repository.updateWebhookConfiguration.mockResolvedValueOnce(config)

        await expect(partnerController.patchPartnerConfig(applicationRequest, input)).resolves.toStrictEqual({
            message: 'Ok',
            data: { config },
        })
        expect(repository.updateWebhookConfiguration.mock.calls).toStrictEqual([[context, input]])
    })

    it('rejects collateral writes through runtime config', async () => {
        const { repository, partnerController, applicationRequest } = givenControllers()

        await expectApplicationError(
            partnerController.patchPartnerConfig(applicationRequest, { collateral: '999', collectionWebhookUrl: null }),
            new ValidationError({ _root: ['Unrecognized key: "collateral"'] }),
        )
        expectNoApplicationRepositoryCalls(repository)
    })

    it('passes the authenticated current key ID into self-rotation', async () => {
        const { repository, partnerController, applicationRequest, context } = givenControllers()
        repository.rotateApiKey.mockResolvedValueOnce(undefined)

        const response = await partnerController.postPartnerApiKey(applicationRequest)

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([
            [context, givenApplicationApiKey(response.data.apiKey), applicationRequest.apiKeyId],
        ])
    })

    it('propagates rejected self-rotation using the same key ID', async () => {
        const { repository, partnerController, applicationRequest, context } = givenControllers()
        repository.rotateApiKey.mockRejectedValueOnce(new ForbiddenError())

        await expectApplicationError(partnerController.postPartnerApiKey(applicationRequest), new ForbiddenError())
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([
            [context, givenApplicationApiKey(), applicationRequest.apiKeyId],
        ])
    })
})
