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

## Standard Schema v1 (`Zod`, `Valibot`, `ArkType`, ...)

Pass any Standard Schema v1 compatible schema directly as `decode` with zero wrapper boilerplate. Invalid payloads throw `JsonApiValidationError` (subclass of `JsonApiProtocolError`) with structured `issues`, `resourceType`, and `resourceId`:

```ts
import { z } from "zod";
import { isJsonApiValidationError } from "@spbeck/fetch-jsonapi";

const ArticleSchema = z.object({
  title: z.string(),
  published: z.boolean().default(false),
});

try {
  const doc = await api.getOne("/articles/1", { decode: ArticleSchema });
  // doc.data?.attributes is { title: string; published: boolean }
} catch (err) {
  if (isJsonApiValidationError(err)) {
    console.error(err.resourceType, err.resourceId, err.issues);
  }
}
```

## Typed Hydration & Relationship Accessors

Pass a `decoders` map by resource `type` to decode `included` relationships once per resource (DAG-safe and stub-safe), and read relationships cleanly with `getRelatedOne` / `getRelatedMany`:

```ts
import { getRelatedMany, getRelatedOne, hydrateOne } from "@spbeck/fetch-jsonapi";

const hydrated = hydrateOne(doc, {
  decoders: {
    people: PersonSchema,
    comments: CommentSchema,
  },
});

const author = getRelatedOne(hydrated, "author", PersonSchema);
const comments = getRelatedMany(hydrated, "comments", CommentSchema);
```

## Async Pagination

Walk `links.next` automatically (string links or link objects) with cycle protection and optional `maxPages`:

```ts
for await (const page of api.paginate("/articles", {
  query: { page: { size: 20 } },
  decode: ArticleSchema,
  maxPages: 10,
})) {
  console.log(page.data);
}
```

## Pairing with `jsonapi-crystal`

| Concern | `jsonapi-crystal` (Server) | `@spbeck/fetch-jsonapi` (Client) |
| --- | --- | --- |
| Media type | `MediaTypeHandler` (`application/vnd.api+json`) | `Accept` & `Content-Type` headers |
| Query params | `QueryParams.from_request` + `#validate!` | `query: { include, fields, sort, filter, page }` |
| Compound docs | `Serializer` + `IncludeTree` + `ResourceRef` | `hydrateOne` / `hydrateMany` (handles missing refs cleanly) |
| Pagination | `PaginationLinks` (`first`, `prev`, `next`, `last`) | `client.follow(doc.links?.next)` / `client.paginate()` |
| Errors | `ErrorObject` (`source.pointer` / `source.parameter`) | `JsonApiError#fieldErrors()`, `byPointer()`, `byParameter()` |

## Development & Testing

```sh
npm ci
npm run typecheck
npm run build
npm test
```

## Contributing

Contributions and questions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, strict TypeScript conventions, and pull request steps, read our [Code of Conduct](CODE_OF_CONDUCT.md), or join [GitHub Discussions](https://github.com/spcbeck/fetch-jsonapi/discussions).

## License

MIT © [Sean Beck](LICENSE)
