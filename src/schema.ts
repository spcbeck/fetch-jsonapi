import { JsonApiProtocolError, JsonApiValidationError } from "./errors.js";
import { isJsonObject } from "./parse.js";
import type { AttributesDecoder, JsonObject } from "./types.js";

export interface StandardSchemaPathSegment {
  readonly key: PropertyKey;
}

export interface StandardSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | StandardSchemaPathSegment> | undefined;
}

export interface StandardSchemaSuccessResult<TOutput> {
  readonly value: TOutput;
  readonly issues?: undefined;
}

export interface StandardSchemaFailureResult {
  readonly issues: ReadonlyArray<StandardSchemaIssue>;
}

export type StandardSchemaResult<TOutput> =
  | StandardSchemaSuccessResult<TOutput>
  | StandardSchemaFailureResult;

export interface StandardSchemaProps<TInput = unknown, TOutput = TInput> {
  readonly version: 1;
  readonly vendor: string;
  readonly validate: (
    value: unknown,
  ) => StandardSchemaResult<TOutput> | Promise<StandardSchemaResult<TOutput>>;
  readonly types?:
    | {
        readonly input: TInput;
        readonly output: TOutput;
      }
    | undefined;
}

export interface StandardSchemaV1<TInput = unknown, TOutput = TInput> {
  readonly "~standard": StandardSchemaProps<TInput, TOutput>;
}

export function isStandardSchema(value: unknown): value is StandardSchemaV1 {
  if (typeof value !== "object" || value === null || !("~standard" in value)) {
    return false;
  }
  const props = value["~standard"];
  if (typeof props !== "object" || props === null) {
    return false;
  }
  if (!("version" in props) || props.version !== 1) {
    return false;
  }
  if (!("vendor" in props) || typeof props.vendor !== "string") {
    return false;
  }
  if (!("validate" in props) || typeof props.validate !== "function") {
    return false;
  }
  return true;
}

function formatPathSegment(segment: PropertyKey | StandardSchemaPathSegment): string {
  if (typeof segment === "object" && segment !== null && "key" in segment) {
    return String(segment.key);
  }
  return String(segment);
}

export function formatStandardSchemaIssues(
  issues: readonly StandardSchemaIssue[],
): string {
  return issues
    .map((issue) => {
      if (issue.path !== undefined && issue.path.length > 0) {
        const prefix = issue.path.map(formatPathSegment).join(".");
        return `${prefix}: ${issue.message}`;
      }
      return issue.message;
    })
    .join("; ");
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof value.then === "function"
  );
}

export interface DecoderContext {
  readonly type?: string;
  readonly id?: string;
  readonly status?: number;
}

function runStandardSchema<TAttrs>(
  schema: StandardSchemaV1<unknown, TAttrs>,
  input: unknown,
  context?: DecoderContext,
): TAttrs {
  const result = schema["~standard"].validate(input);
  if (isThenable(result)) {
    throw new JsonApiProtocolError(
      "Async Standard Schema validators are not supported in synchronous decoding",
      {
        ...(context?.status !== undefined ? { status: context.status } : {}),
        raw: input,
      },
    );
  }
  if (result.issues !== undefined) {
    const summary = formatStandardSchemaIssues(result.issues);
    const targetLabel =
      context?.type !== undefined && context.id !== undefined
        ? ` for ${context.type}:${context.id}`
        : "";
    const detail = summary.length > 0 ? `: ${summary}` : "";
    throw new JsonApiValidationError(
      `Invalid attributes${targetLabel}${detail}`,
      {
        issues: result.issues,
        ...(context?.type !== undefined ? { resourceType: context.type } : {}),
        ...(context?.id !== undefined ? { resourceId: context.id } : {}),
        ...(context?.status !== undefined ? { status: context.status } : {}),
        raw: input,
      },
    );
  }
  return result.value;
}

export function runAttributesDecoder<TAttrs>(
  decoder: AttributesDecoder<TAttrs>,
  attributes: JsonObject,
  context?: DecoderContext,
): TAttrs {
  if (typeof decoder === "function") {
    return decoder(attributes);
  }
  return runStandardSchema(decoder, attributes, context);
}

export function runDecoderOnUnknown<TAttrs>(
  decoder: AttributesDecoder<TAttrs>,
  attributes: unknown,
  context?: DecoderContext,
): TAttrs {
  if (typeof decoder === "function") {
    if (!isJsonObject(attributes)) {
      throw new JsonApiProtocolError(
        "Expected JSON object attributes for function decoder",
        {
          ...(context?.status !== undefined ? { status: context.status } : {}),
          raw: attributes,
        },
      );
    }
    return decoder(attributes);
  }
  return runStandardSchema(decoder, attributes, context);
}
