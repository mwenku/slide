import { givenPartnerApp, type PartnerApp } from './givenPartnerApp'

let application: PartnerApp

beforeAll(async () => {
    application = await givenPartnerApp()
})

afterAll(async () => {
    await application?.close()
})

it('serves public health without credentials', async () => {
    const response = await application.request('GET', '/health')

    expect(response.status).toBe(200)
    expect(response.body).toStrictEqual({ status: 'ok', service: 'partners' })
})

it('returns a sanitized response for an unknown route', async () => {
    const response = await application.request('GET', '/missing')

    expect(response.status).toBe(404)
    expect(response.body).toStrictEqual({ message: 'Not found' })
})
