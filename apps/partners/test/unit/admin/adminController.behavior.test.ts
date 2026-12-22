import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@slide/core'
import { AdminController } from '../../../src/handlers/admin/adminController'
import type { PrismaPartnerRepository } from '../../../src/repositories/partnerRepository'
import { givenPartner } from '../givenFixtures'
import {
    expectAdminError,
    expectNoRepositoryCalls,
    givenAdminApiKey,
    givenAdminRepository,
    givenStoredAdminPartner,
} from './givenAdmin'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/repositories/partnerRepository', () => ({ PrismaPartnerRepository: class {} }))

const partnerId = '00000000-0000-4000-8000-000000000003'
const partnerInput = { name: 'Partner', email: 'partner@example.com' }

function givenController() {
    const repository = givenAdminRepository()
    const controller = new AdminController(repository as unknown as PrismaPartnerRepository)
    return { controller, repository }
}

describe('AdminController requests', () => {
    it('creates a partner from the supplied body and returns the issued management key', async () => {
        const { controller, repository } = givenController()
        const partner = givenPartner()
        repository.create.mockResolvedValueOnce(partner)

        const response = await controller.postAdminPartner({ ...partnerInput, name: ' Partner ' })

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { partner, apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.create.mock.calls).toStrictEqual([
            [givenStoredAdminPartner(partnerInput), givenAdminApiKey(response.data.apiKey)],
        ])
    })

    it('rejects an invalid creation body before calling the repository', async () => {
        const { controller, repository } = givenController()

        await expectAdminError(
            controller.postAdminPartner({ ...partnerInput, name: ' ' }),
            new ValidationError({
                name: ['Too small: expected string to have >=1 characters'],
            }),
        )
        expectNoRepositoryCalls(repository)
    })

    it('passes the supplied list query through cursor pagination', async () => {
        const { controller, repository } = givenController()
        const partner = { ...givenPartner(), id: partnerId }
        const cursor = { id: partnerId, createdAt: partner.createdAt.toISOString() }
        const encodedCursor = Buffer.from(JSON.stringify(cursor)).toString('base64url')
        repository.list.mockResolvedValueOnce([partner])

        await expect(controller.getAdminPartners({ limit: '1', cursor: encodedCursor })).resolves.toStrictEqual({
            message: 'Ok',
            data: { partners: [partner] },
        })
        expect(repository.list.mock.calls).toStrictEqual([[2, cursor]])
    })

    it('rejects an invalid list query before reading partners', async () => {
        const { controller, repository } = givenController()

        await expectAdminError(
            controller.getAdminPartners({ limit: '101' }),
            new ValidationError({
                limit: ['Too big: expected number to be <=100'],
            }),
        )
        expectNoRepositoryCalls(repository)
    })

    it('retrieves the partner identified by the path parameter, including an inactive partner', async () => {
        const { controller, repository } = givenController()
        const partner = { ...givenPartner(), id: partnerId, active: false }
        repository.get.mockResolvedValueOnce(partner)

        await expect(controller.getAdminPartner(partnerId)).resolves.toStrictEqual({ message: 'Ok', data: { partner } })
        expect(repository.get.mock.calls).toStrictEqual([[partnerId]])
    })

    it('propagates a missing partner without returning an empty success response', async () => {
        const { controller, repository } = givenController()
        repository.get.mockResolvedValueOnce(null)

        await expectAdminError(controller.getAdminPartner(partnerId), new NotFoundError())
        expect(repository.get.mock.calls).toStrictEqual([[partnerId]])
    })

    it('updates the path-selected partner with the supplied body and returns the updated record', async () => {
        const { controller, repository } = givenController()
        const changes = { name: 'Renamed', active: false }
        const partner = { ...givenPartner(), id: partnerId, ...changes }
        repository.update.mockResolvedValueOnce(partner)

        await expect(
            controller.patchAdminPartner(partnerId, { name: ' Renamed ', active: false }),
        ).resolves.toStrictEqual({
            message: 'Ok',
            data: { partner },
        })
        expect(repository.update.mock.calls).toStrictEqual([[partnerId, changes]])
    })

    it('rejects a patch that attempts to change the partner identifier', async () => {
        const { controller, repository } = givenController()

        await expectAdminError(
            controller.patchAdminPartner(partnerId, { id: partnerId, active: false }),
            new ValidationError({
                _root: ['Unrecognized key: "id"'],
            }),
        )
        expectNoRepositoryCalls(repository)
    })

    it('rotates the management key for the partner selected by the path', async () => {
        const { controller, repository } = givenController()
        repository.rotateApiKey.mockResolvedValueOnce('rotated')

        const response = await controller.postAdminGeneratePartnerApiKey(partnerId)

        expect(response).toStrictEqual({
            message: 'Ok',
            data: { apiKey: expect.stringMatching(/^slide_sk_[a-f0-9]{64}$/) },
        })
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey(response.data.apiKey)]])
    })

    it('rejects key rotation for an inactive partner', async () => {
        const { controller, repository } = givenController()
        repository.rotateApiKey.mockResolvedValueOnce('inactive')

        await expectAdminError(controller.postAdminGeneratePartnerApiKey(partnerId), new ForbiddenError())
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey()]])
    })

    it('preserves a key-rotation conflict for the API error filter', async () => {
        const { controller, repository } = givenController()
        const error = new ConflictError()
        repository.rotateApiKey.mockRejectedValueOnce(error)

        await expect(controller.postAdminGeneratePartnerApiKey(partnerId)).rejects.toBe(error)
        expect(repository.rotateApiKey.mock.calls).toStrictEqual([[partnerId, givenAdminApiKey()]])
    })
})
