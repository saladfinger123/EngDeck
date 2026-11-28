import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { getInterceptedNavHref } from "../src/lib/doc-leave-guard.ts";

describe("getInterceptedNavHref", () => {
  const currentHref = "https://engdeck.example.com/docs/42?view=ai_context";

  it("intercepts same-origin in-app routes and preserves query and hash", () => {
    assert.equal(
      getInterceptedNavHref({ href: "/docs/99#section-2", target: null, hasDownload: false, currentHref }),
      "/docs/99#section-2",
    );
    assert.equal(
      getInterceptedNavHref({ href: "https://engdeck.example.com/tasks?scope=all", target: "_self", hasDownload: false, currentHref }),
      "/tasks?scope=all",
    );
  });

  it("ignores same-page hash links, external origins, downloads, and new tabs", () => {
    assert.equal(
      getInterceptedNavHref({ href: "#heading-1", target: null, hasDownload: false, currentHref }),
      null,
    );
    assert.equal(
      getInterceptedNavHref({ href: "https://example.com/other", target: null, hasDownload: false, currentHref }),
      null,
    );
    assert.equal(
      getInterceptedNavHref({ href: "/docs/99", target: "_blank", hasDownload: false, currentHref }),
      null,
    );
    assert.equal(
      getInterceptedNavHref({ href: "/api/v1/attachments/1", target: null, hasDownload: true, currentHref }),
      null,
    );
    assert.equal(
      getInterceptedNavHref({ href: "mailto:user@example.com", target: null, hasDownload: false, currentHref }),
      null,
    );
  });
});
