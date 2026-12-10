import { JsonApiError, JsonApiProtocolError } from "./errors.js";
import {
  isRecord,
  parseCollectionDocument,
  parseDocument,
  parseErrorDocument,
  parseSingleDocument,
} from "./parse.js";
import { appendQuery, type JsonApiQueryParams } from "./query.js";
import {
  JSONAPI_MEDIA_TYPE,
  type AttributesDecoder,
  type JsonApiCollectionDocument,
  type JsonApiDocument,
  type JsonApiLink,
  type JsonApiSingleDocument,
  type JsonObject,
} from "./types.js";

export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface JsonApiRequestContext {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body?: string;
}

export interface JsonApiClientOptions {
  readonly baseUrl?: string;
  readonly fetch?: FetchFn;
  readonly headers?: HeadersInit;
  readonly credentials?: RequestCredentials;
  readonly onRequest?: (context: JsonApiRequestContext) => void | Promise<void>;
  readonly onResponse?: (response: Response) => void | Promise<void>;
}

export interface JsonApiRequestOptions {
  readonly query?: JsonApiQueryParams;
  readonly headers?: HeadersInit;
  readonly signal?: AbortSignal;
  readonly credentials?: RequestCredentials;
}

export interface JsonApiDecodeOptions<TAttrs> extends JsonApiRequestOptions {
  readonly decode: AttributesDecoder<TAttrs>;
}

export interface JsonApiPaginateOptions extends JsonApiRequestOptions {
  readonly maxPages?: number;
}

export interface JsonApiPaginateDecodeOptions<TAttrs> extends JsonApiPaginateOptions {
  readonly decode: AttributesDecoder<TAttrs>;
}

export interface JsonApiResponse<T> {
  readonly status: number;
  readonly headers: Headers;
  readonly response: Response;
  readonly document: T;
}

export interface JsonApiClient {
  request(
    method: string,
    path: string,
    options?: JsonApiRequestOptions & { readonly body?: unknown },
  ): Promise<JsonApiResponse<JsonApiDocument | null>>;

  get(path: string, options?: JsonApiRequestOptions): Promise<JsonApiDocument>;

