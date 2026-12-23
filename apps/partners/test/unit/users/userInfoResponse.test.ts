import { UserInfoResponseSchema } from '../../../zod-schemas'

function givenUserInfoResponse(phoneNumber = '260971234567') {
    return {
        message: 'Ok',
        data: {
            operator: 'airtel',
            phoneNumber,
            user: {
                given_name: 'Example',
                family_name: 'Customer',
                grade: 'CUSTOMER',
                is_barred: false,
                is_pin_set: true,
                status: 'ACTIVE',
            },
        },
    }
}

describe('UserInfoResponseSchema', () => {
    it.each(['260571234567', '260971234567'])('preserves the complete Airtel profile for %s', (phoneNumber) => {
        const response = givenUserInfoResponse(phoneNumber)

        expect(UserInfoResponseSchema.parse(response)).toStrictEqual(response)
    })

    it.each([{ is_barred: 'false' }, { is_pin_set: 1 }, { grade: true }, { given_name: 1 }, { status: false }])(
        'rejects invalid profile fields %j',
        (fields) => {
            const response = givenUserInfoResponse()
            const data = { ...response.data, user: { ...response.data.user, ...fields } }

            expect(UserInfoResponseSchema.safeParse({ ...response, data }).success).toBe(false)
        },
    )

    it.each([
        { operator: 'unknown' },
        { phoneNumber: '+260571234567' },
        { phoneNumber: '26057123456' },
        { phoneNumber: '2605712345678' },
        { phoneNumber: '26057a234567' },
        { phoneNumber: '+260971234567' },
        { phoneNumber: '260751234567' },
        { phoneNumber: '260951234567' },
    ])('rejects invalid lookup identity %j', (fields) => {
        const response = givenUserInfoResponse()

        expect(UserInfoResponseSchema.safeParse({ ...response, data: { ...response.data, ...fields } }).success).toBe(
            false,
        )
    })
})
