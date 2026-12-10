import { describe, expect, it } from "vitest";
import {
  JsonApiProtocolError,
  JsonApiValidationError,
  formatStandardSchemaIssues,
  isJsonApiProtocolError,
  isJsonApiValidationError,
  isStandardSchema,
  parseCollectionDocument,
  parseSingleDocument,
  runAttributesDecoder,
  runDecoderOnUnknown,
  type StandardSchemaV1,
} from "../src/index.js";

interface ArticleInput {
  readonly title: string;
}

interface ArticleOutput {
  readonly title: string;
  readonly slug: string;
}

const articleSchema: StandardSchemaV1<ArticleInput, ArticleOutput> = {
  "~standard": {
    version: 1,
    vendor: "test-validator",
    types: {
      input: { title: "" },
      output: { title: "", slug: "" },
    },
    validate(value) {
      if (typeof value !== "object" || value === null) {
        return { issues: [{ message: "Expected object" }] };
      }
      if (!("title" in value) || typeof value.title !== "string" || value.title.length === 0) {
        return {
          issues: [
            {
              message: "title must be a non-empty string",
              path: ["attributes", { key: "title" }, 0],
            },
          ],
        };
      }
      return {
        value: {
          title: value.title,
          slug: value.title.toLowerCase().replace(/\s+/g, "-"),
        },
      };
    },
  },
};

const asyncSchema: StandardSchemaV1<unknown, string> = {
  "~standard": {
    version: 1,
    vendor: "async-validator",
    async validate() {
      return { value: "ok" };
    },
  },
};

describe("Standard Schema v1 support", () => {
  it("recognizes valid Standard Schema v1 objects and rejects non-schemas", () => {
    expect(isStandardSchema(articleSchema)).toBe(true);
    expect(isStandardSchema(() => ({}))).toBe(false);
    expect(isStandardSchema(null)).toBe(false);
    expect(isStandardSchema({ "~standard": { version: 2, vendor: "x", validate: () => ({}) } })).toBe(
      false,
    );
  });

  it("decodes single and collection documents with a Standard Schema v1 schema", () => {
    const single = parseSingleDocument(
      {
        data: {
          type: "articles",
          id: "1",
          attributes: { title: "Hello World" },
        },
      },
      articleSchema,
    );
    expect(single.data?.attributes).toEqual({
      title: "Hello World",
      slug: "hello-world",
    });

    const collection = parseCollectionDocument(
      {
        data: [
          { type: "articles", id: "1", attributes: { title: "First Post" } },
          { type: "articles", id: "2", attributes: { title: "Second Post" } },
        ],
      },
      articleSchema,
    );
    expect(collection.data[1]?.attributes?.slug).toBe("second-post");
  });

  it("throws JsonApiValidationError with formatted issue paths and resource context", () => {
    expect(
      formatStandardSchemaIssues([
        { message: "required", path: ["nested", { key: "title" }, 0] },
        { message: "invalid" },
      ]),
    ).toBe("nested.title.0: required; invalid");

    try {
      parseSingleDocument(
        {
          data: {
            type: "articles",
            id: "42",
            attributes: { title: "" },
          },
        },
        articleSchema,
        200,
      );
      expect.unreachable("Expected JsonApiValidationError");
    } catch (err) {
      expect(isJsonApiValidationError(err)).toBe(true);
      expect(isJsonApiProtocolError(err)).toBe(true);
      expect(err).toBeInstanceOf(JsonApiValidationError);
      expect(err).toBeInstanceOf(JsonApiProtocolError);
      if (isJsonApiValidationError(err)) {
        expect(err.resourceType).toBe("articles");
        expect(err.resourceId).toBe("42");
        expect(err.status).toBe(200);
        expect(err.issues).toHaveLength(1);
        expect(err.message).toContain("articles:42");
        expect(err.message).toContain("attributes.title.0: title must be a non-empty string");
      }
    }
  });

  it("rejects async Standard Schema validators and non-object function decoder inputs", () => {
    expect(() =>
      runAttributesDecoder(asyncSchema, { title: "Hi" }, { type: "articles", id: "1" }),
    ).toThrow(JsonApiProtocolError);

    expect(() =>
      runDecoderOnUnknown((attrs) => attrs, "not-an-object", { status: 200 }),
    ).toThrow(JsonApiProtocolError);
  });
});
