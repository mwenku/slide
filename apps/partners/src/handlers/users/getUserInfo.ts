import { UserInfoParams, ValidationError, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { MtnClient } from '../../clients/mtnClient'

export async function getUserInfo(phoneNumber: unknown, mtnClient: Pick<MtnClient, 'getBasicUserInfo'>) {
    const input = validateInput(UserInfoParams, { phoneNumber })
    if (!input.phoneNumber.startsWith('26076') && !input.phoneNumber.startsWith('26096')) {
        throw new ValidationError({ phoneNumber: ['Unsupported mobile operator'] })
    }
    const user = await mtnClient.getBasicUserInfo(input.phoneNumber)
    return successResponse({ operator: 'mtn' as const, phoneNumber: input.phoneNumber, user })
}
