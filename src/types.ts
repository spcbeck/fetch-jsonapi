import type { StandardSchemaV1 } from "./schema.js";

export const JSONAPI_MEDIA_TYPE = "application/vnd.api+json" as const;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | JsonObject;

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export interface JsonApiInfo {
  readonly version?: string;
  readonly ext?: readonly string[];
  readonly profile?: readonly string[];
  readonly meta?: JsonObject;
}

export interface JsonApiLinkObject {
  readonly href: string;
  readonly rel?: string;
  readonly describedby?: JsonApiLink;
  readonly title?: string;
  readonly type?: string;
  readonly hreflang?: string | readonly string[];
  readonly meta?: JsonObject;
}

export type JsonApiLink = string | JsonApiLinkObject | null;
export type JsonApiLinks = Readonly<Record<string, JsonApiLink>>;

export interface ResourceIdentifier {
  readonly type: string;
  readonly id: string;
  readonly lid?: string;
  readonly meta?: JsonObject;
}

export interface JsonApiRelationship {
  readonly data?: ResourceIdentifier | readonly ResourceIdentifier[] | null;
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
}

export type JsonApiRelationships = Readonly<Record<string, JsonApiRelationship>>;

export interface JsonApiResource<TAttrs = JsonObject> {
  readonly type: string;
  readonly id: string;
  readonly lid?: string;
  readonly attributes?: TAttrs;
  readonly relationships?: JsonApiRelationships;
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
}

export interface JsonApiSingleDocument<TAttrs = JsonObject> {
  readonly data: JsonApiResource<TAttrs> | null;
  readonly included?: readonly JsonApiResource[];
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
  readonly jsonapi?: JsonApiInfo;
}

export interface JsonApiCollectionDocument<TAttrs = JsonObject> {
  readonly data: readonly JsonApiResource<TAttrs>[];
  readonly included?: readonly JsonApiResource[];
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
  readonly jsonapi?: JsonApiInfo;
}

export interface JsonApiMetaDocument {
  readonly meta: JsonObject;
  readonly links?: JsonApiLinks;
  readonly jsonapi?: JsonApiInfo;
}

export type JsonApiDocument =
  | JsonApiSingleDocument
  | JsonApiCollectionDocument
  | JsonApiMetaDocument;

export interface JsonApiErrorSource {
  readonly pointer?: string;
  readonly parameter?: string;
  readonly header?: string;
}

export interface JsonApiErrorObject {
  readonly id?: string;
  readonly status?: string;
  readonly code?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly source?: JsonApiErrorSource;
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
}

export interface JsonApiErrorDocument {
  readonly errors: readonly JsonApiErrorObject[];
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
  readonly jsonapi?: JsonApiInfo;
}

export type AttributesDecoderFn<TAttrs> = (attributes: JsonObject) => TAttrs;
export type AttributesDecoder<TAttrs> =
  | AttributesDecoderFn<TAttrs>
  | StandardSchemaV1<unknown, TAttrs>;
