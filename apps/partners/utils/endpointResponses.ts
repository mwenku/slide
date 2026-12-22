export function successResponse<Data>(data: Data) {
    return { message: 'Ok', data }
}

export function internalError() {
    return { message: 'Internal error' }
}
