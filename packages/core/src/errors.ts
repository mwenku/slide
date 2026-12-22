export class ApplicationError extends Error {
    constructor(
        readonly statusCode: number,
        message: string,
    ) {
        super(message)
    }
}

export class ValidationError extends ApplicationError {
    constructor(readonly validationErrors: Record<string, string[]>) {
        super(400, 'Validation error')
    }
}

export class NotFoundError extends ApplicationError {
    constructor() {
        super(404, 'Not found')
    }
}

export class ForbiddenError extends ApplicationError {
    constructor() {
        super(403, 'Forbidden')
    }
}

export class ConflictError extends ApplicationError {
    constructor(message = 'Concurrent change; retry the request') {
        super(409, message)
    }
}

export class ServiceUnavailableError extends ApplicationError {
    constructor(message = 'Service unavailable') {
        super(503, message)
    }
}
