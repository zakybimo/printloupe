/** A problem the user can act on. The CLI prints the message without a stack trace. */
export class UserError extends Error {
  override name = 'UserError';
}
