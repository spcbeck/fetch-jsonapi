# @spbeck/fetch-jsonapi

Tiny, zero-dependency TypeScript client for **JSON:API v1.1** built on the standard Web `fetch` API.

Designed to work cleanly in browsers, Vite frontends, Node.js (>= 20.19), Deno, Bun, and Cloudflare Workers — and pairs naturally with [`jsonapi-crystal`](https://github.com/spcbeck/jsonapi-crystal) on the backend.

## Features

- **Zero runtime dependencies** — uses native `fetch`, `Headers`, and `URLSearchParams`.
- **Automatic media type negotiation** — sets `Accept: application/vnd.api+json` and `Content-Type: application/vnd.api+json` (on request bodies).
- **Spec-compliant query builder** — `include`, `fields`, `sort`, `filter`, `page`, and `extra` parameters.
- **Cycle-safe compound document hydration** — `hydrateOne` / `hydrateMany` resolve `included` relationships into clean nested trees without mutating raw documents.
- **Bring your own decoder** — pass a plain validator function, Zod schema, or Valibot schema via `decode` to turn `JsonObject` attributes into strict domain interfaces.
- **Form-ready error handling** — `JsonApiError#fieldErrors()` extracts RFC 6901 `/data/attributes/*` pointers into `Record<string, string[]>`.

## Installation

```sh
npm install @spbeck/fetch-jsonapi
```

## Quick Start

```ts
import {
  createJsonApiClient,
  hydrateOne,
  isJsonApiError,
  resourcePayload,
  resourceRef,
} from "@spbeck/fetch-jsonapi";

interface ArticleAttrs {
  readonly title: string;
  readonly body: string;
}

function decodeArticle(attrs: Record<string, unknown>): ArticleAttrs {
  return {
    title: typeof attrs.title === "string" ? attrs.title : "",
    body: typeof attrs.body === "string" ? attrs.body : "",
  };
}

const api = createJsonApiClient({
  baseUrl: "/api",
});

// Fetch a compound document with query parameters and decode attributes
const doc = await api.getOne("/articles/1", {
  query: {
    include: ["author", "comments.author"],
    fields: {
      articles: ["title", "body", "author", "comments"],
      people: ["name"],
    },
  },
  decode: decodeArticle,
});

// Resolve `included` resources into a cycle-safe tree
const article = hydrateOne(doc);
console.log(article?.attributes?.title);
console.log(article?.relationships.author);

// Create a resource with relationships
try {
  const created = await api.post(
    "/articles",
    resourcePayload({
      type: "articles",
      attributes: { title: "Hello JSON:API", body: "No ORM needed." },
      relationships: {
        author: resourceRef("people", "9"),
        tags: [resourceRef("tags", "crystal"), resourceRef("tags", "vite")],
      },
    }),
  );
  console.log(created?.data?.id);
} catch (err) {
  if (isJsonApiError(err)) {
    // Maps `/data/attributes/title` -> { title: ["must be present"] }
    console.error(err.status, err.fieldErrors());
  }
}
```

## Query Builder

```ts
import { buildQueryString, appendQuery } from "@spbeck/fetch-jsonapi";

const qs = buildQueryString({
  include: ["author", "comments.author"],
  fields: { articles: ["title"], people: ["name"] },
  sort: [{ field: "created_at", direction: "desc" }, "title"],
  filter: { status: "published", tag: ["crystal", "vite"] },
  page: { number: 2, size: 20 },
});

const url = appendQuery("/api/articles", { page: { cursor: "abc123" } });
```

## Pairing with `jsonapi-crystal`

| Concern | `jsonapi-crystal` (Server) | `@spbeck/fetch-jsonapi` (Client) |
| --- | --- | --- |
| Media type | `MediaTypeHandler` (`application/vnd.api+json`) | `Accept` & `Content-Type` headers |
| Query params | `QueryParams.from_request` + `#validate!` | `query: { include, fields, sort, filter, page }` |
| Compound docs | `Serializer` + `IncludeTree` + `ResourceRef` | `hydrateOne` / `hydrateMany` (handles missing refs cleanly) |
| Pagination | `PaginationLinks` (`first`, `prev`, `next`, `last`) | `client.follow(doc.links?.next)` |
| Errors | `ErrorObject` (`source.pointer` / `source.parameter`) | `JsonApiError#fieldErrors()`, `byPointer()`, `byParameter()` |

## License

MIT © [Sean Beck](LICENSE)
