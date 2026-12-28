/** An error that becomes an HTTP response. The body keeps the shape clients already know: `{ statusCode, message, error }`. */
export class HttpException extends Error {
  constructor(
    message: string | string[],
    readonly status: number,
    readonly error?: string,
  ) {
    super(Array.isArray(message) ? message.join("; ") : message);
    this.body = { statusCode: status, message, error: error ?? STATUS_TEXT[status] ?? "Error" };
  }

  readonly body: { statusCode: number; message: string | string[]; error: string };
}

const STATUS_TEXT: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Payload Too Large",
  429: "Too Many Requests",
  500: "Internal Server Error",
};

export class BadRequestException extends HttpException {
  constructor(message: string | string[] = "Bad Request") {
    super(message, 400);
  }
}
export class UnauthorizedException extends HttpException {
  constructor(message = "Unauthorized") {
    super(message, 401);
  }
}
export class ForbiddenException extends HttpException {
  constructor(message = "Forbidden") {
    super(message, 403);
  }
}
export class NotFoundException extends HttpException {
  constructor(message = "Not Found") {
    super(message, 404);
  }
}
export class ConflictException extends HttpException {
  constructor(message = "Conflict") {
    super(message, 409);
  }
}
