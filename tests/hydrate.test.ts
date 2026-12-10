import { describe, expect, it, vi } from "vitest";
import {
  JsonApiProtocolError,
  getRelatedMany,
  getRelatedOne,
  hydrateMany,
  hydrateOne,
  hydrateResource,
  indexIncluded,
  isHydratedResource,
  resolveRelationship,
  type JsonApiCollectionDocument,
  type JsonApiSingleDocument,
  type StandardSchemaV1,
} from "../src/index.js";

describe("compound document hydration", () => {
  it("hydrates nested relationships and shared DAG nodes across branches", () => {
    const doc: JsonApiSingleDocument = {
      data: {
        type: "articles",
        id: "1",
        attributes: { title: "JSON:API Without an ORM" },
        relationships: {
          author: { data: { type: "people", id: "9" } },
          comments: {
            data: [
              { type: "comments", id: "5" },
              { type: "comments", id: "12" },
            ],
          },
          self_only_links: { links: { related: "/articles/1/tags" } },
          empty_rel: { data: null },
        },
      },
      included: [
        {
          type: "people",
          id: "9",
          attributes: { name: "Sean" },
        },
        {
          type: "comments",
          id: "5",
          attributes: { body: "First!" },
          relationships: {
            author: { data: { type: "people", id: "9" } },
          },
        },
        {
          type: "comments",
          id: "12",
          attributes: { body: "Second!" },
          relationships: {
            author: { data: { type: "people", id: "9" } },
          },
        },
      ],
    };

    const hydrated = hydrateOne(doc);
    expect(hydrated).not.toBeNull();
    expect(hydrated?.attributes).toEqual({ title: "JSON:API Without an ORM" });
    expect(hydrated?.relationships.empty_rel).toBeNull();
    expect("self_only_links" in (hydrated?.relationships ?? {})).toBe(false);

    const author = hydrated?.relationships.author;
    expect(author && !Array.isArray(author)).toBe(true);
    if (author && "attributes" in author) {
      expect(author.attributes).toEqual({ name: "Sean" });
    }

    const comments = hydrated?.relationships.comments;
    expect(Array.isArray(comments)).toBe(true);
    if (Array.isArray(comments)) {
      expect(comments).toHaveLength(2);
      const firstAuthor = comments[0]?.relationships.author;
      const secondAuthor = comments[1]?.relationships.author;
      expect(firstAuthor && "attributes" in firstAuthor ? firstAuthor.attributes : null).toEqual({
        name: "Sean",
      });
      expect(secondAuthor && "attributes" in secondAuthor ? secondAuthor.attributes : null).toEqual({
        name: "Sean",
      });
    }
  });

  it("handles mutual cycles without infinite recursion and remains JSON.stringify-safe", () => {
    const doc: JsonApiSingleDocument = {
      data: {
        type: "articles",
        id: "1",
        attributes: { title: "Cyclic Post" },
        relationships: {
          author: { data: { type: "people", id: "9" } },
        },
      },
      included: [
        {
          type: "articles",
          id: "1",
          attributes: { title: "Cyclic Post" },
          relationships: {
            author: { data: { type: "people", id: "9" } },
          },
        },
        {
          type: "people",
          id: "9",
          attributes: { name: "Ada" },
          relationships: {
            featured_article: { data: { type: "articles", id: "1" } },
          },
        },
      ],
    };

    const hydrated = hydrateOne(doc);
    expect(hydrated).not.toBeNull();
    expect(() => JSON.stringify(hydrated)).not.toThrow();

    const author = hydrated?.relationships.author;
    if (author && "relationships" in author) {
      const backRef = author.relationships.featured_article;
      expect(backRef && "id" in backRef ? backRef.id : null).toBe("1");
      expect(backRef && "attributes" in backRef ? backRef.attributes : null).toEqual({
        title: "Cyclic Post",
      });
      expect(backRef && "relationships" in backRef ? backRef.relationships : null).toEqual({});
    }
  });

  it("emits non-hollow stubs for missing included refs (ResourceRef pattern) and handles colons in IDs", () => {
    const doc: JsonApiCollectionDocument = {
      data: [
        {
          type: "articles",
          id: "urn:article:1",
          relationships: {
            author: {
              data: {
                type: "people",
                id: "urn:person:42",
                meta: { role: "guest" },
              },
            },
          },
        },
      ],
      included: [
        {
          type: "people",
          id: "urn:person:99",
          attributes: { name: "Other" },
        },
      ],
    };

    const items = hydrateMany(doc);
    expect(items).toHaveLength(1);
    const author = items[0]?.relationships.author;
    expect(author).toEqual({
      type: "people",
      id: "urn:person:42",
      meta: { role: "guest" },
      relationships: {},
    });

    const index = indexIncluded(doc.included);
    expect(
      resolveRelationship({ data: { type: "people", id: "urn:person:99" } }, index),
    ).toEqual({
      type: "people",
      id: "urn:person:99",
      attributes: { name: "Other" },
    });

    expect(hydrateOne({ data: null })).toBeNull();
    expect(hydrateResource({ type: "tags", id: "a:b" }).id).toBe("a:b");
  });

  it("decodes included resources once per DAG node with decoders map and cycle safety", () => {
    const decodePerson = vi.fn((attrs: Record<string, unknown>) => ({
      kind: "person" as const,
      name: typeof attrs.name === "string" ? attrs.name.toUpperCase() : "UNKNOWN",
    }));

    const commentSchema: StandardSchemaV1<unknown, { readonly kind: "comment"; readonly body: string }> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate(value) {
          if (typeof value === "object" && value !== null && "body" in value && typeof value.body === "string") {
            return { value: { kind: "comment" as const, body: value.body } };
          }
          return { issues: [{ message: "body required" }] };
        },
      },
    };

    const doc: JsonApiSingleDocument = {
      data: {
        type: "articles",
        id: "1",
        attributes: { title: "Main" },
        relationships: {
          author: { data: { type: "people", id: "9" } },
          comments: {
            data: [
              { type: "comments", id: "5" },
              { type: "comments", id: "6" },
            ],
          },
          missing_editor: { data: { type: "people", id: "404" } },
        },
      },
      included: [
        {
          type: "people",
          id: "9",
          attributes: { name: "Ada" },
          relationships: {
            featured: { data: { type: "articles", id: "1" } },
          },
        },
        {
          type: "comments",
          id: "5",
          attributes: { body: "One" },
          relationships: { author: { data: { type: "people", id: "9" } } },
        },
        {
          type: "comments",
          id: "6",
          attributes: { body: "Two" },
          relationships: { author: { data: { type: "people", id: "9" } } },
        },
        {
          type: "articles",
          id: "1",
          attributes: { title: "Main" },
          relationships: {
            author: { data: { type: "people", id: "9" } },
          },
        },
      ],
    };

    type HydratedRel =
      | { readonly kind: "person"; readonly name: string }
      | { readonly kind: "comment"; readonly body: string };

    const hydrated = hydrateOne(doc, {
      decoders: {
        people: (attrs): HydratedRel => decodePerson(attrs),
        comments: commentSchema,
      },
    });
    expect(isHydratedResource(hydrated)).toBe(true);
    expect(isHydratedResource({ type: "only-type" })).toBe(false);
    // people:9 appears via article.author, comment:5.author, comment:6.author, and cycle back-edge,
    // plus missing_editor stub must NOT invoke decodePerson
    expect(decodePerson).toHaveBeenCalledTimes(1);

    const author = getRelatedOne(hydrated, "author");
    expect(author?.attributes).toEqual({ kind: "person", name: "ADA" });
    const featured = getRelatedOne(author, "featured");
    expect(featured?.attributes).toEqual({ title: "Main" });

    const missingEditor = getRelatedOne(hydrated, "missing_editor", decodePerson);
    expect(missingEditor).toEqual({
      type: "people",
      id: "404",
      relationships: {},
    });
    expect(decodePerson).toHaveBeenCalledTimes(1);

    const comments = getRelatedMany(hydrated, "comments");
    expect(comments.map((c) => c.attributes)).toEqual([
      { kind: "comment", body: "One" },
      { kind: "comment", body: "Two" },
    ]);

    const fromMany = hydrateMany(
      { data: doc.data ? [doc.data] : [], ...(doc.included ? { included: doc.included } : {}) },
      { decoders: { people: decodePerson } },
    );
    expect(fromMany).toHaveLength(1);
    const directHydrated = doc.data ? hydrateResource(doc.data, doc.included, { decoders: { comments: commentSchema } }) : null;
    expect(getRelatedMany(directHydrated, "comments")).toHaveLength(2);
  });

  it("supports getRelatedOne and getRelatedMany with null guards, decoders, and shape checks", () => {
    const doc: JsonApiSingleDocument = {
      data: {
        type: "articles",
        id: "1",
        relationships: {
          author: { data: { type: "people", id: "9" } },
          sponsor: { data: null },
          tags: {
            data: [
              { type: "tags", id: "1" },
              { type: "tags", id: "2" },
            ],
          },
        },
      },
      included: [
        { type: "people", id: "9", attributes: { name: "Grace" } },
        { type: "tags", id: "1", attributes: { label: "crystal" } },
      ],
    };

    const tagSchema: StandardSchemaV1<unknown, { readonly label: string }> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate(value) {
          if (typeof value === "object" && value !== null && "label" in value && typeof value.label === "string") {
            return { value: { label: value.label.toUpperCase() } };
          }
          return { issues: [{ message: "label required" }] };
        },
      },
    };

    const hydrated = hydrateOne(doc);
    expect(getRelatedOne(null, "author")).toBeNull();
    expect(getRelatedOne(undefined, "author")).toBeNull();
    expect(getRelatedOne(hydrated, "sponsor")).toBeNull();
    expect(getRelatedOne(hydrated, "nonexistent")).toBeNull();
    expect(getRelatedMany(null, "tags")).toEqual([]);
    expect(getRelatedMany(hydrated, "sponsor")).toEqual([]);

    const author = getRelatedOne(hydrated, "author", (attrs) => ({
      displayName: typeof attrs.name === "string" ? attrs.name : "",
    }));
    expect(author?.attributes?.displayName).toBe("Grace");

    const tags = getRelatedMany(hydrated, "tags", tagSchema);
    expect(tags[0]?.attributes?.label).toBe("CRYSTAL");
    expect(tags[1]?.attributes).toBeUndefined();

    expect(() => getRelatedOne(hydrated, "tags")).toThrow(JsonApiProtocolError);
    expect(() => getRelatedMany(hydrated, "author")).toThrow(JsonApiProtocolError);
  });
});
