import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { isRichEmpty, parseHtmlToNodes, toggleTaskItemInDoc, type HtmlElementNode, type JSONContent } from "../src/components/rich-text/viewer-core.ts";

describe("isRichEmpty", () => {
  it("treats null, undefined, blank strings, and empty HTML/JSON as empty", () => {
    assert.equal(isRichEmpty(null), true);
    assert.equal(isRichEmpty(undefined), true);
    assert.equal(isRichEmpty(""), true);
    assert.equal(isRichEmpty("   \n\t  "), true);
    assert.equal(isRichEmpty("<p></p>"), true);
    assert.equal(isRichEmpty("<p>&nbsp;</p><p><br /></p>"), true);
    assert.equal(isRichEmpty("<script>alert(1)</script>"), true);
    assert.equal(isRichEmpty("<style>body { color: red; }</style>"), true);
    assert.equal(isRichEmpty({ type: "doc", content: [{ type: "paragraph" }] }), true);
    assert.equal(
      isRichEmpty({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "   " }] }] }),
      true,
    );
    assert.equal(
      isRichEmpty({ type: "doc", content: [{ type: "image", attrs: { src: "javascript:alert(1)" } }] }),
      true,
    );
  });

  it("treats non-empty text, HTML, and valid images as non-empty", () => {
    assert.equal(isRichEmpty("plain text"), false);
    assert.equal(isRichEmpty("<p>Hello</p>"), false);
    assert.equal(isRichEmpty('<p><img src="/api/v1/files/1.png" alt="img" /></p>'), false);
    assert.equal(
      isRichEmpty({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }] }),
      false,
    );
    assert.equal(
      isRichEmpty({ type: "doc", content: [{ type: "image", attrs: { src: "https://example.com/a.png" } }] }),
      false,
    );
  });
});

