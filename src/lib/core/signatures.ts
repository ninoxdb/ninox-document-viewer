import type { Annotation } from "../model/types";
import { CoreError } from "./errors";

/** The signature parts of an annotation: whether it is a signature, and its signing line. */
export function signatureOf(a: Annotation | undefined): string {
  if (a?.type !== "stamp") return NO_SIGNATURE;
  return JSON.stringify([a.isSignature === true, a.signingLine ?? null]);
}

/** {@link signatureOf} of an annotation that is no signature and has no signing line. */
export const NO_SIGNATURE = JSON.stringify([false, null]);

/**
 * Throws the error of the core's signature rule (owner decision, ADR 0018).
 *
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED`, always.
 */
export function refuseSignature(): never {
  throw new CoreError(
    "SIGNATURE_NOT_ALLOWED",
    "Handwritten signatures and signing lines can only be added by a user in the viewer",
  );
}
