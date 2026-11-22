"use client";

import "./rich-text.css";
import { createElement, Fragment, useCallback, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  isRichEmpty,
  parseHtmlToNodes,
  sanitizeHref,
  sanitizeImageSrc,
  toggleTaskItemInDoc,
  type HtmlNode,
  type ImageUploader,
  type JSONContent,
  type RichContent,
  type RichValue,
} from "./viewer-core";

export {
  isRichEmpty,
  parseHtmlToNodes,
  toggleTaskItemInDoc,
  type HtmlNode,
  type ImageUploader,
  type JSONContent,
  type RichContent,
  type RichValue,
};

function renderTextWithMarks(node: JSONContent, key: string): ReactNode {
  let out: ReactNode = node.text ?? "";
  if (!Array.isArray(node.marks) || !node.marks.length) return <Fragment key={key}>{out}</Fragment>;
  for (let i = 0; i < node.marks.length; i++) {
    const mark = node.marks[i];
    if (!mark) continue;
    switch (mark.type) {
      case "bold":
        out = <strong>{out}</strong>;
        break;
      case "italic":
        out = <em>{out}</em>;
        break;
      case "underline":
        out = <u>{out}</u>;
        break;
      case "strike":
        out = <s>{out}</s>;
        break;
      case "code":
        out = <code>{out}</code>;
        break;
      case "link": {
        const href = typeof mark.attrs?.href === "string" ? sanitizeHref(mark.attrs.href) : null;
        if (href) {
          out = (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {out}
            </a>
          );
        }
        break;
      }
      default:
        break;
    }
  }
  return <Fragment key={key}>{out}</Fragment>;
}

function renderJsonChildren(
  nodes: JSONContent[] | undefined,
  path: number[],
  onToggle?: (path: number[], checked: boolean) => void,
): ReactNode {
  if (!nodes?.length) return null;
  return nodes.map((child, idx) => renderJsonNode(child, [...path, idx], `${path.join("-")}-${idx}`, onToggle));
}

function renderJsonNode(
  node: JSONContent,
  path: number[],
  key: string,
  onToggle?: (path: number[], checked: boolean) => void,
): ReactNode {
  switch (node.type) {
    case "doc":
      return <Fragment key={key}>{renderJsonChildren(node.content, path, onToggle)}</Fragment>;
    case "paragraph": {
      const children = renderJsonChildren(node.content, path, onToggle);
      return <p key={key}>{children ?? <br />}</p>;
    }
    case "heading": {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
      const children = renderJsonChildren(node.content, path, onToggle);
      if (level === 1) return <h1 key={key}>{children}</h1>;
      if (level === 2) return <h2 key={key}>{children}</h2>;
      return <h3 key={key}>{children}</h3>;
    }
    case "bulletList":
      return <ul key={key}>{renderJsonChildren(node.content, path, onToggle)}</ul>;
    case "orderedList": {
      const start = typeof node.attrs?.start === "number" && node.attrs.start !== 1 ? node.attrs.start : undefined;
      return (
        <ol key={key} start={start}>
          {renderJsonChildren(node.content, path, onToggle)}
        </ol>
      );
    }
    case "listItem":
      return <li key={key}>{renderJsonChildren(node.content, path, onToggle)}</li>;
    case "taskList":
      return (
        <ul key={key} data-type="taskList">
          {renderJsonChildren(node.content, path, onToggle)}
        </ul>
      );
    case "taskItem": {
      const checked = Boolean(node.attrs?.checked);
      return (
        <li key={key} data-type="taskItem" data-checked={checked ? "true" : "false"}>
          <label>
            <input
              type="checkbox"
              checked={checked}
              disabled={!onToggle}
              onChange={(e) => onToggle?.(path, e.target.checked)}
            />
          </label>
          <div>{renderJsonChildren(node.content, path, onToggle)}</div>
        </li>
      );
    }
    case "blockquote":
      return <blockquote key={key}>{renderJsonChildren(node.content, path, onToggle)}</blockquote>;
    case "codeBlock": {
      const lang = typeof node.attrs?.language === "string" && /^[a-z0-9_-]+$/i.test(node.attrs.language) ? node.attrs.language : null;
      const code = (node.content ?? []).map((c) => c.text ?? "").join("");
      return (
        <pre key={key}>
          <code className={lang ? `language-${lang}` : undefined}>{code}</code>
        </pre>
      );
    }
    case "horizontalRule":
      return <hr key={key} />;
    case "hardBreak":
      return <br key={key} />;
    case "image": {
      const src = typeof node.attrs?.src === "string" ? sanitizeImageSrc(node.attrs.src) : null;
      if (!src) return null;
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      const title = typeof node.attrs?.title === "string" ? node.attrs.title : undefined;
      // eslint-disable-next-line @next/next/no-img-element
      return <img key={key} src={src} alt={alt} title={title} />;
    }
    case "text":
      return renderTextWithMarks(node, key);
    default:
      return node.content ? <Fragment key={key}>{renderJsonChildren(node.content, path, onToggle)}</Fragment> : null;
  }
}

