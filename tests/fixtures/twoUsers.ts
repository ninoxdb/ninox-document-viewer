/**
 * Synthetic two-user documents for comment ownership, answered-edit warnings and mentions.
 * Annotations carry the author name in `/T` and, when given, the user id in the private
 * `/NdvAuthorId` key the viewer writes for hosts. Used by component tests and the Playwright suite.
 */
import { PDFDocument, PDFString, type PDFRef } from "@cantoo/pdf-lib";

/** Workspace users as a host passes them in the `users` prop. */
export const USERS = {
  anna: { id: "u-anna", name: "Anna Berg" },
  ben: { id: "u-ben", name: "Ben Kraus" },
  carla: { id: "u-carla", name: "Carla Diaz" },
} as const;

/** All {@link USERS} as a `users` prop value. */
export const USER_LIST = [USERS.anna, USERS.ben, USERS.carla];

/** One reply of a {@link FixtureAnnotation}. */
export interface FixtureReply {
  id: string;
  author: string;
  authorId?: string;
  contents: string;
}

/** One rectangle annotation in a {@link buildTwoUserPdf} document. */
export interface FixtureAnnotation {
  id: string;
  author: string;
  authorId?: string;
  contents: string;
  /** PDF user space, origin bottom left, page {@link PAGE_SIZE}. */
  rect: [number, number, number, number];
  replies?: FixtureReply[];
}

/** Page size of {@link buildTwoUserPdf} documents. */
export const PAGE_SIZE = { width: 595.28, height: 841.89 } as const;

/** Texts of {@link DEFAULT_ANNOTATIONS}, so specs can find the comment cards. */
export const TWO_USER_TEXTS = {
  own: "Anna's own rectangle",
  other: "Ben's rectangle, please check @Anna Berg.",
  answered: "Anna's answered rectangle",
  answer: "Thanks @Anna Berg, looks good",
  nearMiss: "Ask @Anna Bergmann about it",
} as const;

/**
 * Viewed as Anna (`u-anna`): one own comment without replies, one of Ben that mentions Anna in
 * its text, one own comment Ben answered with a mention of Anna, and one of Ben that mentions a
 * different name starting with Anna's.
 */
export const DEFAULT_ANNOTATIONS: FixtureAnnotation[] = [
  {
    id: "own-square",
    author: USERS.anna.name,
    authorId: USERS.anna.id,
    contents: TWO_USER_TEXTS.own,
    rect: [60, 640, 200, 740],
  },
  {
    id: "other-square",
    author: USERS.ben.name,
    authorId: USERS.ben.id,
    contents: TWO_USER_TEXTS.other,
    rect: [300, 640, 440, 740],
  },
  {
    id: "answered-square",
    author: USERS.anna.name,
    authorId: USERS.anna.id,
    contents: TWO_USER_TEXTS.answered,
    rect: [60, 440, 200, 540],
    replies: [
      {
        id: "answer-reply",
        author: USERS.ben.name,
        authorId: USERS.ben.id,
        contents: TWO_USER_TEXTS.answer,
      },
    ],
  },
  {
    id: "near-miss-square",
    author: USERS.ben.name,
    authorId: USERS.ben.id,
    contents: TWO_USER_TEXTS.nearMiss,
    rect: [300, 440, 440, 540],
  },
];

/**
 * Centre of a fixture annotation as fractions of the page (0,0 = top left), for pointer input.
 *
 * @param annotation - Annotation of the document.
 * @returns `[x, y]` fractions of the page width and height.
 */
export function centerOf(annotation: FixtureAnnotation): [number, number] {
  const [x1, y1, x2, y2] = annotation.rect;
  return [(x1 + x2) / 2 / PAGE_SIZE.width, 1 - (y1 + y2) / 2 / PAGE_SIZE.height];
}

/**
 * One-page PDF with the given rectangles, their comments and replies (`/IRT` text annotations).
 *
 * @param annotations - Annotations to embed; defaults to {@link DEFAULT_ANNOTATIONS}.
 * @returns The saved PDF bytes.
 */
export async function buildTwoUserPdf(
  annotations: FixtureAnnotation[] = DEFAULT_ANNOTATIONS,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_SIZE.width, PAGE_SIZE.height]);
  const add = (entries: Record<string, unknown>): PDFRef => {
    const ref = doc.context.register(
      doc.context.obj({ Type: "Annot", P: page.ref, F: 4, ...entries } as never),
    );
    page.node.addAnnot(ref);
    return ref;
  };
  const authorId = (id: string | undefined) => (id ? { NdvAuthorId: PDFString.of(id) } : {});
  for (const a of annotations) {
    const parent = add({
      Subtype: "Square",
      NM: PDFString.of(a.id),
      Rect: a.rect,
      C: [0.89, 0.26, 0.2],
      BS: { W: 2 },
      T: PDFString.of(a.author),
      Contents: PDFString.of(a.contents),
      ...authorId(a.authorId),
    });
    for (const r of a.replies ?? []) {
      add({
        Subtype: "Text",
        NM: PDFString.of(r.id),
        Rect: [a.rect[2], a.rect[3] - 24, a.rect[2] + 24, a.rect[3]],
        Name: "Comment",
        IRT: parent,
        T: PDFString.of(r.author),
        Contents: PDFString.of(r.contents),
        ...authorId(r.authorId),
      });
    }
  }
  return doc.save({ useObjectStreams: false });
}
