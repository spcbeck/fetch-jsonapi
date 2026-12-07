export {
  JSONAPI_MEDIA_TYPE,
  type AttributesDecoder,
  type JsonApiCollectionDocument,
  type JsonApiDocument,
  type JsonApiErrorDocument,
  type JsonApiErrorObject,
  type JsonApiErrorSource,
  type JsonApiInfo,
  type JsonApiLink,
  type JsonApiLinkObject,
  type JsonApiLinks,
  type JsonApiMetaDocument,
  type JsonApiRelationship,
  type JsonApiRelationships,
  type JsonApiResource,
  type JsonApiSingleDocument,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
  type ResourceIdentifier,
} from "./types.js";

export {
  JsonApiError,
  JsonApiProtocolError,
  isJsonApiError,
  isJsonApiProtocolError,
  type JsonApiErrorOptions,
  type JsonApiProtocolErrorOptions,
} from "./errors.js";

export {
  isCollectionDocument,
  isErrorObject,
  isJsonObject,
  isJsonValue,
  isMetaDocument,
  isRecord,
  isResourceIdentifier,
  isResourceObject,
  isSingleDocument,
  parseCollectionDocument,
  parseDocument,
  parseErrorDocument,
  parseSingleDocument,
} from "./parse.js";

export {
  appendQuery,
  buildQueryParams,
  buildQueryString,
  type FilterValue,
  type JsonApiQueryParams,
  type PageParams,
  type QueryScalar,
  type SortSpec,
} from "./query.js";

export {
  relationshipPayload,
  resourcePayload,
  resourceRef,
  type JsonApiRequestBody,
  type JsonApiRequestResource,
  type RelationshipInput,
  type RelationshipPayloadObject,
  type ResourcePayloadInput,
} from "./payload.js";

export {
  hydrateMany,
  hydrateOne,
  hydrateResource,
  indexIncluded,
  lookupIncluded,
  resolveRelationship,
  type HydratedRelationshipValue,
  type HydratedResource,
  type IncludedIndex,
} from "./hydrate.js";

export {
  createJsonApiClient,
  type FetchFn,
  type JsonApiClient,
  type JsonApiClientOptions,
  type JsonApiDecodeOptions,
  type JsonApiRequestContext,
  type JsonApiRequestOptions,
  type JsonApiResponse,
} from "./client.js";
