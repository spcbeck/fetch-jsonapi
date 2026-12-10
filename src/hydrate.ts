import { JsonApiProtocolError } from "./errors.js";
import { isRecord } from "./parse.js";
import { runAttributesDecoder, runDecoderOnUnknown } from "./schema.js";
import type {
  AttributesDecoder,
  JsonApiCollectionDocument,
  JsonApiLinks,
  JsonApiRelationship,
  JsonApiResource,
  JsonApiSingleDocument,
  JsonObject,
  ResourceIdentifier,
} from "./types.js";

export type IncludedIndex = ReadonlyMap<string, ReadonlyMap<string, JsonApiResource>>;

export type HydratedRelationshipValue<TRelAttrs = JsonObject> =
  | HydratedResource<TRelAttrs, TRelAttrs>
  | readonly HydratedResource<TRelAttrs, TRelAttrs>[]
  | null;

export interface HydratedResource<TAttrs = JsonObject, TRelAttrs = JsonObject> {
  readonly type: string;
  readonly id: string;
  readonly lid?: string;
  readonly attributes?: TAttrs;
  readonly relationships: Readonly<Record<string, HydratedRelationshipValue<TRelAttrs>>>;
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
}

export type HydrateDecoders<TRelAttrs> = Readonly<
  Record<string, AttributesDecoder<TRelAttrs> | undefined>
>;

export interface HydrateOptions<TRelAttrs> {
  readonly decoders?: HydrateDecoders<TRelAttrs>;
}

function resourceKey(type: string, id: string): string {
  return JSON.stringify([type, id]);
}

function isIncludedIndex(
  value: readonly JsonApiResource[] | IncludedIndex | undefined,
): value is IncludedIndex {
  return value instanceof Map;
}

function isResourceIdArray(
  value: ResourceIdentifier | readonly ResourceIdentifier[],
): value is readonly ResourceIdentifier[] {
  return Array.isArray(value);
}

function isHydratedResourceArray<TAttrs, TRelAttrs>(
  value: HydratedResource<TAttrs, TRelAttrs> | readonly HydratedResource<TAttrs, TRelAttrs>[],
): value is readonly HydratedResource<TAttrs, TRelAttrs>[] {
  return Array.isArray(value);
}

export function isHydratedResource(
  value: unknown,
): value is HydratedResource<unknown, unknown> {
  return (
    isRecord(value) &&
    typeof value.type === "string" &&
    typeof value.id === "string" &&
    isRecord(value.relationships)
  );
}

export function indexIncluded(
  included?: readonly JsonApiResource[],
): IncludedIndex {
  const byType = new Map<string, Map<string, JsonApiResource>>();
  if (included === undefined) {
    return byType;
  }
  for (const resource of included) {
    let byId = byType.get(resource.type);
    if (byId === undefined) {
      byId = new Map<string, JsonApiResource>();
      byType.set(resource.type, byId);
    }
    byId.set(resource.id, resource);
  }
  return byType;
}

export function lookupIncluded(
  index: IncludedIndex,
  ref: ResourceIdentifier,
): JsonApiResource | undefined {
  return index.get(ref.type)?.get(ref.id);
}

function stubFromRef<TRelAttrs>(
  ref: ResourceIdentifier,
  target?: JsonApiResource,
  decodedAttributes?: TRelAttrs | JsonObject,
): HydratedResource<TRelAttrs | JsonObject, TRelAttrs | JsonObject> {
  const lid = target?.lid ?? ref.lid;
  const attributes =
    decodedAttributes !== undefined ? decodedAttributes : target?.attributes;
  const links = target?.links;
  const meta = target?.meta ?? ref.meta;
  return {
    type: ref.type,
    id: ref.id,
    ...(lid !== undefined ? { lid } : {}),
    ...(attributes !== undefined ? { attributes } : {}),
    relationships: {},
    ...(links !== undefined ? { links } : {}),
    ...(meta !== undefined ? { meta } : {}),
  };
}

export function resolveRelationship(
  relationship: JsonApiRelationship | undefined,
  index: IncludedIndex,
): JsonApiResource | readonly JsonApiResource[] | null | undefined {
  if (relationship === undefined || !("data" in relationship) || relationship.data === undefined) {
    return undefined;
  }
  const linkage = relationship.data;
  if (linkage === null) {
    return null;
  }
  if (isResourceIdArray(linkage)) {
    const resolved: JsonApiResource[] = [];
    for (const ref of linkage) {
      const target = lookupIncluded(index, ref);
      if (target !== undefined) {
        resolved.push(target);
      }
    }
    return resolved;
  }
  return lookupIncluded(index, linkage);
}