describe("parseHtmlToNodes", () => {
  it("strips script, style, iframe, svg and event/style attributes", () => {
    const nodes = parseHtmlToNodes(
      '<script>alert(1)</script><style>.x{display:none}</style><iframe src="https://evil.com"></iframe><svg onload="alert(1)"><circle /></svg><p onclick="alert(1)" style="color:red" ONFOCUS="evil()">Safe</p>',
    );
    assert.equal(nodes.length, 1);
    const p = nodes[0] as HtmlElementNode;
    assert.equal(p.type, "element");
    assert.equal(p.tag, "p");
    assert.deepEqual(p.attrs, {});
    assert.deepEqual(p.children, [{ type: "text", text: "Safe" }]);
  });

  it("strips unclosed script tags cleanly", () => {
    const nodes = parseHtmlToNodes("<p>Before</p><script>alert(1)");
    assert.equal(nodes.length, 1);
    assert.equal((nodes[0] as HtmlElementNode).tag, "p");
  });

  it("enforces strict URL protocol allowlist on links and images", () => {
    const nodes = parseHtmlToNodes(
      [
        '<a href="https://example.com/a">https</a>',
        '<a href="http://example.com/b">http</a>',
        '<a href="mailto:test@example.com">mail</a>',
        '<a href="/tasks/VTX-1">rel</a>',
        '<a href="#heading">hash</a>',
        '<a href="javascript:alert(1)">js</a>',
        '<a href="&#106;avascript:alert(1)">ent-js</a>',
        '<a href="java&#x09;script:alert(1)">tab-js</a>',
        '<a href="data:text/html,<script>alert(1)</script>">data</a>',
        '<a href="//evil.com/x">proto-rel</a>',
        '<a href="/\\evil.com">slash-backslash</a>',
        '<img src="/api/v1/a.png" alt="ok" />',
        '<img src="https://cdn.example.com/b.png" />',
        '<img src="javascript:alert(1)" alt="bad" />',
        '<img src="data:image/svg+xml,<svg/>" alt="bad2" />',
        '<img src="//evil.com/x.png" alt="bad3" />',
      ].join(""),
    );

    const els = nodes.filter((n): n is HtmlElementNode => n.type === "element");
    const links = els.filter((n) => n.tag === "a");
    assert.equal(links.length, 11);

    for (let i = 0; i < 5; i++) {
      assert.ok(links[i].attrs.href, `link ${i} should keep safe href`);
      assert.equal(links[i].attrs.target, "_blank");
      assert.equal(links[i].attrs.rel, "noopener noreferrer nofollow");
    }
    for (let i = 5; i < 11; i++) {
      assert.equal(links[i].attrs.href, undefined, `unsafe link ${i} must strip href`);
    }

    const imgs = els.filter((n) => n.tag === "img");
    assert.equal(imgs.length, 2);
    assert.equal(imgs[0].attrs.src, "/api/v1/a.png");
    assert.equal(imgs[1].attrs.src, "https://cdn.example.com/b.png");
  });

  it("decodes HTML entities in text and attributes in a single pass", () => {
    const nodes = parseHtmlToNodes('<p>&lt;b&gt; &amp; &quot;hi&#39; &nbsp; &#65; &#x42; &amp;lt;</p>');
    const p = nodes[0] as HtmlElementNode;
    assert.deepEqual(p.children, [{ type: "text", text: '<b> & "hi\' \u00a0 A B &lt;' }]);
  });

  it("preserves structure for task lists, code blocks, unwraps unknown tags, and filters unsafe inputs", () => {
    const html =
      '<section><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked" /></label><div><p>Done</p></div></li></ul></section>' +
      '<pre><code class="language-ts foo">const x = 1;</code></pre>' +
      '<input type="password" value="secret" />';
    const nodes = parseHtmlToNodes(html);
    assert.equal(nodes.length, 2);

    const ul = nodes[0] as HtmlElementNode;
    assert.equal(ul.tag, "ul");
    assert.equal(ul.attrs["data-type"], "taskList");
    const li = ul.children[0] as HtmlElementNode;
    assert.equal(li.tag, "li");
    assert.equal(li.attrs["data-type"], "taskItem");
    assert.equal(li.attrs["data-checked"], "true");
    const label = li.children[0] as HtmlElementNode;
    const checkbox = label.children[0] as HtmlElementNode;
    assert.equal(checkbox.tag, "input");
    assert.equal(checkbox.attrs.type, "checkbox");
    assert.equal(checkbox.attrs.checked, "true");
    assert.equal(checkbox.attrs.disabled, "true");

    const pre = nodes[1] as HtmlElementNode;
    assert.equal(pre.tag, "pre");
    const code = pre.children[0] as HtmlElementNode;
    assert.equal(code.tag, "code");
    assert.equal(code.attrs.class, "language-ts");
  });
});

describe("toggleTaskItemInDoc", () => {
  it("toggles a taskItem immutably and preserves untouched siblings", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }],
            },
            {
              type: "taskItem",
              attrs: { checked: true },
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Two" }] },
                {
                  type: "taskList",
                  content: [
                    {
                      type: "taskItem",
                      attrs: { checked: false },
                      content: [{ type: "paragraph", content: [{ type: "text", text: "Nested" }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Footer" }] },
      ],
    };

    const next = toggleTaskItemInDoc(doc, [0, 0], true);
    assert.notEqual(next, doc);
    assert.equal(next.content?.[0]?.content?.[0]?.attrs?.checked, true);
    assert.equal(doc.content?.[0]?.content?.[0]?.attrs?.checked, false);
    assert.equal(next.content?.[0]?.content?.[1], doc.content?.[0]?.content?.[1]);
    assert.equal(next.content?.[1], doc.content?.[1]);

    const nestedNext = toggleTaskItemInDoc(next, [0, 1, 1, 0], true);
    assert.equal(nestedNext.content?.[0]?.content?.[1]?.content?.[1]?.content?.[0]?.attrs?.checked, true);
    assert.equal(next.content?.[0]?.content?.[1]?.content?.[1]?.content?.[0]?.attrs?.checked, false);
  });

  it("returns original doc when path is invalid or does not target a taskItem", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Not a task" }] }],
    };
    assert.equal(toggleTaskItemInDoc(doc, [], true), doc);
    assert.equal(toggleTaskItemInDoc(doc, [0], true), doc);
    assert.equal(toggleTaskItemInDoc(doc, [99], true), doc);
  });
});
