import { JsonApiProtocolError } from "./errors.js";
import { runAttributesDecoder } from "./schema.js";
import type {
  AttributesDecoder,
  JsonApiCollectionDocument,
  JsonApiDocument,
  JsonApiErrorDocument,
  JsonApiErrorObject,
  JsonApiErrorSource,
  JsonApiInfo,
  JsonApiLink,
  JsonApiLinkObject,
  JsonApiLinks,
  JsonApiMetaDocument,
  JsonApiRelationship,
  JsonApiRelationships,
  JsonApiResource,
  JsonApiSingleDocument,
  JsonObject,
  JsonValue,
  ResourceIdentifier,
} from "./types.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (isRecord(value)) {
    for (const entry of Object.values(value)) {
      if (!isJsonValue(entry)) {
        return false;
      }
    }
    return true;
  }
  return false;
}

export function isJsonObject(value: unknown): value is JsonObject {
  if (!isRecord(value)) {
    return false;
  }
  for (const entry of Object.values(value)) {
    if (!isJsonValue(entry)) {
      return false;
    }
  }
  return true;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function parseJsonObjectField(
  record: Record<string, unknown>,
  key: string,
): JsonObject | undefined {
  if (!(key in record) || record[key] === undefined) {
    return undefined;
  }
  const value = record[key];
  if (!isJsonObject(value)) {
    return undefined;
  }
  return value;
}

function parseLinkValue(value: unknown, depth = 0): JsonApiLink | undefined {
  if (value === null || typeof value === "string") {
    return value;
  }
  if (depth > 2 || !isRecord(value)) {
    return undefined;
  }
  const href = value.href;
  if (typeof href !== "string") {
    return undefined;
  }

  let describedby: JsonApiLink | undefined;
  if ("describedby" in value && value.describedby !== undefined) {
    describedby = parseLinkValue(value.describedby, depth + 1);
    if (describedby === undefined) {
      return undefined;
    }
  }

  let hreflang: string | readonly string[] | undefined;
  if ("hreflang" in value && value.hreflang !== undefined) {
    if (typeof value.hreflang === "string" || isStringArray(value.hreflang)) {
      hreflang = value.hreflang;
    } else {
      return undefined;
    }
  }

  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }

  if ("rel" in value && value.rel !== undefined && typeof value.rel !== "string") {
    return undefined;
  }
  if ("title" in value && value.title !== undefined && typeof value.title !== "string") {
    return undefined;
  }
  if ("type" in value && value.type !== undefined && typeof value.type !== "string") {
    return undefined;
  }

  const obj: JsonApiLinkObject = {
    href,
    ...(typeof value.rel === "string" ? { rel: value.rel } : {}),
    ...(describedby !== undefined ? { describedby } : {}),
    ...(typeof value.title === "string" ? { title: value.title } : {}),
    ...(typeof value.type === "string" ? { type: value.type } : {}),
    ...(hreflang !== undefined ? { hreflang } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
  return obj;
}

function parseLinks(value: unknown): JsonApiLinks | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, JsonApiLink> = {};
  for (const [key, rawLink] of Object.entries(value)) {
    const parsed = parseLinkValue(rawLink);
    if (parsed === undefined) {
      return undefined;
    }
    result[key] = parsed;
  }
  return result;
}

function parseJsonApiInfo(value: unknown): JsonApiInfo | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if ("version" in value && value.version !== undefined && typeof value.version !== "string") {
    return undefined;
  }
  if ("ext" in value && value.ext !== undefined && !isStringArray(value.ext)) {
    return undefined;
  }
  if ("profile" in value && value.profile !== undefined && !isStringArray(value.profile)) {
    return undefined;
  }
  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }
  return {
    ...(typeof value.version === "string" ? { version: value.version } : {}),
    ...(isStringArray(value.ext) ? { ext: value.ext } : {}),
    ...(isStringArray(value.profile) ? { profile: value.profile } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
}

function parseResourceIdentifier(value: unknown): ResourceIdentifier | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (typeof value.type !== "string" || typeof value.id !== "string") {
    return undefined;
  }
  if ("lid" in value && value.lid !== undefined && typeof value.lid !== "string") {
    return undefined;
  }
  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }
  return {
    type: value.type,
    id: value.id,
    ...(typeof value.lid === "string" ? { lid: value.lid } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
}

export function isResourceIdentifier(value: unknown): value is ResourceIdentifier {
  return parseResourceIdentifier(value) !== undefined;
}

function parseRelationship(value: unknown): JsonApiRelationship | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  let hasData = false;
  let data: ResourceIdentifier | readonly ResourceIdentifier[] | null = null;
  if ("data" in value) {
    hasData = true;
    const rawData = value.data;
    if (rawData === null) {
      data = null;
    } else if (Array.isArray(rawData)) {
      const items: ResourceIdentifier[] = [];
      for (const entry of rawData) {
        const parsed = parseResourceIdentifier(entry);
        if (parsed === undefined) {
          return undefined;
        }
        items.push(parsed);
      }
      data = items;
    } else {
      const parsed = parseResourceIdentifier(rawData);
      if (parsed === undefined) {
        return undefined;
      }
      data = parsed;
    }
  }

  let links: JsonApiLinks | undefined;
  if ("links" in value && value.links !== undefined) {
    links = parseLinks(value.links);
    if (links === undefined) {
      return undefined;
    }
  }

  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }

  return {
    ...(hasData ? { data } : {}),
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
}