function renderHtmlNode(node: HtmlNode, key: string): ReactNode {
  if (node.type === "text") return node.text;
  const children = node.children.map((child, idx) => renderHtmlNode(child, `${key}-${idx}`));
  const { tag, attrs } = node;
  if (tag === "br") return <br key={key} />;
  if (tag === "hr") return <hr key={key} />;
  if (tag === "img") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img key={key} src={attrs.src} alt={attrs.alt ?? ""} title={attrs.title} />;
  }
  if (tag === "input") {
    return <input key={key} type="checkbox" checked={attrs.checked === "true"} readOnly disabled />;
  }
  if (tag === "a") {
    if (!attrs.href) return <Fragment key={key}>{children}</Fragment>;
    return (
      <a key={key} href={attrs.href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  }
  const props: Record<string, unknown> = { key };
  if (attrs["data-type"]) props["data-type"] = attrs["data-type"];
  if (attrs["data-checked"]) props["data-checked"] = attrs["data-checked"];
  if (attrs.start) props.start = Number(attrs.start);
  if (attrs.class) props.className = attrs.class;
  return createElement(tag, props, ...children);
}

function renderPlainText(text: string): ReactNode {
  return text.split(/\n{2,}/).map((para, pIdx) => {
    const lines = para.split("\n");
    return (
      <p key={`p-${pIdx}`}>
        {lines.map((line, lIdx) => (
          <Fragment key={`l-${lIdx}`}>
            {lIdx > 0 && <br />}
            {line}
          </Fragment>
        ))}
      </p>
    );
  });
}

/** Zero-TipTap read-only rich text renderer supporting TipTap JSON, sanitized HTML strings, and plain text. */
export function RichTextView({
  content,
  className,
  size = "default",
  onTaskToggle,
}: {
  content: RichContent;
  className?: string;
  size?: "default" | "lg";
  onTaskToggle?: (content: JSONContent) => Promise<boolean> | boolean;
}) {
  const [optimistic, setOptimistic] = useState<{ base: JSONContent; doc: JSONContent } | null>(null);
  const [pending, setPending] = useState(false);
  const jsonContent = typeof content === "object" && content !== null ? content : null;
  const activeDoc = jsonContent ? (optimistic && optimistic.base === jsonContent ? optimistic.doc : jsonContent) : null;

  const handleToggle = useCallback(
    (path: number[], checked: boolean) => {
      if (!onTaskToggle || !jsonContent || !activeDoc || pending) return;
      const previousDoc = activeDoc;
      const nextDoc = toggleTaskItemInDoc(activeDoc, path, checked);
      if (nextDoc === activeDoc) return;
      setOptimistic({ base: jsonContent, doc: nextDoc });
      setPending(true);
      void Promise.resolve(onTaskToggle(nextDoc))
        .then((saved) => {
          if (!saved) setOptimistic({ base: jsonContent, doc: previousDoc });
        })
        .catch(() => {
          setOptimistic({ base: jsonContent, doc: previousDoc });
        })
        .finally(() => {
          setPending(false);
        });
    },
    [onTaskToggle, jsonContent, activeDoc, pending],
  );

  if (!content) return null;

  const classes = cn("rich-text", size === "lg" && "rich-text-lg", className);

  if (typeof content === "string") {
    if (!content.trim()) return null;
    if (content.trimStart().startsWith("<")) {
      const nodes = parseHtmlToNodes(content);
      return <div className={classes}>{nodes.map((node, idx) => renderHtmlNode(node, `h-${idx}`))}</div>;
    }
    return <div className={classes}>{renderPlainText(content)}</div>;
  }

  return <div className={classes}>{renderJsonNode(activeDoc!, [], "doc", onTaskToggle ? handleToggle : undefined)}</div>;
}
