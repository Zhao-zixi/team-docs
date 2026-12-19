import { FileCheck2, FilePenLine, NotebookPen, Wrench } from "lucide-react";
const templates = [
  { label: "空白", icon: FilePenLine, body: "" },
  {
    label: "会议纪要",
    icon: NotebookPen,
    body: "## 会议结论\n\n- \n\n## 讨论记录\n\n- \n\n## 行动项\n\n| 事项 | 负责人 | 截止日期 |\n| --- | --- | --- |\n|  |  |  |\n",
  },
  {
    label: "技术决策",
    icon: FileCheck2,
    body: "## 背景与约束\n\n\n## 备选方案\n\n| 方案 | 收益 | 代价与风险 |\n| --- | --- | --- |\n| A |  |  |\n| B |  |  |\n\n## 最终决策与理由\n\n\n## 验证与回退条件\n\n- [ ] 确认验收指标\n- [ ] 验证回退方案\n",
  },
  {
    label: "故障复盘",
    icon: Wrench,
    body: "## 现象与影响范围\n\n\n## 事件时间线\n\n| 时间 | 观察与操作 | 结果 |\n| --- | --- | --- |\n|  |  |  |\n\n## 根因与证据\n\n\n## 修复与验证\n\n\n## 防复发措施\n\n- [ ] 补充回归用例\n- [ ] 明确负责人和复核时间\n",
  },
];
export function DocumentTemplates({ body, change }: { body: string; change: (value: string) => void }) {
  return (
    <div className="template-strip" role="group" aria-label="文档模板">
      {templates.map(({ label, icon: Icon, body: text }) => (
        <button
          type="button"
          key={label}
          aria-pressed={body === text}
          onClick={() => {
            if (body === text) return;
            if (
              body &&
              !templates.some((item) => item.body === body) &&
              !window.confirm("替换当前正文？已输入或导入的内容将丢失。")
            )
              return;
            change(text);
          }}
        >
          <Icon size={15} />
          {label}
        </button>
      ))}
    </div>
  );
}
