import { describe, expect, it } from "vitest";
import {
  JsonApiProtocolError,
  isCollectionDocument,
  isMetaDocument,
  isSingleDocument,
  parseCollectionDocument,
  parseDocument,
  parseErrorDocument,
  parseSingleDocument,
} from "../src/index.js";

interface ArticleAttrs {
  readonly title: string;
  readonly wordCount: number;
}

function decodeArticle(attrs: Record<string, unknown>): ArticleAttrs {
  return {
    title: typeof attrs.title === "string" ? attrs.title : "Untitled",
    wordCount: typeof attrs.wordCount === "number" ? attrs.wordCount : 0,
  };
}

describe("parse & type guards", () => {
  it("parses single, null, collection, and meta-only documents", () => {
    const single = parseDocument({
      jsonapi: { version: "1.1" },
      data: {
        type: "articles",
        id: "1",
        attributes: { title: "Hello" },
      },
      meta: { total: 1 },
    });
    expect(isSingleDocument(single)).toBe(true);
    expect(isCollectionDocument(single)).toBe(false);

    const nullable = parseDocument({ data: null });
    expect(isSingleDocument(nullable)).toBe(true);
    if (isSingleDocument(nullable)) {
      expect(nullable.data).toBeNull();
    }

    const collection = parseDocument({
      data: [{ type: "articles", id: "1" }],
      links: {
        next: {
          href: "/articles?page[number]=2",
          title: "Next Page",
        },
      },
    });
    expect(isCollectionDocument(collection)).toBe(true);

    const metaOnly = parseDocument({
      meta: { deleted: true },
    });
    expect(isMetaDocument(metaOnly)).toBe(true);
  });

  it("decodes primary resource attributes into typed interfaces", () => {
    const single = parseSingleDocument(
      {
        data: {
          type: "articles",
          id: "7",
          attributes: { title: "Typed", wordCount: 420 },
        },
      },
      decodeArticle,
    );
    expect(single.data?.attributes).toEqual({ title: "Typed", wordCount: 420 });

    const collection = parseCollectionDocument(
      {
        data: [
          { type: "articles", id: "1", attributes: { title: "A", wordCount: 10 } },
          { type: "articles", id: "2" },
        ],
      },
      decodeArticle,
    );
    expect(collection.data[0]?.attributes).toEqual({ title: "A", wordCount: 10 });
    expect(collection.data[1]?.attributes).toEqual({ title: "Untitled", wordCount: 0 });
  });

  it("throws JsonApiProtocolError on invalid document shapes", () => {
    expect(() => parseDocument("not-an-object", 200)).toThrow(JsonApiProtocolError);
    expect(() => parseDocument({})).toThrow(JsonApiProtocolError);
    expect(() => parseDocument({ meta: {}, included: [] })).toThrow(JsonApiProtocolError);
    expect(() => parseDocument({ data: { type: "articles" } })).toThrow(JsonApiProtocolError);
    expect(() => parseSingleDocument({ data: [] })).toThrow(JsonApiProtocolError);
    expect(() => parseCollectionDocument({ data: { type: "a", id: "1" } })).toThrow(
      JsonApiProtocolError,
    );
  });

  it("validates error documents and returns null when non-conforming", () => {
    expect(parseErrorDocument({ errors: [] })).toBeNull();
    expect(parseErrorDocument({ errors: [{ status: 422 }] })).toBeNull();
    expect(parseErrorDocument({ message: "Not JSON:API" })).toBeNull();

    const parsed = parseErrorDocument({
      jsonapi: { version: "1.1" },
      errors: [{ status: "404", code: "not_found", detail: "Missing" }],
    });
    expect(parsed?.errors[0]?.code).toBe("not_found");
  });
});
