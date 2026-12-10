import type { StandardSchemaIssue } from "./schema.js";
import type { JsonApiErrorObject, JsonApiLinks, JsonObject } from "./types.js";

const ATTRIBUTES_POINTER_PREFIX = "/data/attributes/";

function unescapeJsonPointerToken(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function deriveErrorMessage(
  status: number,
  statusText: string,
  errors: readonly JsonApiErrorObject[],
): string {
  const first = errors[0];
  if (first !== undefined) {
    const candidate = first.detail ?? first.title ?? first.code;
    if (candidate !== undefined && candidate.length > 0) {
      return candidate;
    }
  }
  const suffix = statusText.trim();
  return suffix.length > 0 ? `HTTP ${status} ${suffix}` : `HTTP ${status}`;
}

export interface JsonApiProtocolErrorOptions {
  readonly status?: number;
  readonly raw?: unknown;
  readonly cause?: unknown;
}

/**
 * Thrown when an HTTP response body is not valid JSON or violates the JSON:API v1.1 structure.
 */
export class JsonApiProtocolError extends Error {
  readonly status?: number;
  readonly raw?: unknown;

  constructor(message: string, options?: JsonApiProtocolErrorOptions) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "JsonApiProtocolError";
    Object.setPrototypeOf(this, new.target.prototype);
    if (options?.status !== undefined) {
      this.status = options.status;
    }
    if (options !== undefined && "raw" in options) {
      this.raw = options.raw;
    }
  }
}

export interface JsonApiValidationErrorOptions extends JsonApiProtocolErrorOptions {
  readonly issues: readonly StandardSchemaIssue[];
  readonly resourceType?: string;
  readonly resourceId?: string;
}

/**
 * Thrown when a Standard Schema v1 decoder rejects a resource's attributes.
 */
export class JsonApiValidationError extends JsonApiProtocolError {
  readonly issues: readonly StandardSchemaIssue[];
  readonly resourceType?: string;
  readonly resourceId?: string;

  constructor(message: string, options: JsonApiValidationErrorOptions) {
    super(message, options);
    this.name = "JsonApiValidationError";
    Object.setPrototypeOf(this, new.target.prototype);
    this.issues = options.issues;
    if (options.resourceType !== undefined) {
      this.resourceType = options.resourceType;
    }
    if (options.resourceId !== undefined) {
      this.resourceId = options.resourceId;
    }
  }
}

export interface JsonApiErrorOptions {
  readonly status: number;
  readonly statusText: string;
  readonly errors: readonly JsonApiErrorObject[];
  readonly response: Response;
  readonly meta?: JsonObject;
  readonly links?: JsonApiLinks;
}

/**
 * Thrown when the server responds with a non-2xx HTTP status and parsed JSON:API error objects.
 */
export class JsonApiError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly errors: readonly JsonApiErrorObject[];
  readonly response: Response;
  readonly meta?: JsonObject;
  readonly links?: JsonApiLinks;

  constructor(options: JsonApiErrorOptions) {
    super(deriveErrorMessage(options.status, options.statusText, options.errors));
    this.name = "JsonApiError";
    Object.setPrototypeOf(this, new.target.prototype);
    this.status = options.status;
    this.statusText = options.statusText;
    this.errors = options.errors;
    this.response = options.response;
    if (options.meta !== undefined) {
      this.meta = options.meta;
    }
    if (options.links !== undefined) {
      this.links = options.links;
    }
  }

  /**
   * Collects validation messages keyed by attribute name from `/data/attributes/<field>` pointers.
   */
  fieldErrors(): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    for (const err of this.errors) {
      const pointer = err.source?.pointer;
      if (pointer === undefined || !pointer.startsWith(ATTRIBUTES_POINTER_PREFIX)) {
        continue;
      }
      const rawField = pointer.slice(ATTRIBUTES_POINTER_PREFIX.length);
      if (rawField.length === 0) {
        continue;
      }
      const field = rawField
        .split("/")
        .map(unescapeJsonPointerToken)
        .join("/");
      const message = err.detail ?? err.title ?? err.code ?? "Invalid value";
      const list = result[field];
      if (list !== undefined) {
        list.push(message);
      } else {
        result[field] = [message];
      }
    }
    return result;
  }

  byPointer(pointer: string): readonly JsonApiErrorObject[] {
    return this.errors.filter((err) => err.source?.pointer === pointer);
  }

  byParameter(parameter: string): readonly JsonApiErrorObject[] {
    return this.errors.filter((err) => err.source?.parameter === parameter);
  }

  byCode(code: string): readonly JsonApiErrorObject[] {
    return this.errors.filter((err) => err.code === code);
  }

  hasStatus(status: number): boolean {
    const expected = String(status);
    return this.status === status || this.errors.some((err) => err.status === expected);
  }
}

export function isJsonApiError(error: unknown): error is JsonApiError {
  return error instanceof JsonApiError;
}

export function isJsonApiProtocolError(error: unknown): error is JsonApiProtocolError {
  return error instanceof JsonApiProtocolError;
}

export function isJsonApiValidationError(error: unknown): error is JsonApiValidationError {
  return error instanceof JsonApiValidationError;
}
