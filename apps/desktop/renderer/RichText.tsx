import { Fragment, useMemo, type ReactNode } from "react";

const allowed = new Set(["P", "B", "STRONG", "I", "EM", "UL", "OL", "LI", "BR"]);
function render(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const children = Array.from(element.childNodes).map((child, i) => render(child, i));
  if (!allowed.has(element.tagName)) return <Fragment key={key}>{children}</Fragment>;
  const Tag = element.tagName.toLowerCase() as "p" | "b" | "strong" | "i" | "em" | "ul" | "ol" | "li" | "br";
  return <Tag key={key}>{Tag === "br" ? undefined : children}</Tag>;
}
export function RichText({ value }: { value: string }) {
  const content = useMemo(() => {
    const document = new DOMParser().parseFromString(value, "text/html");
    return Array.from(document.body.childNodes).map((node, i) => render(node, i));
  }, [value]);
  return <div className="rich-text">{content}</div>;
}
