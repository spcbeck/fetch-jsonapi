import { describe, expect, it } from "vitest";
import { relationshipPayload, resourcePayload, resourceRef } from "../src/index.js";

describe("payload builders", () => {
  it("builds resource identifiers and JSON:API create/update payloads", () => {
    const authorRef = resourceRef("people", "9");
    expect(authorRef).toEqual({ type: "people", id: "9" });

    const payload = resourcePayload({
      type: "articles",
      attributes: { title: "New Article" },
      relationships: {
        author: authorRef,
        tags: [resourceRef("tags", "1"), resourceRef("tags", "2")],
        sponsor: null,
        editor: relationshipPayload(resourceRef("people", "10"), { primary: true }),
        omitted: undefined,
      },
      meta: { draft: true },
    });

    expect(payload).toEqual({
      data: {
        type: "articles",
        attributes: { title: "New Article" },
        relationships: {
          author: { data: { type: "people", id: "9" } },
          tags: {
            data: [
              { type: "tags", id: "1" },
              { type: "tags", id: "2" },
            ],
          },
          sponsor: { data: null },
          editor: {
            data: { type: "people", id: "10" },
            meta: { primary: true },
          },
        },
        meta: { draft: true },
      },
    });
  });

  it("includes id and lid on update or client-generated payloads", () => {
    const patchBody = resourcePayload({
      type: "articles",
      id: "42",
      lid: "temp-1",
      attributes: { title: "Updated" },
    });

    expect(patchBody).toEqual({
      data: {
        type: "articles",
        id: "42",
        lid: "temp-1",
        attributes: { title: "Updated" },
      },
    });
  });
});