function getDecodedTargetAttributes<TRelAttrs>(
  target: JsonApiResource,
  decoders: HydrateDecoders<TRelAttrs> | undefined,
  cache: Map<string, TRelAttrs | JsonObject | undefined>,
): TRelAttrs | JsonObject | undefined {
  const key = resourceKey(target.type, target.id);
  if (cache.has(key)) {
    return cache.get(key);
  }

  let result: TRelAttrs | JsonObject | undefined;
  const decoder = decoders?.[target.type];
  if (decoder !== undefined && target.attributes !== undefined) {
    result = runAttributesDecoder(decoder, target.attributes, {
      type: target.type,
      id: target.id,
    });
  } else {
    result = target.attributes;
  }
  cache.set(key, result);
  return result;
}

function hydrateNode<TAttrs, TRelAttrs>(
  resource: JsonApiResource<TAttrs>,
  index: IncludedIndex,
  active: Set<string>,
  decoders: HydrateDecoders<TRelAttrs> | undefined,
  cache: Map<string, TRelAttrs | JsonObject | undefined>,
): HydratedResource<TAttrs, TRelAttrs | JsonObject> {
  const key = resourceKey(resource.type, resource.id);
  active.add(key);

  const hydratedRelationships: Record<
    string,
    HydratedRelationshipValue<TRelAttrs | JsonObject>
  > = {};
  if (resource.relationships !== undefined) {
    for (const [name, rel] of Object.entries(resource.relationships)) {
      if (!("data" in rel) || rel.data === undefined) {
        continue;
      }
      const linkage = rel.data;
      if (linkage === null) {
        hydratedRelationships[name] = null;
      } else if (isResourceIdArray(linkage)) {
        hydratedRelationships[name] = linkage.map((ref) =>
          hydrateChildRef(ref, index, active, decoders, cache),
        );
      } else {
        hydratedRelationships[name] = hydrateChildRef(
          linkage,
          index,
          active,
          decoders,
          cache,
        );
      }
    }
  }

  active.delete(key);

  return {
    type: resource.type,
    id: resource.id,
    ...(resource.lid !== undefined ? { lid: resource.lid } : {}),
    ...(resource.attributes !== undefined ? { attributes: resource.attributes } : {}),
    relationships: hydratedRelationships,
    ...(resource.links !== undefined ? { links: resource.links } : {}),
    ...(resource.meta !== undefined ? { meta: resource.meta } : {}),
  };
}

function hydrateChildRef<TRelAttrs>(
  ref: ResourceIdentifier,
  index: IncludedIndex,
  active: Set<string>,
  decoders: HydrateDecoders<TRelAttrs> | undefined,
  cache: Map<string, TRelAttrs | JsonObject | undefined>,
): HydratedResource<TRelAttrs | JsonObject, TRelAttrs | JsonObject> {
  const target = lookupIncluded(index, ref);
  if (target === undefined) {
    return stubFromRef(ref);
  }
  const key = resourceKey(target.type, target.id);
  const decodedAttrs = getDecodedTargetAttributes(target, decoders, cache);
  if (active.has(key)) {
    return stubFromRef(ref, target, decodedAttrs);
  }
  const child: JsonApiResource<TRelAttrs | JsonObject> = {
    type: target.type,
    id: target.id,
    ...(target.lid !== undefined ? { lid: target.lid } : {}),
    ...(decodedAttrs !== undefined ? { attributes: decodedAttrs } : {}),
    ...(target.relationships !== undefined ? { relationships: target.relationships } : {}),
    ...(target.links !== undefined ? { links: target.links } : {}),
    ...(target.meta !== undefined ? { meta: target.meta } : {}),
  };
  return hydrateNode(child, index, active, decoders, cache);
}

export function hydrateResource<TAttrs = JsonObject>(
  resource: JsonApiResource<TAttrs>,
  included?: readonly JsonApiResource[] | IncludedIndex,
): HydratedResource<TAttrs, JsonObject>;
export function hydrateResource<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  resource: JsonApiResource<TAttrs>,
  included: readonly JsonApiResource[] | IncludedIndex | undefined,
  options: HydrateOptions<TRelAttrs>,
): HydratedResource<TAttrs, TRelAttrs | JsonObject>;
export function hydrateResource<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  resource: JsonApiResource<TAttrs>,
  included?: readonly JsonApiResource[] | IncludedIndex,
  options?: HydrateOptions<TRelAttrs>,
): HydratedResource<TAttrs, TRelAttrs | JsonObject> | HydratedResource<TAttrs, JsonObject> {
  const index = isIncludedIndex(included) ? included : indexIncluded(included);
  if (options === undefined) {
    const emptyCache = new Map<string, JsonObject | undefined>();
    return hydrateNode(resource, index, new Set<string>(), undefined, emptyCache);
  }
  const cache = new Map<string, TRelAttrs | JsonObject | undefined>();
  return hydrateNode(resource, index, new Set<string>(), options.decoders, cache);
}

