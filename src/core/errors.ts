/** A problem the user can act on. The CLI prints the message without a stack trace. */
export class UserError extends Error {
  override name = 'UserError';
}

/** What to tell the user: a UserError in its own words, which may name a path, and only the first line of anything else. */
export function errorMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;
  return withoutFolders(error instanceof Error ? error.message : String(error));
}

/** The first line of an unexpected error, with files named but not where they are stored. */
export function withoutFolders(message: string): string {
  const [line = ''] = message.split('\n');
  return line.replace(/(['"])(?:file:\/\/|[a-z]:)?[\\/][^'"]*[\\/]([^'"]*)\1/gi, '$1$2$1').replace(/(?<![\w:/])(?:file:\/\/\/?)?(?:[a-z]:)?[\\/](?:[^\s\\/'"()]+[\\/])+/gi, '').trim();
}
