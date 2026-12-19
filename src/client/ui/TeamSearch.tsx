import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown, FileText, LoaderCircle, Search, SlidersHorizontal, X } from "lucide-react";
import { api, ApiError } from "../api";
import type { DocumentSummary, Space } from "../../shared/types";
import "./search.css";

type SearchReply = {
  documents: DocumentSummary[];
  hasMore: boolean;
  nextOffset: number | null;
};
type TeamSearchProps = {
  teamId: string;
  spaces: Space[];
  spaceId?: string;
  onOpen: (document: DocumentSummary) => void;
  onAuthError: (error: unknown) => void;
};

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const lower = text.toLocaleLowerCase();
  const wanted = needle.toLocaleLowerCase();
  const pieces: ReactNode[] = [];
  let cursor = 0;
  let index = lower.indexOf(wanted);
  while (index >= 0) {
    if (index > cursor) pieces.push(text.slice(cursor, index));
    pieces.push(<mark key={`${index}-${cursor}`}>{text.slice(index, index + needle.length)}</mark>);
    cursor = index + needle.length;
    index = lower.indexOf(wanted, cursor);
  }
  if (cursor < text.length) pieces.push(text.slice(cursor));
  return <>{pieces}</>;
}

function excerptWindow(text: string, query: string) {
  const limit = 150;
  if (text.length <= limit) return text;
  const needle = query.trim();
  const match = needle ? text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase()) : -1;
  if (match < 0) return `${text.slice(0, limit - 1)}…`;
  const start = Math.max(0, Math.min(match - 10, text.length - limit + 1));
  const end = Math.min(text.length, start + limit - 1);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

