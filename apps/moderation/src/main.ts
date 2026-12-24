import { createClient } from "@supabase/supabase-js";
declare const API_URL: string;
declare const API_KEY: string;
// The session lives in memory only: closing the tab signs the administrator out.
const db = createClient(API_URL, API_KEY, {
  auth: { persistSession: false, detectSessionInUrl: false },
});
const main = document.querySelector<HTMLElement>("#main")!,
  nav = document.querySelector<HTMLElement>("#nav")!;
const CATEGORY: Record<string, string> = {
  child_safety: "未成年人安全",
  self_harm: "自伤",
  nonconsensual: "未经同意的私密影像",
  violence: "暴力",
  sexual: "色情",
  hate: "仇恨",
  harassment: "骚扰",
  dangerous_riding: "危险滑行行为",
  scam: "诈骗",
  contact_info: "联系方式",
  unchecked_image: "图片待人工查看",
  check_failed: "自动检查失败",
  other: "其他",
};
const KIND: Record<string, string> = {
  post: "帖子",
  comment: "评论",
  rider: "滑手",
  message: "私信",
};
const SOURCE: Record<string, string> = {
  check: "自动检查",
  report: "举报",
  appeal: "申诉",
};
const DECISION: Record<string, string> = {
  keep: "通过 / 无需处理",
  limit: "限制展示",
  remove: "移除",
  suspend: "移除并停用账号",
};
const ERRORS: [string, string][] = [
  [
    "conflict_of_interest",
    "你不能处理自己的内容、自己举报的内容，或对自己决定的申诉。",
  ],
  ["open_case_first", "查看权限已过期，请重新打开。"],
  ["Case unavailable", "这个案件已经处理或不存在。"],
  ["not_allowed", "这个账号不是管理员。"],
  ["Invalid login", "邮箱或密码不正确。"],
];
interface QueueRow {
  id: string;
  kind: string;
  category: string;
  priority: number;
  source: string;
  due_at: string;
  overdue: boolean;
  reports: number;
  mine: boolean;
  taken: boolean;
  burst: boolean;
}
interface Content {
  body: string;
  state?: string;
  tags?: string[];
  ride_card?: Record<string, unknown> | null;
  media?: { bucket: string; path: string; clean: boolean; alt: string }[];
}
interface Detail extends Omit<QueueRow, "reports"> {
  content: Content | null;
  /** The author has deleted it. Only reviewers still see it. */
  deleted: boolean;
  /** Reported versions of a profile that was edited afterwards. */
  earlier: Content[];
  appeal: string | null;
  reports: { category: string; reason: string }[];
  history: { decision: string; category: string; at: string }[];
}
/** Riders' words are only ever set as text, never as markup. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string)[]
) {
  const node: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}
const BURST = "短时间大量举报";
const time = (value: string) => new Date(value).toLocaleString("zh-CN");
async function rpc<T>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
async function show(render: () => Promise<Node[]>) {
  try {
    main.replaceChildren(...(await render()));
  } catch (error) {
    const message = (error as Error).message;
    main.querySelector("[role=alert]")?.remove();
    const alert = el("p", {
      textContent:
        ERRORS.find(([key]) => message.includes(key))?.[1] ?? message,
    });
    alert.setAttribute("role", "alert");
    main.prepend(alert);
  }
}
function signIn() {
  nav.hidden = true;
  const email = el("input", { type: "email", autocomplete: "username" }),
    password = el("input", {
      type: "password",
      autocomplete: "current-password",
    });
  const form = el(
    "form",
    { className: "card" },
    el("h2", { textContent: "管理员登录" }),
    el("label", {}, "邮箱", email),
    el("label", {}, "密码", password),
    el("button", { className: "main", textContent: "登录" }),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    void show(async () => {
      const { error } = await db.auth.signInWithPassword({
        email: email.value,
        password: password.value,
      });
      if (error) throw error;
      if (!(await rpc<boolean>("am_admin"))) {
        await db.auth.signOut();
        throw new Error("not_allowed");
      }
      nav.hidden = false;
      return queue();
    });
  };
  main.replaceChildren(form);
}
async function queue(): Promise<Node[]> {
  const rows = await rpc<QueueRow[]>("admin_queue");
  const body = el("tbody");
  for (const row of rows) {
    const open = el("button", { textContent: "打开" });
    open.onclick = () => void show(() => detail(row.id));
    body.append(
      el(
        "tr",
        {},
        el("td", { textContent: `P${row.priority}` }),
        el("td", { textContent: CATEGORY[row.category] ?? row.category }),
        el("td", { textContent: KIND[row.kind] }),
        el("td", { textContent: SOURCE[row.source] }),
        el("td", {
          textContent: `${row.reports}${row.burst ? ` · ${BURST}` : ""}`,
        }),
        el("td", {
          className: row.overdue ? "late" : "",
          textContent: `${time(row.due_at)}${row.overdue ? "（已超时）" : ""}`,
        }),
        el("td", {
          textContent: row.mine
            ? "我在处理"
            : row.taken
              ? "他人在处理"
              : "未领取",
        }),
        el("td", {}, open),
      ),
    );
  }
  const head = el("tr");
  for (const name of [
    "优先级",
    "类别",
    "对象",
    "来源",
    "举报数",
    "处理时限",
    "状态",
    "",
  ])
    head.append(el("th", { textContent: name }));
  return [
    el("h2", { textContent: `待处理：${rows.length}` }),
    el("p", {
      className: "muted",
      textContent:
        "时限是 Snowmate 自己的目标，不是法律结论。打开案件会记录在操作记录里。",
    }),
    el(
      "div",
      { className: "table" },
      el("table", {}, el("thead", {}, head), body),
    ),
  ];
}
async function picture(item: {
  bucket: string;
  path: string;
  clean: boolean;
  alt: string;
}) {
  const { data } = await db.storage
    .from(item.bucket)
    .createSignedUrl(item.path, 300);
  const image = el("img", {
    className: "covered",
    alt: item.alt || "没有说明的图片",
    src: data?.signedUrl ?? "",
  });
  const reveal = el("button", { textContent: "显示图片" });
  reveal.onclick = () => {
    const covered = image.classList.toggle("covered");
    reveal.textContent = covered ? "显示图片" : "遮住图片";
  };
  return el(
    "div",
    {},
    el("div", { className: "picture" }, image),
    reveal,
    ...(item.clean
      ? []
      : [
          el("p", {
            className: "late",
            textContent: "这张图没有处理成功。即使通过，其他人也看不到它。",
          }),
        ]),
  );
}
async function body(c: Content): Promise<Node[]> {
  return [
    el("p", { className: "content", textContent: c.body || "（没有文字）" }),
    ...(c.ride_card
      ? [
          el("p", {
            textContent: `滑行成绩：${JSON.stringify(c.ride_card)}`,
          }),
        ]
      : []),
    ...(await Promise.all((c.media ?? []).map(picture))),
  ];
}
async function detail(id: string): Promise<Node[]> {
  const c = await rpc<Detail>("admin_open_case", { target: id });
  const outcome = el("select");
  const allowed =
    c.kind === "rider"
      ? ["keep", "suspend"]
      : c.kind === "message"
        ? ["keep", "remove", "suspend"]
        : ["keep", "limit", "remove", "suspend"];
  outcome.append(el("option", { value: "", textContent: "请选择" }));
  for (const value of allowed)
    outcome.append(el("option", { value, textContent: DECISION[value] }));
  const category = el("select");
  for (const [value, text] of Object.entries(CATEGORY))
    category.append(
      el("option", {
        value,
        textContent: text,
        selected: value === c.category,
      }),
    );
  const note = el("textarea", { maxLength: 1000 });
  const save = el("button", { className: "main", textContent: "提交决定" });
  save.onclick = () =>
    void show(async () => {
      if (!outcome.value) throw new Error("请先选择决定。");
      await rpc("admin_decide", {
        target: id,
        outcome: outcome.value,
        reason: category.value,
        internal_note: note.value,
      });
      return queue();
    });
  const content = el(
    "section",
    { className: "card" },
    el("h2", { textContent: "内容" }),
  );
  if (c.deleted)
    content.append(
      el("p", {
        className: "late",
        textContent:
          "作者已删除这项内容，其他人都看不到。仍然需要作出决定，决定会计入作者的历史。选“通过”不会恢复它。",
      }),
    );
  if (c.content) content.append(...(await body(c.content)));
  else content.append(el("p", { textContent: "内容已不存在。" }));
  for (const old of c.earlier)
    content.append(
      el("h3", { textContent: "修改前的版本" }),
      ...(await body(old)),
    );
  const facts = el(
    "section",
    { className: "card" },
    el("h2", {
      textContent: `${KIND[c.kind]} · ${CATEGORY[c.category]} · ${SOURCE[c.source]}`,
    }),
    el("p", { textContent: `处理时限：${time(c.due_at)}` }),
  );
  if (c.burst)
    facts.append(
      el("p", {
        className: "late",
        textContent: `${BURST}。可能是有人滥用举报，也可能是真的紧急。请照常查看内容。`,
      }),
    );
  if (c.appeal)
    facts.append(
      el("h3", { textContent: "申诉说明" }),
      el("p", { className: "content", textContent: c.appeal }),
    );
  if (c.reports.length) {
    facts.append(el("h3", { textContent: "举报理由（不显示举报人）" }));
    for (const r of c.reports)
      facts.append(
        el("p", {
          className: "content",
          textContent: `${CATEGORY[r.category]}：${r.reason}`,
        }),
      );
  }
  if (c.history.length) {
    facts.append(el("h3", { textContent: "这位作者以往的处理" }));
    for (const h of c.history)
      facts.append(
        el("p", {
          textContent: `${time(h.at)} ${DECISION[h.decision]} · ${CATEGORY[h.category]}`,
        }),
      );
  }
  const decide = el(
    "section",
    { className: "card" },
    el("h2", { textContent: "决定" }),
    el("label", {}, "处理结果", outcome),
    el("label", {}, "类别", category),
    el("label", {}, "内部备注（不会发给任何人）", note),
    save,
  );
  if (c.category === "child_safety" || c.category === "nonconsensual")
    decide.prepend(
      el("p", {
        className: "late",
        textContent:
          "这类内容可能涉及法定义务。不要下载、转发或截图。上线前须由律师确定处理流程。以“未成年人安全”结案的已删除内容不会自动清除；如果是误报，请改选实际类别。",
      }),
    );
  return [content, facts, decide];
}
async function log(): Promise<Node[]> {
  const { entries, broken_at } = await rpc<{
    broken_at: number | null;
    entries: {
      id: number;
      at: string;
      actor: string | null;
      actor_kind: string;
      action: string;
      kind: string | null;
      detail: unknown;
      hash: string;
    }[];
  }>("admin_log");
  const body = el("tbody");
  for (const e of entries)
    body.append(
      el(
        "tr",
        {},
        ...[
          String(e.id),
          time(e.at),
          e.actor ? `管理员 ${e.actor.slice(0, 8)}` : e.actor_kind,
          e.action,
          e.kind ? (KIND[e.kind] ?? e.kind) : "",
          JSON.stringify(e.detail),
          e.hash.slice(0, 12),
        ].map((textContent) => el("td", { textContent })),
      ),
    );
  const head = el("tr");
  for (const name of ["编号", "时间", "操作者", "操作", "对象", "结果", "校验"])
    head.append(el("th", { textContent: name }));
  return [
    el("h2", { textContent: "操作记录" }),
    el("p", {
      className: broken_at ? "late" : "muted",
      textContent: broken_at
        ? `校验失败：第 ${broken_at} 条记录被改动过。`
        : "校验通过：没有发现被改动的记录。",
    }),
    el(
      "div",
      { className: "table" },
      el("table", {}, el("thead", {}, head), body),
    ),
  ];
}
document.querySelector<HTMLButtonElement>("#show-queue")!.onclick = () =>
  void show(queue);
document.querySelector<HTMLButtonElement>("#show-log")!.onclick = () =>
  void show(log);
document.querySelector<HTMLButtonElement>("#sign-out")!.onclick = () =>
  void db.auth.signOut().then(signIn);
signIn();
