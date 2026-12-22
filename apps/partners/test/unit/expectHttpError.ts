import { HttpException } from '@nestjs/common'

export async function expectHttpError(result: Promise<unknown>, status: number, response: unknown) {
    const error: unknown = await result.catch((error) => error)
    expect(error).toBeInstanceOf(HttpException)
    expect((error as HttpException).getStatus()).toBe(status)
    expect((error as HttpException).getResponse()).toEqual(response)
}