export function TeamSearch({ teamId, spaces, spaceId, onOpen, onAuthError }: TeamSearchProps) {
  const [query, setQuery] = useState("");
  const [onlyCurrentSpace, setOnlyCurrentSpace] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const queryRef = useRef(query);
  queryRef.current = query.trim();
  const spaceFilterId = onlyCurrentSpace ? spaceId : undefined;
  const currentSpaceName = spaces.find((space) => space.id === spaceId)?.name;

  const requestPage = useCallback(
    async (search: string, offset: number, append: boolean, requestId: number) => {
      const params = new URLSearchParams({
        q: search,
        offset: String(offset),
        limit: "20",
      });
      if (spaceFilterId) params.set("spaceId", spaceFilterId);
      try {
        const result = await api.get<SearchReply>(
          `/teams/${encodeURIComponent(teamId)}/search?${params.toString()}`,
        );
        if (requestId !== sequence.current || queryRef.current !== search) return;
        setDocuments((previous) => (append ? [...previous, ...result.documents] : result.documents));
        setHasMore(result.hasMore);
        setError("");
      } catch (cause) {
        if (requestId !== sequence.current || queryRef.current !== search) return;
        if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) onAuthError(cause);
        setError(cause instanceof Error ? cause.message : "搜索失败，请稍后重试。");
        if (!append) {
          setDocuments([]);
          setHasMore(false);
        }
      } finally {
        if (requestId === sequence.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [onAuthError, spaceFilterId, teamId],
  );

  useEffect(() => {
    const search = query.trim();
    const requestId = ++sequence.current;
    setDocuments([]);
    setHasMore(false);
    setError("");
    setActiveIndex(-1);
    if (!search) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => void requestPage(search, 0, false, requestId), 250);
    return () => {
      window.clearTimeout(timer);
      sequence.current++;
    };
  }, [query, requestPage]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.key === "Process") return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return;
        event.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (open && activeIndex >= 0)
      rootRef.current?.querySelector(".ts-search-hit.is-active")?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const close = () => {
    setOpen(false);
    setActiveIndex(-1);
  };

  const loadMore = () => {
    if (!hasMore || loadingMore || loading || !query.trim()) return;
    const requestId = sequence.current;
    setLoadingMore(true);
    setError("");
    void requestPage(query.trim(), documents.length, true, requestId);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.key === "Process") return;
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        close();
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open) setOpen(true);
      if (!documents.length) return;
      event.preventDefault();
      setActiveIndex((index) =>
        event.key === "ArrowDown"
          ? (index + 1) % documents.length
          : index <= 0
            ? documents.length - 1
            : index - 1,
      );
      return;
    }
    if (event.key === "Enter" && open && documents.length) {
      event.preventDefault();
      onOpen(documents[Math.max(0, activeIndex)]);
      setQuery("");
      close();
    }
  };

  return (
    <div
      className="ts-search"
      ref={rootRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
      }}
    >
      <div className="ts-search-input-wrap">
        <Search className="ts-search-leading-icon" size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          maxLength={100}
          autoComplete="off"
          aria-activedescendant={open && activeIndex >= 0 ? "ts-hit-" + activeIndex : undefined}
          aria-label="搜索团队文档"
          aria-expanded={open}
          aria-controls="ts-search-results"
          aria-autocomplete="list"
          placeholder="搜索文档…"
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            queryRef.current = event.target.value.trim();
            sequence.current += 1;
            setDocuments([]);
            setHasMore(false);
            setError("");
            setLoading(false);
            setLoadingMore(false);
            setActiveIndex(-1);
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={onInputKeyDown}
        />
        {query ? (
          <button
            type="button"
            className="ts-search-clear"
            aria-label="清除搜索"
            onClick={() => {
              queryRef.current = "";
              sequence.current += 1;
              setDocuments([]);
              setHasMore(false);
              setError("");
              setLoading(false);
              setLoadingMore(false);
              setActiveIndex(-1);
              setQuery("");
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            <X size={14} />
          </button>
        ) : (
          <kbd className="ts-search-shortcut" aria-hidden="true">
            {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}
          </kbd>
        )}
      </div>
      {open && (
        <section className="ts-search-panel" aria-label="搜索结果">
          <div className="ts-search-panel-head">
            <span>{query.trim() ? "搜索结果" : "快速搜索"}</span>
            {spaceId && (
              <button
                type="button"
                className={`ts-search-scope${onlyCurrentSpace ? " is-active" : ""}`}
                aria-pressed={onlyCurrentSpace}
                onClick={() => {
                  sequence.current += 1;
                  setDocuments([]);
                  setHasMore(false);
                  setError("");
                  setLoading(false);
                  setLoadingMore(false);
                  setActiveIndex(-1);
                  setOnlyCurrentSpace((value) => !value);
                }}
              >
                <SlidersHorizontal size={13} />
                {onlyCurrentSpace
                  ? currentSpaceName
                    ? `仅此知识库 · ${currentSpaceName}`
                    : "仅此知识库"
                  : "全部知识库"}
              </button>
            )}
          </div>
          {!query.trim() ? (
            <div className="ts-search-hint">
              <span className="ts-search-hint-icon">
                <Search size={16} />
              </span>
              <span>输入关键词，搜索团队内可见文档</span>
            </div>
          ) : loading ? (
            <div className="ts-search-state">
              <LoaderCircle size={16} className="ts-search-spin" />
              正在搜索…
            </div>
          ) : error && documents.length === 0 ? (
            <div className="ts-search-state is-error" role="alert">
              {error}
            </div>
          ) : documents.length === 0 ? (
            <div className="ts-search-state">没有找到匹配的文档</div>
          ) : (
            <>
              <div
                className="ts-search-results"
                id="ts-search-results"
                role="listbox"
                aria-label="文档搜索结果"
              >
                {documents.map((document, index) => {
                  const spaceName = spaces.find((space) => space.id === document.spaceId)?.name ?? "知识库";
                  return (
                    <button
                      type="button"
                      role="option"
                      id={"ts-hit-" + index}
                      aria-selected={index === activeIndex}
                      className={`ts-search-hit${index === activeIndex ? " is-active" : ""}`}
                      key={document.id}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => {
                        onOpen(document);
                        setQuery("");
                        close();
                      }}
                    >
                      <span className="ts-search-hit-icon">
                        <FileText size={16} />
                      </span>
                      <span className="ts-search-hit-copy">
                        <strong>
                          <Highlight text={document.title || "未命名文档"} query={query} />
                        </strong>
                        <span className="ts-search-excerpt">
                          <Highlight
                            text={excerptWindow(document.excerpt || "暂无摘要", query)}
                            query={query}
                          />
                        </span>
                      </span>
                      <span className="ts-search-space">{spaceName}</span>
                    </button>
                  );
                })}
              </div>
              {hasMore && (
                <button type="button" className="ts-search-more" disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? (
                    <LoaderCircle size={14} className="ts-search-spin" />
                  ) : (
                    <ArrowDown size={14} />
                  )}
                  {error ? "加载失败，重试" : "加载更多"}
                </button>
              )}
              <div className="ts-search-footer">
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <span>选择</span>
                <kbd>↵</kbd>
                <span>打开</span>
                <kbd>Esc</kbd>
                <span>关闭</span>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