export function hydrateOne<TAttrs = JsonObject>(
  doc: JsonApiSingleDocument<TAttrs>,
): HydratedResource<TAttrs, JsonObject> | null;
export function hydrateOne<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  doc: JsonApiSingleDocument<TAttrs>,
  options: HydrateOptions<TRelAttrs>,
): HydratedResource<TAttrs, TRelAttrs | JsonObject> | null;
export function hydrateOne<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  doc: JsonApiSingleDocument<TAttrs>,
  options?: HydrateOptions<TRelAttrs>,
): HydratedResource<TAttrs, TRelAttrs | JsonObject> | HydratedResource<TAttrs, JsonObject> | null {
  if (doc.data === null) {
    return null;
  }
  const index = indexIncluded(doc.included);
  if (options === undefined) {
    return hydrateResource(doc.data, index);
  }
  return hydrateResource(doc.data, index, options);
}

export function hydrateMany<TAttrs = JsonObject>(
  doc: JsonApiCollectionDocument<TAttrs>,
): readonly HydratedResource<TAttrs, JsonObject>[];
export function hydrateMany<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  doc: JsonApiCollectionDocument<TAttrs>,
  options: HydrateOptions<TRelAttrs>,
): readonly HydratedResource<TAttrs, TRelAttrs | JsonObject>[];
export function hydrateMany<TAttrs = JsonObject, TRelAttrs = JsonObject>(
  doc: JsonApiCollectionDocument<TAttrs>,
  options?: HydrateOptions<TRelAttrs>,
):
  | readonly HydratedResource<TAttrs, TRelAttrs | JsonObject>[]
  | readonly HydratedResource<TAttrs, JsonObject>[] {
  const index = indexIncluded(doc.included);
  if (options === undefined) {
    return doc.data.map((resource) => hydrateResource(resource, index));
  }
  return doc.data.map((resource) => hydrateResource(resource, index, options));
}

function decodeRelatedNode<TRelAttrs, TNodeRel>(
  node: HydratedResource<TNodeRel, TNodeRel>,
  decoder: AttributesDecoder<TRelAttrs>,
): HydratedResource<TRelAttrs, TNodeRel> {
  if (node.attributes === undefined) {
    return {
      type: node.type,
      id: node.id,
      ...(node.lid !== undefined ? { lid: node.lid } : {}),
      relationships: node.relationships,
      ...(node.links !== undefined ? { links: node.links } : {}),
      ...(node.meta !== undefined ? { meta: node.meta } : {}),
    };
  }
  const decoded = runDecoderOnUnknown(decoder, node.attributes, {
    type: node.type,
    id: node.id,
  });
  return {
    type: node.type,
    id: node.id,
    ...(node.lid !== undefined ? { lid: node.lid } : {}),
    attributes: decoded,
    relationships: node.relationships,
    ...(node.links !== undefined ? { links: node.links } : {}),
    ...(node.meta !== undefined ? { meta: node.meta } : {}),
  };
}

export function getRelatedOne<TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
): HydratedResource<TNodeRel, TNodeRel> | null;
export function getRelatedOne<TRelAttrs, TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
  decoder: AttributesDecoder<TRelAttrs>,
): HydratedResource<TRelAttrs, TNodeRel> | null;
export function getRelatedOne<TRelAttrs, TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
  decoder?: AttributesDecoder<TRelAttrs>,
): HydratedResource<TRelAttrs, TNodeRel> | HydratedResource<TNodeRel, TNodeRel> | null {
  if (resource === undefined || resource === null) {
    return null;
  }
  const rel = resource.relationships[name];
  if (rel === undefined || rel === null) {
    return null;
  }
  if (isHydratedResourceArray(rel)) {
    throw new JsonApiProtocolError(
      `Expected to-one relationship '${name}' on ${resource.type}:${resource.id}, received array`,
    );
  }
  if (decoder !== undefined) {
    return decodeRelatedNode(rel, decoder);
  }
  return rel;
}

export function getRelatedMany<TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
): readonly HydratedResource<TNodeRel, TNodeRel>[];
export function getRelatedMany<TRelAttrs, TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
  decoder: AttributesDecoder<TRelAttrs>,
): readonly HydratedResource<TRelAttrs, TNodeRel>[];
export function getRelatedMany<TRelAttrs, TNodeRel = JsonObject>(
  resource: HydratedResource<unknown, TNodeRel> | null | undefined,
  name: string,
  decoder?: AttributesDecoder<TRelAttrs>,
): readonly HydratedResource<TRelAttrs, TNodeRel>[] | readonly HydratedResource<TNodeRel, TNodeRel>[] {
  if (resource === undefined || resource === null) {
    return [];
  }
  const rel = resource.relationships[name];
  if (rel === undefined || rel === null) {
    return [];
  }
  if (!isHydratedResourceArray(rel)) {
    throw new JsonApiProtocolError(
      `Expected to-many relationship '${name}' on ${resource.type}:${resource.id}, received single resource`,
    );
  }
  if (decoder !== undefined) {
    return rel.map((item) => decodeRelatedNode(item, decoder));
  }
  return rel;
}
