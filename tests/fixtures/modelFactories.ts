import type { Reply, UserAttachment, UserBookmark } from "../../src/lib/model/types";

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;

/** A reply in an annotation thread with a fixed timestamp. */
export function makeReply(overrides: Partial<Reply> = {}): Reply {
  return {
    id: nextId("reply"),
    author: "Test User",
    contents: "Synthetic reply",
    createdAt: "2026-01-02T09:00:00.000Z",
    ...overrides,
  };
}

/** A user bookmark on `page-1`. */
export function makeBookmark(overrides: Partial<UserBookmark> = {}): UserBookmark {
  return {
    id: nextId("bookmark"),
    pageId: "page-1",
    title: "Synthetic bookmark",
    createdAt: "2026-01-02T09:00:00.000Z",
    ...overrides,
  };
}

/** A user attachment whose bytes live under a synthetic source key. */
export function makeAttachment(overrides: Partial<UserAttachment> = {}): UserAttachment {
  return {
    id: nextId("attachment"),
    name: "notes.txt",
    mimeType: "text/plain",
    description: "",
    relationship: "Unspecified",
    sourceKey: nextId("source"),
    createdAt: "2026-01-02T09:00:00.000Z",
    ...overrides,
  };
}
