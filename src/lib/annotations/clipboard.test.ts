import { describe, expect, it } from "vitest";
import { makePage, makeSquare } from "../../../tests/fixtures/factories";
import { copyAnnotations, pasteAnnotations } from "./clipboard";

const page = makePage({ id: "p1", width: 600, height: 800 });
const who = { author: "Me", authorId: "u-me", now: "2026-11-08T10:00:00.000Z" };

describe("pasteAnnotations", () => {
  it("shifts a paste onto the source page by 10 pt and keeps it on the page", () => {
    copyAnnotations([
      makeSquare({ id: "a", pageId: "p1", rect: [100, 100, 200, 200] }),
      makeSquare({ id: "edge", pageId: "p1", rect: [560, 0, 600, 40] }),
    ]);

    const [a, edge] = pasteAnnotations(page, who);

    expect(a.rect).toEqual([110, 90, 210, 190]);
    expect(edge.rect).toEqual([560, 0, 600, 40]);
    expect(a).toMatchObject({ author: "Me", authorId: "u-me", createdAt: who.now, pageId: "p1" });
    expect(a.id).not.toBe("a");
  });

  it("pastes onto another page at the same position", () => {
    copyAnnotations([makeSquare({ id: "a", pageId: "other", rect: [100, 100, 200, 200] })]);

    expect(pasteAnnotations(page, who)[0].rect).toEqual([100, 100, 200, 200]);
  });
});
