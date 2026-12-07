import { describe, expect, it } from "vitest";
import { appendQuery, buildQueryParams, buildQueryString } from "../src/index.js";

describe("query builder", () => {
  it("serializes include, sparse fieldsets, sort, filter, page, and extra parameters", () => {
    const params = buildQueryParams({
      include: [" author ", "", "comments.author"],
      fields: {
        articles: ["title", "body"],
        people: [],
        ignored: undefined,
      },
      sort: [
        { field: "created_at", direction: "desc" },
        { field: "-priority", direction: "desc" },
        { field: "-pinned", direction: "asc" },
        "title",
        "   ",
      ],
      filter: {
        status: "published",
        tag: ["crystal", "vite"],
        published: true,
        skipped: undefined,
      },
      page: {
        number: 2,
        size: 25,
        cursor: "opaque-token",
        unused: undefined,
      },
      extra: {
        locale: "en-US",
        preview: false,
        empty: undefined,
      },
    });

    expect(params.get("include")).toBe("author,comments.author");
    expect(params.get("fields[articles]")).toBe("title,body");
    expect(params.get("fields[people]")).toBe("");
    expect(params.has("fields[ignored]")).toBe(false);
    expect(params.get("sort")).toBe("-created_at,-priority,pinned,title");
    expect(params.get("filter[status]")).toBe("published");
    expect(params.get("filter[tag]")).toBe("crystal,vite");
    expect(params.get("filter[published]")).toBe("true");
    expect(params.has("filter[skipped]")).toBe(false);
    expect(params.get("page[number]")).toBe("2");
    expect(params.get("page[size]")).toBe("25");
    expect(params.get("page[cursor]")).toBe("opaque-token");
    expect(params.has("page[unused]")).toBe(false);
    expect(params.get("locale")).toBe("en-US");
    expect(params.get("preview")).toBe("false");
    expect(params.has("empty")).toBe(false);
  });

  it("returns an empty query string when no params serialize", () => {
    expect(buildQueryString({ include: [], sort: ["  "] })).toBe("");
  });

  it("appends query params cleanly while preserving existing query parameters and hash fragments", () => {
    expect(appendQuery("/api/articles")).toBe("/api/articles");
    expect(appendQuery("/api/articles", {})).toBe("/api/articles");

    expect(appendQuery("/api/articles#top", { include: ["author"] })).toBe(
      "/api/articles?include=author#top",
    );

    expect(
      appendQuery("/api/articles?draft=1#list", {
        page: { number: 3 },
      }),
    ).toBe("/api/articles?draft=1&page%5Bnumber%5D=3#list");

    expect(appendQuery("/api/articles?", { sort: ["-id"] })).toBe(
      "/api/articles?sort=-id",
    );
  });
});
