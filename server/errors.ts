/** Something the person using the page can fix. Its message is written for them, so forms show it as it is. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

export class UnauthorizedRoleError extends Error {
  constructor(message: string = "Unauthorized role") {
    super(message);
    this.name = "UnauthorizedRoleError";
  }
}

export class ForbiddenError extends Error {
  constructor(message: string = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}
export class WebhookVerificationError extends Error {
  constructor(message: string = "Webhook verification failed") {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

export class IdentitySyncError extends Error {
  constructor(message: string = "Identity sync failed") {
    super(message);
    this.name = "IdentitySyncError";
  }
}
