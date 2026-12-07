import { isRecord } from "./parse.js";
import type { JsonObject, ResourceIdentifier } from "./types.js";

export interface RelationshipPayloadObject {
  readonly data: ResourceIdentifier | readonly ResourceIdentifier[] | null;
  readonly meta?: JsonObject;
}

export type RelationshipInput =
  | ResourceIdentifier
  | readonly ResourceIdentifier[]
  | null
  | RelationshipPayloadObject;

export interface ResourcePayloadInput<TAttrs = JsonObject> {
  readonly type: string;
  readonly id?: string;
  readonly lid?: string;
  readonly attributes?: TAttrs;
  readonly relationships?: Readonly<Record<string, RelationshipInput | undefined>>;
  readonly meta?: JsonObject;
}

export interface JsonApiRequestResource<TAttrs = JsonObject> {
  readonly type: string;
  readonly id?: string;
  readonly lid?: string;
  readonly attributes?: TAttrs;
  readonly relationships?: Readonly<Record<string, RelationshipPayloadObject>>;
  readonly meta?: JsonObject;
}

export interface JsonApiRequestBody<TAttrs = JsonObject> {
  readonly data: JsonApiRequestResource<TAttrs>;
}

export function resourceRef(
  type: string,
  id: string,
  meta?: JsonObject,
): ResourceIdentifier {
  return {
    type,
    id,
    ...(meta !== undefined ? { meta } : {}),
  };
}

export function relationshipPayload(
  data: ResourceIdentifier | readonly ResourceIdentifier[] | null,
  meta?: JsonObject,
): RelationshipPayloadObject {
  return {
    data,
    ...(meta !== undefined ? { meta } : {}),
  };
}

function isRelationshipPayloadObject(value: RelationshipInput): value is RelationshipPayloadObject {
  return isRecord(value) && "data" in value;
}

export function resourcePayload<TAttrs = JsonObject>(
  input: ResourcePayloadInput<TAttrs>,
): JsonApiRequestBody<TAttrs> {
  let relationships: Record<string, RelationshipPayloadObject> | undefined;
  if (input.relationships !== undefined) {
    relationships = {};
    for (const [name, value] of Object.entries(input.relationships)) {
      if (value === undefined) {
        continue;
      }
      relationships[name] = isRelationshipPayloadObject(value)
        ? value
        : { data: value };
    }
  }

  return {
    data: {
      type: input.type,
      ...(input.id !== undefined ? { id: input.id } : {}),
      ...(input.lid !== undefined ? { lid: input.lid } : {}),
      ...(input.attributes !== undefined ? { attributes: input.attributes } : {}),
      ...(relationships !== undefined ? { relationships } : {}),
      ...(input.meta !== undefined ? { meta: input.meta } : {}),
    },
  };
}
