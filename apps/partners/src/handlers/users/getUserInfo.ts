import { UserInfoParams, ValidationError, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { AirtelClient } from '../../clients/airtel/airtelClient'
import type { MtnClient } from '../../clients/mtn/mtnClient'

export async function getUserInfo(
    phoneNumber: unknown,
    mtnClient: Pick<MtnClient, 'getBasicUserInfo'>,
    airtelClient: Pick<AirtelClient, 'getBasicUserInfo'>,
) {
    const input = validateInput(UserInfoParams, { phoneNumber })
    if (
        input.phoneNumber.startsWith('26057') ||
        input.phoneNumber.startsWith('26077') ||
        input.phoneNumber.startsWith('26097')
    ) {
        const user = await airtelClient.getBasicUserInfo(input.phoneNumber)
        return successResponse({ operator: 'airtel' as const, phoneNumber: input.phoneNumber, user })
    }
    if (!input.phoneNumber.startsWith('26076') && !input.phoneNumber.startsWith('26096')) {
        throw new ValidationError({ phoneNumber: ['Unsupported mobile operator'] })
    }
    const user = await mtnClient.getBasicUserInfo(input.phoneNumber)
    return successResponse({ operator: 'mtn' as const, phoneNumber: input.phoneNumber, user })
}
