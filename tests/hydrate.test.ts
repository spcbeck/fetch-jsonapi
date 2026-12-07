import { describe, expect, it } from "vitest";
import {
  hydrateMany,
  hydrateOne,
  hydrateResource,
  indexIncluded,
  resolveRelationship,
  type JsonApiCollectionDocument,
  type JsonApiSingleDocument,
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
});
