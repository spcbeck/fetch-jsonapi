import { describe, expect, it, vi } from "vitest";
import {
  JSONAPI_MEDIA_TYPE,
  JsonApiError,
  JsonApiProtocolError,
  JsonApiValidationError,
  createJsonApiClient,
  hydrateOne,
  resourcePayload,
  resourceRef,
  type FetchFn,
  type StandardSchemaV1,
} from "../src/index.js";

interface ArticleAttrs {
  readonly title: string;
}

function decodeArticle(attrs: Record<string, unknown>): ArticleAttrs {
  if (typeof attrs.title !== "string") {
    throw new Error("Expected string title");
  }
  return { title: attrs.title };
}

function jsonApiResponse(
  body: unknown,
  init: { status?: number; statusText?: string } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    ...(init.statusText !== undefined ? { statusText: init.statusText } : {}),
    headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
  });
}

describe("createJsonApiClient", () => {
  it("joins baseUrl cleanly, attaches JSON:API headers, and handles Crystal compound documents", async () => {
    const crystalDoc = {
      jsonapi: { version: "1.1" },
      data: {
        type: "articles",
        id: "1",
        attributes: { title: "Crystal + Vite" },
        relationships: {
          author: { data: { type: "people", id: "9" } },
        },
      },
      included: [
        {
          type: "people",
          id: "9",
          attributes: { name: "Sean" },
        },
      ],
      links: {
        self: "/api/articles/1",
        next: { href: "/api/articles/2" },
      },
    };

    const mockFetch = vi.fn<FetchFn>(async () => jsonApiResponse(crystalDoc));
    const seenResponses: number[] = [];

    const client = createJsonApiClient({
      baseUrl: "https://api.example.com/v1/",
      fetch: mockFetch,
      headers: { "X-Client": "vite-app" },
      credentials: "same-origin",
      onRequest: ({ headers }) => {
        headers.set("Authorization", "Bearer tok-123");
      },
      onResponse: (res) => {
        seenResponses.push(res.status);
      },
    });

    const doc = await client.getOne("/articles/1", {
      query: {
        include: ["author"],
        fields: { articles: ["title", "author"] },
      },
      decode: decodeArticle,
    });

    expect(doc.jsonapi?.version).toBe("1.1");
    expect(doc.data?.attributes?.title).toBe("Crystal + Vite");

    const hydrated = hydrateOne(doc);
    const author = hydrated?.relationships.author;
    expect(author && "attributes" in author ? author.attributes : null).toEqual({
      name: "Sean",
    });

    expect(seenResponses).toEqual([200]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const call = mockFetch.mock.calls[0];
    expect(call?.[0]).toBe(
      "https://api.example.com/v1/articles/1?include=author&fields%5Barticles%5D=title%2Cauthor",
    );

    const init = call?.[1];
    const sentHeaders = new Headers(init?.headers);
    expect(sentHeaders.get("Accept")).toBe(JSONAPI_MEDIA_TYPE);
    expect(sentHeaders.has("Content-Type")).toBe(false);
    expect(sentHeaders.get("Authorization")).toBe("Bearer tok-123");
    expect(sentHeaders.get("X-Client")).toBe("vite-app");
    expect(init?.credentials).toBe("same-origin");
  });

  it("supports getMany, post, patch, delete (204), and link following", async () => {
    const controller = new AbortController();
    const mockFetch = vi.fn<FetchFn>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (method === "GET" && url.endsWith("/articles")) {
        return jsonApiResponse({
          data: [{ type: "articles", id: "1", attributes: { title: "One" } }],
          links: { next: { href: "https://other.example.com/articles?page[number]=2" } },
        });
      }
      if (method === "GET" && url === "https://other.example.com/articles?page[number]=2") {
        return jsonApiResponse({
          data: [{ type: "articles", id: "2", attributes: { title: "Two" } }],
        });
      }
      if (method === "POST") {
        return jsonApiResponse(
          { data: { type: "articles", id: "10", attributes: { title: "Created" } } },
          { status: 201 },
        );
      }
      if (method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      if (method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });

    const client = createJsonApiClient({ baseUrl: "/api", fetch: mockFetch });

    const list = await client.getMany("/articles", { decode: decodeArticle });
    expect(list.data[0]?.attributes?.title).toBe("One");

    const nextPage = await client.follow(list.links?.next);
    expect(nextPage && "data" in nextPage && Array.isArray(nextPage.data) ? nextPage.data[0]?.id : null).toBe("2");
    expect(await client.follow(null)).toBeNull();
    expect(await client.follow(undefined)).toBeNull();

    const created = await client.post(
      "/articles",
      resourcePayload({
        type: "articles",
        attributes: { title: "Created" },
        relationships: { author: resourceRef("people", "9") },
      }),
      { decode: decodeArticle, signal: controller.signal },
    );
    expect(created?.data?.attributes?.title).toBe("Created");

    const postInit = mockFetch.mock.calls[2]?.[1];
    expect(new Headers(postInit?.headers).get("Content-Type")).toBe(JSONAPI_MEDIA_TYPE);
    expect(postInit?.signal).toBe(controller.signal);

    const patched = await client.patch(
      "/articles/10",
      resourcePayload({ type: "articles", id: "10", attributes: { title: "Updated" } }),
    );
    expect(patched).toBeNull();

    const deleted = await client.delete("/articles/10");
    expect(deleted).toBeNull();
  });

  it("throws JsonApiError for spec errors and plain non-JSON errors, and JsonApiProtocolError on bad 2xx JSON", async () => {
    const mockFetch = vi.fn<FetchFn>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/unprocessable")) {
        return jsonApiResponse(
          {
            jsonapi: { version: "1.1" },
            errors: [
              {
                status: "422",
                code: "blank",
                detail: "Title cannot be blank",
                source: { pointer: "/data/attributes/title" },
              },
            ],
          },
          { status: 422, statusText: "Unprocessable Entity" },
        );
      }
      if (url.endsWith("/bad-gateway")) {
        return new Response("Bad Gateway", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "Content-Type": "text/plain" },
        });
      }
      if (url.endsWith("/corrupt")) {
        return new Response("{not valid json", { status: 200 });
      }
      return new Response(null, { status: 204 });
    });

    const client = createJsonApiClient({ fetch: mockFetch });

    await expect(client.get("/unprocessable")).rejects.toBeInstanceOf(JsonApiError);
    try {
      await client.get("/unprocessable");
    } catch (err) {
      expect(err).toBeInstanceOf(JsonApiError);
      if (err instanceof JsonApiError) {
        expect(err.status).toBe(422);
        expect(err.fieldErrors()).toEqual({ title: ["Title cannot be blank"] });
      }
    }

    try {
      await client.get("/bad-gateway");
    } catch (err) {
      expect(err).toBeInstanceOf(JsonApiError);
      if (err instanceof JsonApiError) {
        expect(err.status).toBe(502);
        expect(err.message).toBe("Bad Gateway");
        expect(err.errors[0]?.status).toBe("502");
      }
    }

    await expect(client.get("/corrupt")).rejects.toBeInstanceOf(JsonApiProtocolError);
    await expect(client.get("/empty-204")).rejects.toBeInstanceOf(JsonApiProtocolError);
  });

  it("validates payloads with Standard Schema v1 across getOne, getMany, post, and patch", async () => {
    const schema: StandardSchemaV1<unknown, { readonly title: string }> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate(value) {
          if (
            typeof value === "object" &&
            value !== null &&
            "title" in value &&
            typeof value.title === "string" &&
            value.title.length > 0
          ) {
            return { value: { title: value.title.trim() } };
          }
          return { issues: [{ message: "title required", path: ["title"] }] };
        },
      },
    };

    const mockFetch = vi.fn<FetchFn>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      if (url.endsWith("/invalid")) {
        return jsonApiResponse({
          data: { type: "articles", id: "99", attributes: { title: "" } },
        });
      }
      if (method === "GET" && url.endsWith("/articles")) {
        return jsonApiResponse({
          data: [{ type: "articles", id: "1", attributes: { title: "  Clean  " } }],
        });
      }
      return jsonApiResponse({
        data: { type: "articles", id: "2", attributes: { title: "  Saved  " } },
      });
    });

    const client = createJsonApiClient({ fetch: mockFetch });

    const single = await client.getOne("/articles/2", { decode: schema });
    expect(single.data?.attributes?.title).toBe("Saved");

    const list = await client.getMany("/articles", { decode: schema });
    expect(list.data[0]?.attributes?.title).toBe("Clean");

    const created = await client.post("/articles", { data: { type: "articles" } }, { decode: schema });
    expect(created?.data?.attributes?.title).toBe("Saved");

    const updated = await client.patch("/articles/2", { data: { type: "articles", id: "2" } }, { decode: schema });
    expect(updated?.data?.attributes?.title).toBe("Saved");

    await expect(client.getOne("/invalid", { decode: schema })).rejects.toBeInstanceOf(
      JsonApiValidationError,
    );
  });

  it("paginates through links.next with decode, maxPages, signal/headers, and cycle detection", async () => {
    const controller = new AbortController();
    const calls: string[] = [];

    const schema: StandardSchemaV1<unknown, { readonly page: number }> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate(value) {
          if (typeof value === "object" && value !== null && "page" in value && typeof value.page === "number") {
            return { value: { page: value.page } };
          }
          return { issues: [{ message: "page required" }] };
        },
      },
    };

    const mockFetch = vi.fn<FetchFn>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push(url);
      expect(new Headers(init?.headers).get("X-Trace")).toBe("abc");
      expect(init?.signal).toBe(controller.signal);

      if (url === "/api/articles?page%5Bsize%5D=2") {
        return jsonApiResponse({
          data: [{ type: "articles", id: "1", attributes: { page: 1 } }],
          links: { next: "/articles?page[number]=2" },
        });
      }
      if (url === "/api/articles?page[number]=2") {
        return jsonApiResponse({
          data: [{ type: "articles", id: "2", attributes: { page: 2 } }],
          links: { next: { href: "https://cdn.example.com/articles?page=3" } },
        });
      }
      if (url === "https://cdn.example.com/articles?page=3") {
        return jsonApiResponse({
          data: [{ type: "articles", id: "3", attributes: { page: 3 } }],
          // Cycle pointing back to page 2
          links: { next: "/articles?page[number]=2" },
        });
      }
      return new Response(null, { status: 404 });
    });

    const client = createJsonApiClient({ baseUrl: "/api", fetch: mockFetch });

    // maxPages: 0 fetches nothing
    const emptyPages: number[] = [];
    for await (const page of client.paginate("/articles", {
      query: { page: { size: 2 } },
      headers: { "X-Trace": "abc" },
      signal: controller.signal,
      maxPages: 0,
    })) {
      emptyPages.push(page.data.length);
    }
    expect(emptyPages).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();

    // Full pagination stops cleanly on cyclic links.next
    const collected: number[] = [];
    for await (const page of client.paginate("/articles", {
      query: { page: { size: 2 } },
      headers: { "X-Trace": "abc" },
      signal: controller.signal,
      decode: schema,
    })) {
      for (const item of page.data) {
        if (item.attributes !== undefined) {
          collected.push(item.attributes.page);
        }
      }
    }
    expect(collected).toEqual([1, 2, 3]);
    expect(calls).toEqual([
      "/api/articles?page%5Bsize%5D=2",
      "/api/articles?page[number]=2",
      "https://cdn.example.com/articles?page=3",
    ]);

    // maxPages caps total fetched pages
    calls.length = 0;
    const capped: string[] = [];
    for await (const page of client.paginate("/articles", {
      query: { page: { size: 2 } },
      headers: { "X-Trace": "abc" },
      signal: controller.signal,
      maxPages: 2,
    })) {
      for (const item of page.data) {
        capped.push(item.id);
      }
    }
    expect(capped).toEqual(["1", "2"]);
    expect(calls).toHaveLength(2);
  });
});