function parseRelationships(value: unknown): JsonApiRelationships | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, JsonApiRelationship> = {};
  for (const [key, rawRel] of Object.entries(value)) {
    const parsed = parseRelationship(rawRel);
    if (parsed === undefined) {
      return undefined;
    }
    result[key] = parsed;
  }
  return result;
}

function parseResource(
  value: unknown,
  decode?: undefined,
  status?: number,
): JsonApiResource<JsonObject> | undefined;
function parseResource<TAttrs>(
  value: unknown,
  decode: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiResource<TAttrs> | undefined;
function parseResource<TAttrs>(
  value: unknown,
  decode?: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiResource<TAttrs> | JsonApiResource<JsonObject> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (typeof value.type !== "string" || typeof value.id !== "string") {
    return undefined;
  }
  if ("lid" in value && value.lid !== undefined && typeof value.lid !== "string") {
    return undefined;
  }

  let rawAttrs: JsonObject | undefined;
  if ("attributes" in value && value.attributes !== undefined) {
    if (!isJsonObject(value.attributes)) {
      return undefined;
    }
    rawAttrs = value.attributes;
  }

  let relationships: JsonApiRelationships | undefined;
  if ("relationships" in value && value.relationships !== undefined) {
    relationships = parseRelationships(value.relationships);
    if (relationships === undefined) {
      return undefined;
    }
  }

  let links: JsonApiLinks | undefined;
  if ("links" in value && value.links !== undefined) {
    links = parseLinks(value.links);
    if (links === undefined) {
      return undefined;
    }
  }

  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }

  const base = {
    type: value.type,
    id: value.id,
    ...(typeof value.lid === "string" ? { lid: value.lid } : {}),
    ...(relationships !== undefined ? { relationships } : {}),
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };

  if (decode !== undefined) {
    return {
      ...base,
      attributes: runAttributesDecoder(decode, rawAttrs ?? {}, {
        type: value.type,
        id: value.id,
        ...(status !== undefined ? { status } : {}),
      }),
    };
  }

  return {
    ...base,
    ...(rawAttrs !== undefined ? { attributes: rawAttrs } : {}),
  };
}

export function isResourceObject(value: unknown): value is JsonApiResource {
  return parseResource(value) !== undefined;
}

function parseErrorSource(value: unknown): JsonApiErrorSource | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if ("pointer" in value && value.pointer !== undefined && typeof value.pointer !== "string") {
    return undefined;
  }
  if ("parameter" in value && value.parameter !== undefined && typeof value.parameter !== "string") {
    return undefined;
  }
  if ("header" in value && value.header !== undefined && typeof value.header !== "string") {
    return undefined;
  }
  return {
    ...(typeof value.pointer === "string" ? { pointer: value.pointer } : {}),
    ...(typeof value.parameter === "string" ? { parameter: value.parameter } : {}),
    ...(typeof value.header === "string" ? { header: value.header } : {}),
  };
}

function parseErrorObject(value: unknown): JsonApiErrorObject | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const stringKeys = ["id", "status", "code", "title", "detail"] as const;
  for (const key of stringKeys) {
    if (key in value && value[key] !== undefined && typeof value[key] !== "string") {
      return undefined;
    }
  }

  let source: JsonApiErrorSource | undefined;
  if ("source" in value && value.source !== undefined) {
    source = parseErrorSource(value.source);
    if (source === undefined) {
      return undefined;
    }
  }

  let links: JsonApiLinks | undefined;
  if ("links" in value && value.links !== undefined) {
    links = parseLinks(value.links);
    if (links === undefined) {
      return undefined;
    }
  }

  let meta: JsonObject | undefined;
  if ("meta" in value && value.meta !== undefined) {
    if (!isJsonObject(value.meta)) {
      return undefined;
    }
    meta = value.meta;
  }

  return {
    ...(typeof value.id === "string" ? { id: value.id } : {}),
    ...(typeof value.status === "string" ? { status: value.status } : {}),
    ...(typeof value.code === "string" ? { code: value.code } : {}),
    ...(typeof value.title === "string" ? { title: value.title } : {}),
    ...(typeof value.detail === "string" ? { detail: value.detail } : {}),
    ...(source !== undefined ? { source } : {}),
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
}

