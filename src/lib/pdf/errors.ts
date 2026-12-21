/** Thrown when a PDF needs a password or the given password is wrong. */
export class PdfPasswordError extends Error {
  constructor(readonly incorrect: boolean) {
    super(incorrect ? "Incorrect password" : "Password required");
    this.name = "PdfPasswordError";
  }
}

/**
 * Turns pdf.js' `PasswordException` into a {@link PdfPasswordError}; other errors pass unchanged.
 *
 * @param error - What pdf.js rejected with.
 * @param incorrectCode - pdf.js `PasswordResponses.INCORRECT_PASSWORD`.
 * @returns The error to throw.
 */
export function passwordError(error: unknown, incorrectCode: number): unknown {
  if (error instanceof Error && error.name === "PasswordException") {
    const code = (error as Error & { code?: number }).code;
    return new PdfPasswordError(code === incorrectCode);
  }
  return error;
}
