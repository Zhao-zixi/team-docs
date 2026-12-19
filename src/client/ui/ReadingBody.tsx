import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertCircle, ArrowUp, Check, ChevronDown, Copy, ListTree } from "lucide-react";
import "./reading.css";

type Heading = { id: string; text: string; level: number };

function safeHref(href?: string): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href, window.location.origin);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

function CodeBlock({ children, ...props }: ComponentProps<"pre">) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const code = (children as React.ReactElement<{ children?: string }> | undefined)?.props?.children ?? "";
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), 2400);
  };
  return (
    <div className="reading-code-block">
      <pre {...props}>{children}</pre>
      <button
        type="button"
        className="reading-code-copy"
        onClick={() => void copy()}
        aria-label="复制代码"
        title={
          status === "failed"
            ? "复制失败，请检查浏览器权限后重试"
            : status === "copied"
              ? "已复制"
              : "复制代码"
        }
      >
        {status === "copied" ? (
          <Check size={14} aria-hidden="true" />
        ) : status === "failed" ? (
          <AlertCircle size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        <span>{status === "copied" ? "已复制" : status === "failed" ? "复制失败" : "复制"}</span>
      </button>
      <span className="reading-copy-status" aria-live="polite">
        {status === "failed" ? "复制失败，请重试或手动选择代码。" : status === "copied" ? "代码已复制。" : ""}
      </span>
    </div>
  );
}

export function ReadingBody({ body }: { body: string }) {
  const outlineId = useId().replace(/[^\w-]/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [activeId, setActiveId] = useState("");
  const [tocOpen, setTocOpen] = useState(false);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const container = rootRef.current;
    if (!container) return;
    const update = () => setWide(container.getBoundingClientRect().width >= 740);
    update();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 740));
    observer?.observe(container);
    return () => observer?.disconnect();
  }, []);

  useLayoutEffect(() => {
    const nodes = rootRef.current?.querySelectorAll<HTMLElement>(
      ".markdown-preview h1, .markdown-preview h2, .markdown-preview h3, .markdown-preview h4, .markdown-preview h5, .markdown-preview h6",
    );
    const found: Heading[] = [];
    nodes?.forEach((node, index) => {
      const id = `reading-${outlineId}-${index + 1}`;
      node.id = id;
      found.push({
        id,
        text: node.textContent ?? "",
        level: Number(node.tagName.slice(1)),
      });
    });
    setHeadings(found);
    setActiveId(found[0]?.id ?? "");
    setTocOpen(wide);
  }, [body, outlineId, wide]);

  useEffect(() => {
    if (!headings.length || typeof IntersectionObserver === "undefined") return;
    const elements = headings
      .map(({ id }) => rootRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`))
      .filter((node): node is HTMLElement => !!node);
    if (!elements.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      {
        root: document.querySelector(".content-panel"),
        rootMargin: "-12% 0px -72% 0px",
        threshold: 0,
      },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [headings]);

  const jumpTo = (id: string) => {
    const target = rootRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (!target) return;
    setActiveId(id);
    setTocOpen(wide);
    target.scrollIntoView({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  };

  return (
    <div className="reading-body" ref={rootRef}>
      {headings.length > 0 && (
        <nav className={`reading-outline${tocOpen ? " is-open" : ""}`} aria-label="文档大纲">
          <button
            type="button"
            className="reading-outline-toggle"
            aria-expanded={tocOpen}
            onClick={() => setTocOpen((open) => !open)}
          >
            <span>
              <ListTree size={15} aria-hidden="true" />
              本页目录 · {headings.length}
            </span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>
          <ol className="reading-outline-list">
            {headings.map((heading, index) => (
              <li key={heading.id} data-level={heading.level}>
                <button
                  type="button"
                  className={heading.id === activeId ? "is-current" : ""}
                  aria-current={heading.id === activeId ? "location" : undefined}
                  aria-label={`跳转到第 ${index + 1} 节：${heading.text}`}
                  onClick={() => jumpTo(heading.id)}
                >
                  {heading.text}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="reading-content">
        <div className="markdown-preview">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            skipHtml
            components={{
              a: ({ node: _node, href, children, ...props }) => {
                const link = safeHref(href);
                return link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer" {...props}>
                    {children}
                  </a>
                ) : (
                  <span>{children}</span>
                );
              },
              img: () => null,
              pre: ({ node: _node, ...props }) => <CodeBlock {...props} />,
            }}
          >
            {body}
          </ReactMarkdown>
        </div>
        <button
          type="button"
          className="reading-back-top"
          aria-label="返回顶部"
          title="返回顶部"
          onClick={() =>
            rootRef.current?.closest(".published-document")?.scrollIntoView({
              behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
              block: "start",
            })
          }
        >
          <ArrowUp size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
