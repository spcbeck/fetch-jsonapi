export type QueryScalar = string | number | boolean;
export type FilterValue = QueryScalar | readonly QueryScalar[];

export type SortSpec =
  | string
  | {
      readonly field: string;
      readonly direction?: "asc" | "desc";
    };

export interface PageParams {
  readonly number?: number | string;
  readonly size?: number | string;
  readonly cursor?: string;
  readonly offset?: number | string;
  readonly limit?: number | string;
  readonly [key: string]: QueryScalar | undefined;
}

export interface JsonApiQueryParams {
  readonly include?: readonly string[];
  readonly fields?: Readonly<Record<string, readonly string[] | undefined>>;
  readonly sort?: readonly SortSpec[];
  readonly filter?: Readonly<Record<string, FilterValue | undefined>>;
  readonly page?: PageParams;
  readonly extra?: Readonly<Record<string, QueryScalar | undefined>>;
}

function normalizeCsvList(values: readonly string[]): string[] {
  const cleaned: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

function serializeSortSpec(spec: SortSpec): string | undefined {
  if (typeof spec === "string") {
    const trimmed = spec.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  const field = spec.field.trim();
  if (field.length === 0) {
    return undefined;
  }
  if (spec.direction === "desc" && !field.startsWith("-")) {
    return `-${field}`;
  }
  if (spec.direction === "asc" && field.startsWith("-")) {
    const stripped = field.slice(1).trim();
    return stripped.length > 0 ? stripped : undefined;
  }
  return field;
}

export function buildQueryParams(params: JsonApiQueryParams): URLSearchParams {
  const search = new URLSearchParams();

  if (params.include !== undefined) {
    const includes = normalizeCsvList(params.include);
    if (includes.length > 0) {
      search.set("include", includes.join(","));
    }
  }

  if (params.fields !== undefined) {
    for (const [type, fieldList] of Object.entries(params.fields)) {
      if (fieldList === undefined) {
        continue;
      }
      const cleaned = normalizeCsvList(fieldList);
      search.set(`fields[${type}]`, cleaned.join(","));
    }
  }

  if (params.sort !== undefined) {
    const sortTokens: string[] = [];
    for (const spec of params.sort) {
      const token = serializeSortSpec(spec);
      if (token !== undefined) {
        sortTokens.push(token);
      }
    }
    if (sortTokens.length > 0) {
      search.set("sort", sortTokens.join(","));
    }
  }

  if (params.filter !== undefined) {
    for (const [key, value] of Object.entries(params.filter)) {
      if (value === undefined) {
        continue;
      }
      if (Array.isArray(value)) {
        search.set(`filter[${key}]`, value.map(String).join(","));
      } else {
        search.set(`filter[${key}]`, String(value));
      }
    }
  }

  if (params.page !== undefined) {
    for (const [key, value] of Object.entries(params.page)) {
      if (value === undefined) {
        continue;
      }
      search.set(`page[${key}]`, String(value));
    }
  }

  if (params.extra !== undefined) {
    for (const [key, value] of Object.entries(params.extra)) {
      if (value === undefined) {
        continue;
      }
      search.set(key, String(value));
    }
  }

  return search;
}

export function buildQueryString(params: JsonApiQueryParams): string {
  return buildQueryParams(params).toString();
}

export function appendQuery(url: string, params?: JsonApiQueryParams): string {
  if (params === undefined) {
    return url;
  }
  const query = buildQueryString(params);
  if (query.length === 0) {
    return url;
  }
  const hashIndex = url.indexOf("#");
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  const separator = base.includes("?") ? (base.endsWith("?") || base.endsWith("&") ? "" : "&") : "?";
  return `${base}${separator}${query}${hash}`;
}
