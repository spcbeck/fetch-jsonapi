import { describe, expect, it } from "vitest";
import {
  JsonApiError,
  JsonApiProtocolError,
  isJsonApiError,
  isJsonApiProtocolError,
} from "../src/index.js";

describe("JsonApiError & JsonApiProtocolError", () => {
  it("extracts RFC 6901 fieldErrors and filters by pointer, parameter, code, and status", () => {
    const response = new Response(null, { status: 422, statusText: "Unprocessable Entity" });
    const err = new JsonApiError({
      status: 422,
      statusText: "Unprocessable Entity",
      response,
      meta: { requestId: "req-42" },
      errors: [
        {
          status: "422",
          code: "blank",
          title: "Validation Failed",
          detail: "Title cannot be blank",
          source: { pointer: "/data/attributes/title" },
        },
        {
          status: "422",
          code: "too_short",
          detail: "Title must be at least 3 characters",
          source: { pointer: "/data/attributes/title" },
        },
        {
          status: "422",
          code: "invalid_slash",
          title: "Invalid Key",
          source: { pointer: "/data/attributes/a~1b~0c/nested" },
        },
        {
          status: "400",
          code: "invalid_include",
          detail: "Include path 'secret' is not supported",
          source: { parameter: "include" },
        },
        {
          status: "422",
          code: "missing_author",
          detail: "Author must exist",
          source: { pointer: "/data/relationships/author/data" },
        },
      ],
    });

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("JsonApiError");
    expect(err.message).toBe("Title cannot be blank");
    expect(isJsonApiError(err)).toBe(true);
    expect(isJsonApiProtocolError(err)).toBe(false);

    expect(err.fieldErrors()).toEqual({
      title: ["Title cannot be blank", "Title must be at least 3 characters"],
      "a/b~c/nested": ["Invalid Key"],
    });

    expect(err.byPointer("/data/relationships/author/data")).toHaveLength(1);
    expect(err.byParameter("include")).toHaveLength(1);
    expect(err.byCode("too_short")).toHaveLength(1);
    expect(err.hasStatus(422)).toBe(true);
    expect(err.hasStatus(400)).toBe(true);
    expect(err.hasStatus(500)).toBe(false);
    expect(err.meta).toEqual({ requestId: "req-42" });
  });

  it("falls back to HTTP status text when error objects lack detail/title/code", () => {
    const response = new Response(null, { status: 500, statusText: "Internal Server Error" });
    const err = new JsonApiError({
      status: 500,
      statusText: "Internal Server Error",
      response,
      errors: [{}],
    });

    expect(err.message).toBe("HTTP 500 Internal Server Error");
  });

  it("constructs JsonApiProtocolError cleanly with optional status and cause", () => {
    const cause = new SyntaxError("Unexpected token");
    const err = new JsonApiProtocolError("Malformed JSON", {
      status: 200,
      raw: "{bad",
      cause,
    });

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("JsonApiProtocolError");
    expect(err.status).toBe(200);
    expect(err.raw).toBe("{bad");
    expect(err.cause).toBe(cause);
    expect(isJsonApiProtocolError(err)).toBe(true);
    expect(isJsonApiError(err)).toBe(false);
  });
});