export function isErrorObject(value: unknown): value is JsonApiErrorObject {
  return parseErrorObject(value) !== undefined;
}

export function isSingleDocument(doc: JsonApiDocument): doc is JsonApiSingleDocument {
  return "data" in doc && !Array.isArray(doc.data);
}

export function isCollectionDocument(doc: JsonApiDocument): doc is JsonApiCollectionDocument {
  return "data" in doc && Array.isArray(doc.data);
}

export function isMetaDocument(doc: JsonApiDocument): doc is JsonApiMetaDocument {
  return !("data" in doc);
}

interface DocumentEnvelope {
  readonly included?: readonly JsonApiResource[];
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
  readonly jsonapi?: JsonApiInfo;
}

function parseDocumentEnvelope(
  record: Record<string, unknown>,
  raw: unknown,
  status?: number,
): DocumentEnvelope {
  let included: JsonApiResource[] | undefined;
  if ("included" in record && record.included !== undefined) {
    if (!Array.isArray(record.included)) {
      throw new JsonApiProtocolError("JSON:API 'included' member must be an array", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
    included = [];
    for (const item of record.included) {
      const parsed = parseResource(item);
      if (parsed === undefined) {
        throw new JsonApiProtocolError("Invalid resource object in JSON:API 'included' array", {
          ...(status !== undefined ? { status } : {}),
          raw,
        });
      }
      included.push(parsed);
    }
  }

  let links: JsonApiLinks | undefined;
  if ("links" in record && record.links !== undefined) {
    links = parseLinks(record.links);
    if (links === undefined) {
      throw new JsonApiProtocolError("Invalid JSON:API 'links' member", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
  }

  let meta: JsonObject | undefined;
  if ("meta" in record && record.meta !== undefined) {
    if (!isJsonObject(record.meta)) {
      throw new JsonApiProtocolError("JSON:API 'meta' member must be an object", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
    meta = record.meta;
  }

  let jsonapi: JsonApiInfo | undefined;
  if ("jsonapi" in record && record.jsonapi !== undefined) {
    jsonapi = parseJsonApiInfo(record.jsonapi);
    if (jsonapi === undefined) {
      throw new JsonApiProtocolError("Invalid JSON:API 'jsonapi' member", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
  }

  return {
    ...(included !== undefined ? { included } : {}),
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
    ...(jsonapi !== undefined ? { jsonapi } : {}),
  };
}

function assertObjectDocument(raw: unknown, status?: number): Record<string, unknown> {
  if (!isRecord(raw)) {
    throw new JsonApiProtocolError("JSON:API document must be a JSON object", {
      ...(status !== undefined ? { status } : {}),
      raw,
    });
  }
  return raw;
}

export function parseDocument(raw: unknown, status?: number): JsonApiDocument {
  const record = assertObjectDocument(raw, status);
  const envelope = parseDocumentEnvelope(record, raw, status);

  if (!("data" in record)) {
    if (envelope.included !== undefined) {
      throw new JsonApiProtocolError(
        "JSON:API 'included' member must not appear without 'data'",
        {
          ...(status !== undefined ? { status } : {}),
          raw,
        },
      );
    }
    if (envelope.meta === undefined) {
      throw new JsonApiProtocolError(
        "JSON:API document must contain at least 'data' or 'meta'",
        {
          ...(status !== undefined ? { status } : {}),
          raw,
        },
      );
    }
    return {
      meta: envelope.meta,
      ...(envelope.links !== undefined ? { links: envelope.links } : {}),
      ...(envelope.jsonapi !== undefined ? { jsonapi: envelope.jsonapi } : {}),
    };
  }

  const rawData = record.data;
  if (rawData === null) {
    return {
      data: null,
      ...envelope,
    };
  }

  if (Array.isArray(rawData)) {
    const resources: JsonApiResource[] = [];
    for (const item of rawData) {
      const parsed = parseResource(item);
      if (parsed === undefined) {
        throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' array", {
          ...(status !== undefined ? { status } : {}),
          raw,
        });
      }
      resources.push(parsed);
    }
    return {
      data: resources,
      ...envelope,
    };
  }

  const parsed = parseResource(rawData);
  if (parsed === undefined) {
    throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' member", {
      ...(status !== undefined ? { status } : {}),
      raw,
    });
  }
  return {
    data: parsed,
    ...envelope,
  };
}

export function parseSingleDocument(
  raw: unknown,
  decode?: undefined,
  status?: number,
): JsonApiSingleDocument<JsonObject>;
export function parseSingleDocument<TAttrs>(
  raw: unknown,
  decode: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiSingleDocument<TAttrs>;
export function parseSingleDocument<TAttrs>(
  raw: unknown,
  decode?: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiSingleDocument<TAttrs> | JsonApiSingleDocument<JsonObject> {
  const record = assertObjectDocument(raw, status);
  if (!("data" in record) || Array.isArray(record.data)) {
    throw new JsonApiProtocolError(
      "Expected a single-resource JSON:API document with 'data' object or null",
      {
        ...(status !== undefined ? { status } : {}),
        raw,
      },
    );
  }
  const envelope = parseDocumentEnvelope(record, raw, status);
  if (record.data === null) {
    return {
      data: null,
      ...envelope,
    };
  }
  if (decode !== undefined) {
    const parsed = parseResource(record.data, decode, status);
    if (parsed === undefined) {
      throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' member", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
    return {
      data: parsed,
      ...envelope,
    };
  }
  const parsed = parseResource(record.data);
  if (parsed === undefined) {
    throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' member", {
      ...(status !== undefined ? { status } : {}),
      raw,
    });
  }
  return {
    data: parsed,
    ...envelope,
  };
}

export function parseCollectionDocument(
  raw: unknown,
  decode?: undefined,
  status?: number,
): JsonApiCollectionDocument<JsonObject>;
export function parseCollectionDocument<TAttrs>(
  raw: unknown,
  decode: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiCollectionDocument<TAttrs>;
export function parseCollectionDocument<TAttrs>(
  raw: unknown,
  decode?: AttributesDecoder<TAttrs>,
  status?: number,
): JsonApiCollectionDocument<TAttrs> | JsonApiCollectionDocument<JsonObject> {
  const record = assertObjectDocument(raw, status);
  if (!("data" in record) || !Array.isArray(record.data)) {
    throw new JsonApiProtocolError(
      "Expected a collection JSON:API document with an array 'data' member",
      {
        ...(status !== undefined ? { status } : {}),
        raw,
      },
    );
  }
  const envelope = parseDocumentEnvelope(record, raw, status);

  if (decode !== undefined) {
    const items: JsonApiResource<TAttrs>[] = [];
    for (const item of record.data) {
      const parsed = parseResource(item, decode, status);
      if (parsed === undefined) {
        throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' array", {
          ...(status !== undefined ? { status } : {}),
          raw,
        });
      }
      items.push(parsed);
    }
    return {
      data: items,
      ...envelope,
    };
  }

  const items: JsonApiResource[] = [];
  for (const item of record.data) {
    const parsed = parseResource(item);
    if (parsed === undefined) {
      throw new JsonApiProtocolError("Invalid resource object in JSON:API 'data' array", {
        ...(status !== undefined ? { status } : {}),
        raw,
      });
    }
    items.push(parsed);
  }
  return {
    data: items,
    ...envelope,
  };
}

export function parseErrorDocument(raw: unknown): JsonApiErrorDocument | null {
  if (!isRecord(raw) || !Array.isArray(raw.errors) || raw.errors.length === 0) {
    return null;
  }
  const errors: JsonApiErrorObject[] = [];
  for (const item of raw.errors) {
    const parsed = parseErrorObject(item);
    if (parsed === undefined) {
      return null;
    }
    errors.push(parsed);
  }

  let links: JsonApiLinks | undefined;
  if ("links" in raw && raw.links !== undefined) {
    links = parseLinks(raw.links);
    if (links === undefined) {
      return null;
    }
  }

  const meta = parseJsonObjectField(raw, "meta");
  if ("meta" in raw && raw.meta !== undefined && meta === undefined) {
    return null;
  }

  let jsonapi: JsonApiInfo | undefined;
  if ("jsonapi" in raw && raw.jsonapi !== undefined) {
    jsonapi = parseJsonApiInfo(raw.jsonapi);
    if (jsonapi === undefined) {
      return null;
    }
  }

  return {
    errors,
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
    ...(jsonapi !== undefined ? { jsonapi } : {}),
  };
}