  getOne<TAttrs>(
    path: string,
    options: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs>>;
  getOne(
    path: string,
    options?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject>>;

  getMany<TAttrs>(
    path: string,
    options: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiCollectionDocument<TAttrs>>;
  getMany(
    path: string,
    options?: JsonApiRequestOptions,
  ): Promise<JsonApiCollectionDocument<JsonObject>>;

  post<TAttrs>(
    path: string,
    body: unknown,
    options: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | null>;
  post(
    path: string,
    body: unknown,
    options?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject> | null>;

  patch<TAttrs>(
    path: string,
    body: unknown,
    options: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | null>;
  patch(
    path: string,
    body: unknown,
    options?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject> | null>;

  delete(path: string, options?: JsonApiRequestOptions): Promise<JsonApiDocument | null>;

  follow(
    link: JsonApiLink | undefined,
    options?: JsonApiRequestOptions,
  ): Promise<JsonApiDocument | null>;

  paginate<TAttrs>(
    path: string,
    options: JsonApiPaginateDecodeOptions<TAttrs>,
  ): AsyncGenerator<JsonApiCollectionDocument<TAttrs>, void, undefined>;
  paginate(
    path: string,
    options?: JsonApiPaginateOptions,
  ): AsyncGenerator<JsonApiCollectionDocument<JsonObject>, void, undefined>;
}

function resolveUrl(
  baseUrl: string,
  path: string,
  query?: JsonApiQueryParams,
): string {
  let joined: string;
  if (/^https?:\/\//i.test(path)) {
    joined = path;
  } else if (baseUrl.length === 0) {
    joined = path;
  } else if (path.length === 0) {
    joined = baseUrl;
  } else {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const cleanPath = path.replace(/^\/+/, "");
    joined = cleanPath.length > 0 ? `${cleanBase}/${cleanPath}` : cleanBase;
  }
  return appendQuery(joined, query);
}

function mergeHeaders(
  defaultHeaders: HeadersInit | undefined,
  requestHeaders: HeadersInit | undefined,
  hasBody: boolean,
): Headers {
  const headers = new Headers(defaultHeaders);
  if (requestHeaders !== undefined) {
    const extra = new Headers(requestHeaders);
    extra.forEach((value, key) => {
      headers.set(key, value);
    });
  }
  if (!headers.has("Accept")) {
    headers.set("Accept", JSONAPI_MEDIA_TYPE);
  }
  if (hasBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", JSONAPI_MEDIA_TYPE);
  }
  return headers;
}

function extractLinkHref(link: JsonApiLink | undefined): string | null {
  if (link === undefined || link === null) {
    return null;
  }
  return typeof link === "string" ? link : link.href;
}

function takeNextHref(
  page: JsonApiCollectionDocument<unknown>,
  visited: Set<string>,
  baseUrl: string,
): string | null {
  const nextHref = extractLinkHref(page.links?.next);
  if (nextHref === null || nextHref.length === 0) {
    return null;
  }
  const nextUrl = resolveUrl(baseUrl, nextHref);
  if (visited.has(nextUrl)) {
    return null;
  }
  visited.add(nextUrl);
  return nextHref;
}

function tryParseJson(text: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: unknown } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error };
  }
}

export function createJsonApiClient(options: JsonApiClientOptions = {}): JsonApiClient {
  const baseUrl = options.baseUrl ?? "";
  const fetchFn: FetchFn =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function executeRaw(
    method: string,
    path: string,
    requestOptions?: JsonApiRequestOptions & { readonly body?: unknown },
  ): Promise<JsonApiResponse<unknown>> {
    const url = resolveUrl(baseUrl, path, requestOptions?.query);
    const hasBody = requestOptions !== undefined && "body" in requestOptions && requestOptions.body !== undefined;
    const serializedBody = hasBody ? JSON.stringify(requestOptions.body) : undefined;
    const headers = mergeHeaders(options.headers, requestOptions?.headers, hasBody);

    if (options.onRequest !== undefined) {
      await options.onRequest({
        url,
        method,
        headers,
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      });
    }

    const credentials = requestOptions?.credentials ?? options.credentials;
    const init: RequestInit = {
      method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      ...(requestOptions?.signal !== undefined ? { signal: requestOptions.signal } : {}),
      ...(credentials !== undefined ? { credentials } : {}),
    };

    const response = await fetchFn(url, init);
    if (options.onResponse !== undefined) {
      await options.onResponse(response);
    }

    const text =
      response.status === 204 || response.status === 205 ? "" : await response.text();

    if (!response.ok) {
      const parsed = text.trim().length > 0 ? tryParseJson(text) : undefined;
      const errorDoc =
        parsed !== undefined && parsed.ok ? parseErrorDocument(parsed.value) : null;
      if (errorDoc !== null) {
        throw new JsonApiError({
          status: response.status,
          statusText: response.statusText,
          errors: errorDoc.errors,
          response,
          ...(errorDoc.meta !== undefined ? { meta: errorDoc.meta } : {}),
          ...(errorDoc.links !== undefined ? { links: errorDoc.links } : {}),
        });
      }

      const detail =
        parsed !== undefined && parsed.ok && isRecord(parsed.value) && typeof parsed.value.message === "string"
          ? parsed.value.message
          : text.trim().length > 0
            ? text.trim()
            : response.statusText || `HTTP ${response.status}`;

      throw new JsonApiError({
        status: response.status,
        statusText: response.statusText,
        errors: [
          {
            status: String(response.status),
            title: response.statusText || `HTTP ${response.status}`,
            detail,
          },
        ],
        response,
      });
    }

    if (text.trim().length === 0) {
      return {
        status: response.status,
        headers: response.headers,
        response,
        document: null,
      };
    }

    const parsed = tryParseJson(text);
    if (!parsed.ok) {
      throw new JsonApiProtocolError("Response body is not valid JSON", {
        status: response.status,
        raw: text,
        cause: parsed.error,
      });
    }

    return {
      status: response.status,
      headers: response.headers,
      response,
      document: parsed.value,
    };
  }

  async function request(
    method: string,
    path: string,
    requestOptions?: JsonApiRequestOptions & { readonly body?: unknown },
  ): Promise<JsonApiResponse<JsonApiDocument | null>> {
    const rawResult = await executeRaw(method, path, requestOptions);
    if (rawResult.document === null) {
      return {
        status: rawResult.status,
        headers: rawResult.headers,
        response: rawResult.response,
        document: null,
      };
    }
    return {
      status: rawResult.status,
      headers: rawResult.headers,
      response: rawResult.response,
      document: parseDocument(rawResult.document, rawResult.status),
    };
  }

  async function get(
    path: string,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiDocument> {
    const rawResult = await executeRaw("GET", path, requestOptions);
    if (rawResult.document === null) {
      throw new JsonApiProtocolError("Expected a JSON:API response body for GET request", {
        status: rawResult.status,
      });
    }
    return parseDocument(rawResult.document, rawResult.status);
  }

  function getOne(
    path: string,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject>>;
  function getOne<TAttrs>(
    path: string,
    requestOptions: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs>>;
  async function getOne<TAttrs>(
    path: string,
    requestOptions?: JsonApiRequestOptions | JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | JsonApiSingleDocument<JsonObject>> {
    const rawResult = await executeRaw("GET", path, requestOptions);
    if (rawResult.document === null) {
      throw new JsonApiProtocolError("Expected a JSON:API response body for GET request", {
        status: rawResult.status,
      });
    }
    if (requestOptions !== undefined && "decode" in requestOptions) {
      return parseSingleDocument(rawResult.document, requestOptions.decode, rawResult.status);
    }
    return parseSingleDocument(rawResult.document, undefined, rawResult.status);
  }

  function getMany<TAttrs>(
    path: string,
    requestOptions: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiCollectionDocument<TAttrs>>;
  function getMany(
    path: string,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiCollectionDocument<JsonObject>>;
  async function getMany<TAttrs>(
    path: string,
    requestOptions?: JsonApiRequestOptions | JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiCollectionDocument<TAttrs> | JsonApiCollectionDocument<JsonObject>> {
    const rawResult = await executeRaw("GET", path, requestOptions);
    if (rawResult.document === null) {
      throw new JsonApiProtocolError("Expected a JSON:API response body for GET request", {
        status: rawResult.status,
      });
    }
    if (requestOptions !== undefined && "decode" in requestOptions) {
      return parseCollectionDocument(rawResult.document, requestOptions.decode, rawResult.status);
    }
    return parseCollectionDocument(rawResult.document, undefined, rawResult.status);
  }

  function post(
    path: string,
    body: unknown,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject> | null>;
  function post<TAttrs>(
    path: string,
    body: unknown,
    requestOptions: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | null>;
  async function post<TAttrs>(
    path: string,
    body: unknown,
    requestOptions?: JsonApiRequestOptions | JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | JsonApiSingleDocument<JsonObject> | null> {
    const rawResult = await executeRaw("POST", path, {
      ...requestOptions,
      body,
    });
    if (rawResult.document === null) {
      return null;
    }
    if (requestOptions !== undefined && "decode" in requestOptions) {
      return parseSingleDocument(rawResult.document, requestOptions.decode, rawResult.status);
    }
    return parseSingleDocument(rawResult.document, undefined, rawResult.status);
  }

  function patch(
    path: string,
    body: unknown,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiSingleDocument<JsonObject> | null>;
  function patch<TAttrs>(
    path: string,
    body: unknown,
    requestOptions: JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | null>;
  async function patch<TAttrs>(
    path: string,
    body: unknown,
    requestOptions?: JsonApiRequestOptions | JsonApiDecodeOptions<TAttrs>,
  ): Promise<JsonApiSingleDocument<TAttrs> | JsonApiSingleDocument<JsonObject> | null> {
    const rawResult = await executeRaw("PATCH", path, {
      ...requestOptions,
      body,
    });
    if (rawResult.document === null) {
      return null;
    }
    if (requestOptions !== undefined && "decode" in requestOptions) {
      return parseSingleDocument(rawResult.document, requestOptions.decode, rawResult.status);
    }
    return parseSingleDocument(rawResult.document, undefined, rawResult.status);
  }

  async function del(
    path: string,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiDocument | null> {
    const res = await request("DELETE", path, requestOptions);
    return res.document;
  }

  async function follow(
    link: JsonApiLink | undefined,
    requestOptions?: JsonApiRequestOptions,
  ): Promise<JsonApiDocument | null> {
    const href = extractLinkHref(link);
    if (href === null) {
      return null;
    }
    return get(href, requestOptions);
  }

  async function* paginateRaw(
    path: string,
    requestOptions?: JsonApiPaginateOptions,
  ): AsyncGenerator<JsonApiCollectionDocument<JsonObject>, void, undefined> {
    const maxPages = requestOptions?.maxPages;
    if (maxPages !== undefined && maxPages <= 0) {
      return;
    }

    const visited = new Set<string>();
    visited.add(resolveUrl(baseUrl, path, requestOptions?.query));

    let page = await getMany(path, requestOptions);
    let fetched = 1;
    yield page;

    const nextOptions: JsonApiRequestOptions = {
      ...(requestOptions?.headers !== undefined ? { headers: requestOptions.headers } : {}),
      ...(requestOptions?.signal !== undefined ? { signal: requestOptions.signal } : {}),
      ...(requestOptions?.credentials !== undefined
        ? { credentials: requestOptions.credentials }
        : {}),
    };

    while (maxPages === undefined || fetched < maxPages) {
      const nextHref = takeNextHref(page, visited, baseUrl);
      if (nextHref === null) {
        break;
      }
      page = await getMany(nextHref, nextOptions);
      fetched += 1;
      yield page;
    }
  }

  async function* paginateDecoded<TAttrs>(
    path: string,
    requestOptions: JsonApiPaginateDecodeOptions<TAttrs>,
  ): AsyncGenerator<JsonApiCollectionDocument<TAttrs>, void, undefined> {
    const maxPages = requestOptions.maxPages;
    if (maxPages !== undefined && maxPages <= 0) {
      return;
    }

    const visited = new Set<string>();
    visited.add(resolveUrl(baseUrl, path, requestOptions.query));

    let page = await getMany(path, requestOptions);
    let fetched = 1;
    yield page;

    const nextOptions: JsonApiDecodeOptions<TAttrs> = {
      decode: requestOptions.decode,
      ...(requestOptions.headers !== undefined ? { headers: requestOptions.headers } : {}),
      ...(requestOptions.signal !== undefined ? { signal: requestOptions.signal } : {}),
      ...(requestOptions.credentials !== undefined
        ? { credentials: requestOptions.credentials }
        : {}),
    };

    while (maxPages === undefined || fetched < maxPages) {
      const nextHref = takeNextHref(page, visited, baseUrl);
      if (nextHref === null) {
        break;
      }
      page = await getMany(nextHref, nextOptions);
      fetched += 1;
      yield page;
    }
  }

  function paginate<TAttrs>(
    path: string,
    requestOptions: JsonApiPaginateDecodeOptions<TAttrs>,
  ): AsyncGenerator<JsonApiCollectionDocument<TAttrs>, void, undefined>;
  function paginate(
    path: string,
    requestOptions?: JsonApiPaginateOptions,
  ): AsyncGenerator<JsonApiCollectionDocument<JsonObject>, void, undefined>;
  function paginate<TAttrs>(
    path: string,
    requestOptions?: JsonApiPaginateOptions | JsonApiPaginateDecodeOptions<TAttrs>,
  ):
    | AsyncGenerator<JsonApiCollectionDocument<TAttrs>, void, undefined>
    | AsyncGenerator<JsonApiCollectionDocument<JsonObject>, void, undefined> {
    if (requestOptions !== undefined && "decode" in requestOptions) {
      return paginateDecoded(path, requestOptions);
    }
    return paginateRaw(path, requestOptions);
  }

  return {
    request,
    get,
    getOne,
    getMany,
    post,
    patch,
    delete: del,
    follow,
    paginate,
  };
}
