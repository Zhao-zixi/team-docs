import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  ListTree,
  LockKeyhole,
  Plus,
  Shield,
  Star,
  Users,
} from "lucide-react";
import type { AttentionItem, DocumentSummary, Space } from "../../shared/types";
import { api, ApiError } from "../api";

export type DirectoryRow = {
  document: DocumentSummary;
  depth: number;
  missingParent: boolean;
  invalidChain: boolean;
  hasVisibleChildren: boolean;
};
type Shelf = { recent: string[]; stars: string[] };
const emptyShelf: Shelf = { recent: [], stars: [] };
function readShelf(key: string): Shelf {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null");
    const ids = (values: unknown) =>
      Array.isArray(values) ? [...new Set(values.filter((v): v is string => typeof v === "string"))] : [];
    return { recent: ids(data?.recent).slice(0, 30), stars: ids(data?.stars) };
  } catch {
    return emptyShelf;
  }
}

// Never persist document content, titles or permissions. Resolve IDs against the live directory.
export function usePersonalShelf(identity: string, opened?: string) {
  const key = "teamshelf:shelf:v1:" + identity;
  const [snapshot, setSnapshot] = useState(() => ({ key, value: readShelf(key) }));
  const value = snapshot.key === key ? snapshot.value : emptyShelf;
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    const read = () => setSnapshot({ key, value: readShelf(key) });
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) read();
    };
    read();
    setTemporary(false);
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function update(change: (before: Shelf) => Shelf) {
    const next = change(temporary ? value : readShelf(key));
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
    setSnapshot({ key, value: next });
  }
  useEffect(() => {
    if (opened)
      update((prev) => ({
        ...prev,
        recent: [opened, ...prev.recent.filter((id) => id !== opened)].slice(0, 30),
      }));
  }, [opened, key]);
  return {
    ...value,
    temporary,
    toggle: (id: string) =>
      update((prev) => ({
        ...prev,
        stars: prev.stars.includes(id) ? prev.stars.filter((v) => v !== id) : [id, ...prev.stars],
      })),
    clearRecent: () => update((prev) => ({ ...prev, recent: [] })),
  };
}
type PersonalShelf = ReturnType<typeof usePersonalShelf>;
export function StarButton({ item, shelf }: { item: DocumentSummary; shelf: PersonalShelf }) {
  const active = shelf.stars.includes(item.id);
  const label = active ? "取消收藏" : "收藏文档";
  return (
    <button
      className="icon-button star-toggle"
      aria-label={label + "“" + item.title + "”"}
      title={label}
      aria-pressed={active}
      onClick={() => shelf.toggle(item.id)}
    >
      <Star size={17} fill={active ? "currentColor" : "none"} />
    </button>
  );
}
const tabs = [
  { id: "tree", label: "文档目录", Icon: ListTree },
  { id: "recent", label: "最近浏览", Icon: Clock3 },
  { id: "starred", label: "我的收藏", Icon: Star },
  { id: "plans", label: "复核与到期", Icon: CalendarClock },
] as const;
type View = (typeof tabs)[number]["id"];
function formatTime(value: string) {
  const d = new Date(value);
  return d.toLocaleString("zh-CN", {
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
function nextDate(plan: AttentionItem) {
  return Math.min(...[plan.reviewAt, plan.dueAt].flatMap((v) => (v ? [Date.parse(v)] : [])));
}
function PlanDates({ plan, now }: { plan: AttentionItem; now: number }) {
  return (
    <span className="plan-dates">
      {(
        [
          ["复核", plan.reviewAt],
          ["到期", plan.dueAt],
        ] as const
      ).map(
        ([label, date]) =>
          date && (
            <time key={label} dateTime={date} className={Date.parse(date) <= now ? "overdue" : ""}>
              {Date.parse(date) <= now ? (label === "复核" ? "待" : "已") : ""}
              {label} {formatTime(date)}
            </time>
          ),
      )}
    </span>
  );
}
type Props = {
  space: Space | null;
  userId: string;
  currentId?: string;
  rows: DirectoryRow[];
  docs: DocumentSummary[];
  shelf: PersonalShelf;
  ready: boolean;
  error: string;
  collapsed: ReadonlySet<string>;
  onCollapse: (id: string) => void;
  onOpen: (id: string, plan: boolean) => void;
  onCreate: (parent?: DocumentSummary) => void;
  onHome: () => void;
  onAccess: () => void;
  onPolicy: () => void;
  onRetry: () => void;
  onAuthError: (e: unknown) => void;
  onCreateSpace?: () => void;
};
export function LibraryDirectory({
  space,
  userId,
  currentId,
  docs,
  rows,
  shelf,
  ready,
  error,
  collapsed,
  onCollapse,
  onOpen,
  onHome,
  onCreate,
  onAccess,
  onPolicy,
  onRetry,
  onAuthError,
  onCreateSpace,
}: Props) {
  const home = !currentId;
  const [selected, setSelected] = useState<View>("tree");
  const view = home ? selected : "tree";
  const [mine, setMine] = useState(false);
  const [plans, setPlans] = useState<AttentionItem[]>([]);
  const [planError, setPlanError] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!space || !home) return;
    let active = true;
    setWaiting(true);
    setPlanError(false);
    setPlans([]);
    api
      .get<{ items: AttentionItem[] }>("/spaces/" + space.id + "/attention")
      .then(({ items }) => {
        if (active) setPlans(items);
      })
      .catch((e) => {
        if (!active) return;
        setPlanError(true);
        if (e instanceof ApiError && e.status === 401) onAuthError(e);
      })
      .finally(() => {
        if (active) setWaiting(false);
      });
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    setNow(Date.now());
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [space?.id, home, reload, onAuthError]);
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const planMap = useMemo(
    () => new Map(plans.filter((p) => byId.has(p.documentId)).map((p) => [p.documentId, p])),
    [plans, byId],
  );
  const urgent = Array.from(planMap.values()).filter((p) => nextDate(p) <= now).length;
  const displayed = useMemo(() => {
    if (view === "tree") return rows;
    const ids =
      view === "plans"
        ? Array.from(planMap.values())
            .filter((p) => !mine || p.responsibleUserId === userId)
            .sort((a, b) => nextDate(a) - nextDate(b))
            .map((p) => p.documentId)
        : view === "starred"
          ? shelf.stars
          : shelf.recent;
    return ids.flatMap((id) => {
      const document = byId.get(id);
      return document
        ? [{ document, depth: 0, hasVisibleChildren: false, missingParent: false, invalidChain: false }]
        : [];
    });
  }, [view, rows, planMap, byId, mine, userId, shelf.stars, shelf.recent]);
  if (!space)
    return (
      <div className="library-blank">
        <BookOpen />
        <h1>暂无可用知识库</h1>
        {onCreateSpace ? (
          <button className="primary-button" onClick={onCreateSpace}>
            创建第一个知识库
          </button>
        ) : (
          <p>请联系管理员获取访问权限。</p>
        )}
      </div>
    );
  const waitingForPlans = view === "plans" && waiting;
  const empty = {
    tree: space.canEdit ? "在这里创建团队的第一篇文档。" : "当前没有可阅读的文档。",
    recent: "打开过的文档会显示在这里，最多保留 30 篇。",
    starred: "点击文档旁的星标，把常用文档放在这里。",
    plans: mine ? "暂时没有分配给你的计划。" : "在文档中设置复核或到期时间后，计划会按时间排列。",
  };
  return (
    <div className="directory-inner">
      <div className="doc-nav-title">
        {home ? (
          <div className="library-cover">
            <h1 title={space.name}>
              <span>{space.name}</span>
            </h1>
            <div className="cover-facts">
              {space.visibility === "restricted" ? (
                <>
                  <LockKeyhole />
                  指定成员
                </>
              ) : (
                <>
                  <Users />
                  团队可见
                </>
              )}
              {ready && (
                <>
                  <i />
                  {docs.length} 篇文档
                </>
              )}
            </div>
          </div>
        ) : (
          <div>
            <button className="back-library" onClick={onHome}>
              <ArrowLeft size={15} />
              返回知识库
            </button>
            <h1>{space.name}</h1>
          </div>
        )}
        {home && space.description && <p className="library-description">{space.description}</p>}
        <div className="directory-tools">
          {home && (
            <nav aria-label="知识库视图" className="directory-tabs">
              {tabs.map(({ id, label, Icon }) => (
                <button key={id} aria-pressed={view === id} onClick={() => setSelected(id)}>
                  <Icon size={16} />
                  {label}
                  {id === "plans" && urgent > 0 && <b aria-label={urgent + " 篇待复核或已到期"}>{urgent}</b>}
                </button>
              ))}
            </nav>
          )}
          <div className="space-title-actions">
            {space.canManage && (
              <>
                <button
                  className="icon-button"
                  aria-label="知识库访问权限"
                  title="知识库访问权限"
                  onClick={onAccess}
                >
                  <Shield size={17} />
                </button>
                <button
                  className="icon-button"
                  aria-label="知识库审阅规则"
                  title="知识库审阅规则"
                  onClick={onPolicy}
                >
                  <FileCheck2 size={17} />
                </button>
              </>
            )}
            {space.canEdit && (
              <button className="primary-button compact" onClick={() => onCreate()}>
                <Plus size={16} />
                新建文档
              </button>
            )}
          </div>
        </div>
      </div>
      {home && (view === "recent" || view === "starred") && (
        <div className="directory-filter">
          {shelf.temporary
            ? "浏览器无法存储，当前选择仅在本次打开期间有效。"
            : view === "recent"
              ? "仅记录当前浏览器最近打开的 30 篇文档"
              : "收藏仅保存在当前浏览器"}
          {view === "recent" && displayed.length > 0 && (
            <button
              className="text-button"
              onClick={() => {
                if (confirm("清除本机在此知识库的浏览记录？")) shelf.clearRecent();
              }}
            >
              清空记录
            </button>
          )}
        </div>
      )}
      {view === "plans" && (
        <div className="directory-filter">
          <label>
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            我负责的
          </label>
          <button className="text-button" disabled={waiting} onClick={() => setReload((r) => r + 1)}>
            刷新计划
          </button>
        </div>
      )}
      <div className="document-list">
        {error ? (
          <div className="document-tree-load-error" role="alert">
            <span>{error}</span>
            <button className="secondary-button compact" onClick={onRetry}>
              重试加载目录
            </button>
          </div>
        ) : !ready || waitingForPlans ? (
          <div role="status" className="library-blank">
            正在加载…
          </div>
        ) : view === "plans" && planError ? (
          <div className="library-blank" role="alert">
            计划加载失败，请刷新计划。
          </div>
        ) : !displayed.length ? (
          <div className="library-blank">
            <BookOpen size={28} />
            <p>{empty[view]}</p>
            {space.canEdit && view === "tree" && (
              <button className="secondary-button" onClick={() => onCreate()}>
                <FilePlus2 size={16} />
                创建文档
              </button>
            )}
          </div>
        ) : (
          <>
            {home && (
              <div className="directory-labels">
                <span>文档名称</span>
                <span>{view === "plans" ? "负责人" : "更新人"}</span>
                <span>{view === "plans" ? "计划时间" : "更新时间"}</span>
                <span />
              </div>
            )}
            {displayed.map(({ document: d, depth, hasVisibleChildren, missingParent, invalidChain }) => {
              const plan = home ? planMap.get(d.id) : undefined;
              const author = view === "plans" ? plan?.responsibleName || "未指定" : d.updatedByName;
              const title = d.title || "未命名文档";
              return (
                <div
                  key={d.id}
                  className={"document-row" + (currentId === d.id ? " is-current" : "")}
                  data-document-depth={depth}
                >
                  <div
                    className="row-heading"
                    style={{ paddingInlineStart: Math.min(depth, home ? 8 : 4) * 14 }}
                  >
                    {hasVisibleChildren ? (
                      <button
                        type="button"
                        className="icon-button document-tree-toggle"
                        aria-label={`${collapsed.has(d.id) ? "展开" : "折叠"}“${title}”子文档`}
                        aria-expanded={!collapsed.has(d.id)}
                        onClick={() => onCollapse(d.id)}
                      >
                        {collapsed.has(d.id) ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      </button>
                    ) : (
                      <span className="document-tree-toggle-spacer" aria-hidden />
                    )}
                    <button
                      data-document-depth={depth}
                      className={"document-link" + (currentId === d.id ? " selected" : "")}
                      title={title}
                      onClick={() => onOpen(d.id, view === "plans")}
                    >
                      {hasVisibleChildren ? <FolderOpen size={18} /> : <FileText size={17} />}
                      <span className="document-label">
                        <strong>{title}</strong>
                        {missingParent && (
                          <small className="document-tree-warning">上级文档未出现在当前可见列表中</small>
                        )}
                        {invalidChain && <small className="document-tree-warning">文档层级关系异常</small>}
                        {home && (
                          <small className="row-mobile-detail">
                            {author}
                            {view !== "plans" && " · " + formatTime(d.updatedAt)}
                          </small>
                        )}
                      </span>
                      {d.visibility === "restricted" && <LockKeyhole size={13} aria-label="受限文档" />}
                    </button>
                  </div>
                  {home && (
                    <>
                      <span className="row-author">
                        <span className="avatar tiny">{author.slice(0, 1)}</span>
                        <span>{author}</span>
                      </span>
                      {view === "plans" && plan ? (
                        <PlanDates plan={plan} now={now} />
                      ) : (
                        <time className="row-time" dateTime={d.updatedAt}>
                          {formatTime(d.updatedAt)}
                        </time>
                      )}
                    </>
                  )}
                  <div className="row-tools">
                    {home && <StarButton item={d} shelf={shelf} />}
                    {view === "tree" && space.canEdit && d.canEdit && (
                      <button
                        type="button"
                        className="icon-button document-child-create"
                        aria-label={`在“${title}”下新建子文档`}
                        title="新建子文档"
                        onClick={() => onCreate(d)}
                      >
                        <FilePlus2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
