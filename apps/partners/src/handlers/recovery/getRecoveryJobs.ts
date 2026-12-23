import { GetRecoveryJobsQueryParams, decodeCursor, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { RecoveryRepository } from '../../async/recoveryRepository'

export async function getRecoveryJobs(query: unknown, repository: RecoveryRepository) {
    const input = validateInput(GetRecoveryJobsQueryParams, query)
    const cursor = decodeCursor(input.cursor)
    const records = await repository.list(input.limit + 1, cursor)
    const { items: jobs, ...pagination } = paginate(records, input.limit)
    return successResponse({ jobs, ...pagination })
}
