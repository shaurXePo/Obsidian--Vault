"use client";

import Link from "next/link";
import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { headingId, missingHref, noteHref, tagHref, type Resolver } from "@/lib/links";
import { useNotes } from "./NotesContext";

// Code, maths, link URLs and HTML are left alone; wikilinks and #tags elsewhere become links.
const PROTECTED = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\]\([^)]*\)|<[^>\n]+>)/g;
const WIKILINK = /(!?)\[\[([^\[\]|#]*)(?:#([^\[\]|]*))?(?:\|([^\[\]]*))?\]\]/g;
const TAG = /(?<![\p{L}\p{N}_/#&])#([\p{L}\p{N}_/-]*[\p{L}_][\p{L}\p{N}_/-]*)/gu;

const escapeText = (s: string) => s.replace(/([\\[\]*_`])/g, "\\$1");

function linkify(text: string, resolver: Resolver): string {
  return text
    .replace(WIKILINK, (_m, _embed: string, target: string, heading?: string, alias?: string) => {
      const label = alias?.trim() || (target.trim() ? target.trim() + (heading ? ` › ${heading}` : "") : heading ?? "");
      if (!target.trim()) return heading ? `[${escapeText(label)}](<#${headingId(heading)}>)` : _m;
      const path = resolver.resolve(target);
      const href = path ? noteHref(path, heading) : missingHref(target.trim());
      return `[${escapeText(label)}](<${href}>${path ? "" : ' "Not written yet"'})`;
    })
    .replace(TAG, (_m, tag: string) => `[#${escapeText(tag)}](<${tagHref(tag.toLowerCase())}>)`);
}

// Obsidian shows a line that is just $$…$$ as a display equation; remark-math needs the $$ on their own lines.
const ONE_LINE_DISPLAY_MATH = /^([ \t]*)\$\$([^$\n]+)\$\$[ \t]*$/gm;

export function preprocess(markdown: string, resolver: Resolver): string {
  return markdown
    .replace(ONE_LINE_DISPLAY_MATH, "$1$$$$\n$1$2\n$1$$$$")
    .split(PROTECTED)
    .map((part, i) => (i % 2 === 1 ? part : linkify(part, resolver)))
    .join("");
}

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : isValidElement<{ children?: ReactNode }>(c) ? textOf(c.props.children) : ""))
    .join("");
}

function heading(Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
  return function Heading({ children }: { children?: ReactNode }) {
    return <Tag id={headingId(textOf(children))}>{children}</Tag>;
  };
}

const components: Components = {
  a({ href = "", title, children }) {
    if (href.startsWith("/")) {
      const missing = href.startsWith("/missing/");
      const tag = href.startsWith("/tag/");
      return (
        <Link href={href} title={title} className={missing ? "internal-link is-unresolved" : tag ? "tag" : "internal-link"}>
          {children}
        </Link>
      );
    }
    if (href.startsWith("#")) return <a href={href}>{children}</a>;
    return (
      <a href={href} title={title} className="external-link" target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  },
  h1: heading("h1"),
  h2: heading("h2"),
  h3: heading("h3"),
  h4: heading("h4"),
  h5: heading("h5"),
  h6: heading("h6"),
  input({ type, checked }) {
    return type === "checkbox" ? <input type="checkbox" checked={!!checked} readOnly className="task-checkbox" /> : null;
  },
};

export function Markdown({ children }: { children: string }) {
  const { resolver } = useNotes();
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={components}>
        {preprocess(children, resolver)}
      </ReactMarkdown>
    </div>
  );
}
