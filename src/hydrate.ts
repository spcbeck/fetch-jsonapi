import type {
  JsonApiCollectionDocument,
  JsonApiLinks,
  JsonApiRelationship,
  JsonApiResource,
  JsonApiSingleDocument,
  JsonObject,
  ResourceIdentifier,
} from "./types.js";

export type IncludedIndex = ReadonlyMap<string, ReadonlyMap<string, JsonApiResource>>;

export type HydratedRelationshipValue =
  | HydratedResource
  | readonly HydratedResource[]
  | null;

export interface HydratedResource<TAttrs = JsonObject> {
  readonly type: string;
  readonly id: string;
  readonly lid?: string;
  readonly attributes?: TAttrs;
  readonly relationships: Readonly<Record<string, HydratedRelationshipValue>>;
  readonly links?: JsonApiLinks;
  readonly meta?: JsonObject;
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

function stubFromRef(
  ref: ResourceIdentifier,
  target?: JsonApiResource,
): HydratedResource {
  const lid = target?.lid ?? ref.lid;
  const attributes = target?.attributes;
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

function hydrateNode<TAttrs>(
  resource: JsonApiResource<TAttrs>,
  index: IncludedIndex,
  active: Set<string>,
): HydratedResource<TAttrs> {
  const key = resourceKey(resource.type, resource.id);
  active.add(key);

  const hydratedRelationships: Record<string, HydratedRelationshipValue> = {};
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
          hydrateChildRef(ref, index, active),
        );
      } else {
        hydratedRelationships[name] = hydrateChildRef(linkage, index, active);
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

function hydrateChildRef(
  ref: ResourceIdentifier,
  index: IncludedIndex,
  active: Set<string>,
): HydratedResource {
  const target = lookupIncluded(index, ref);
  if (target === undefined) {
    return stubFromRef(ref);
  }
  const key = resourceKey(target.type, target.id);
  if (active.has(key)) {
    return stubFromRef(ref, target);
  }
  return hydrateNode(target, index, active);
}

export function hydrateResource<TAttrs = JsonObject>(
  resource: JsonApiResource<TAttrs>,
  included?: readonly JsonApiResource[] | IncludedIndex,
): HydratedResource<TAttrs> {
  const index = isIncludedIndex(included) ? included : indexIncluded(included);
  return hydrateNode(resource, index, new Set<string>());
}

export function hydrateOne<TAttrs = JsonObject>(
  doc: JsonApiSingleDocument<TAttrs>,
): HydratedResource<TAttrs> | null {
  if (doc.data === null) {
    return null;
  }
  const index = indexIncluded(doc.included);
  return hydrateResource(doc.data, index);
}

export function hydrateMany<TAttrs = JsonObject>(
  doc: JsonApiCollectionDocument<TAttrs>,
): readonly HydratedResource<TAttrs>[] {
  const index = indexIncluded(doc.included);
  return doc.data.map((resource) => hydrateResource(resource, index));
}
