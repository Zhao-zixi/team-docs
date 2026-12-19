# 知屿 TeamShelf

把团队文档放在自己的 NAS 或服务器上，成员通过网页查看和编辑。正文以 Markdown 保存，支持源码和富文本编辑，并按团队、知识库和文档管理访问权限。

[![知屿知识库首页，直接查看目录、收藏和复核计划](docs/images/teamshelf-workspace.webp)](docs/images/teamshelf-workspace.webp)

[阅读页](docs/images/teamshelf-reading.webp) · [手机首页](docs/images/teamshelf-mobile.webp) · [复核与到期](docs/images/teamshelf-review-queue.webp)

截图来自隔离数据库中的虚构团队。网页和 Agent 都遵循服务端权限。升级此版无需为首页新建数据表。

## 常用操作

- 按 **Ctrl + K** 或 **⌘ K** 搜索有权阅读的团队文档，标题命中优先。点击「全部知识库」可限定到当前库，用上下键选择，回车打开。
- 点击星标收藏。每个知识库各自记录最近打开的 30 篇文档。两项都按用户、团队和知识库隔离，仅在当前浏览器保存文档 ID，不跨设备同步。清空最近浏览会保留收藏。
- 进入「复核与到期」，勾选「我负责的」筛选计划，点击标题展开该文档的负责人和复核设置。橙色数字按待复核或已到期的文档去重计数。
- 创建文档时可选会议纪要、技术决策或故障复盘模板。阅读时点击「本页目录」跳到对应章节。复制代码需要浏览器允许剪贴板访问，在局域网 HTTP 页面上可能需要手动复制。

![浏览器与 Agent 共用服务端权限校验、SQLite 与备份架构](docs/images/teamshelf-architecture.svg)

## 选择运行方式

| 方式 | 适合谁 | 从这里开始 |
| --- | --- | --- |
| NAS / Docker 源码部署 | 想把服务和数据运行在自己的 NAS 或 Linux 服务器上 | [按步骤安装](#nas--docker-源码部署) |
| Windows 本机体验 | 想先在自己的 Windows 电脑试用 | [本机启动](#windows-本机体验) |
| NAS 固定 digest 更新 | 已运行 TeamShelf，按已验证版本更新 | 阅读 [`nas-up.sh` 部署说明](docs/DEPLOYMENT.md#nas-固定-digest-安装与更新) |
| GitHub 自动更新 | 管理员已配置 NAS runner，想通过 GitHub 校验并部署 | 阅读 [`deploy-release.ps1` 与 CI/CD 说明](docs/CICD.md) |

## Agent / MCP

在个人电脑上用 Codex 连接 TeamShelf，按[PC 用户操作指南](docs/MCP/PC-USER-GUIDE.md)逐项填写。MCP 使用成员自己的网页登录邮箱和密码，并按当前团队角色、知识库权限及文档 ACL 实时授权；管理员配置成员与资源权限见[管理员指南](docs/MCP/ADMIN-GUIDE.md)。协议与工具参考见[MCP 文档](docs/MCP.md)。

## NAS / Docker 源码部署

下方命令是 Linux/NAS 示例，部署者需要 Docker Engine、Docker Compose v2 和 Bash。Windows 部署者可用 Docker Desktop Linux 容器及 [Git for Windows Bash](https://git-scm.com/install/windows)，并按[Windows Docker Compose 步骤](docs/DEPLOYMENT.md#源码-docker-compose)使用 Windows 路径。团队成员无需安装这些工具，只需浏览器。

1. 获取项目源码。若尚未下载且有仓库访问权限，可克隆仓库；若已克隆或已解压源码，跳过克隆。无论来源如何，后续命令都要在包含 `README.md` 和 `compose.yaml` 的项目根目录运行。

```sh
git clone https://github.com/Zhao-zixi/team-docs.git
cd team-docs
```

2. 将下面的 `192.168.1.20` 换成 NAS 在团队局域网中的实际 IP，并将 `/srv/teamshelf-backups` 换成 NAS 上持久且位于项目目录之外的备份目录。`teamshelf` 项目名和 `teamshelf-data` 卷名请在首次部署后保持不变。

```sh
bash deploy/source-up.sh \
  --project teamshelf \
  --volume teamshelf-data \
  --backup-dir /srv/teamshelf-backups \
  --origin http://192.168.1.20:8080 \
  --port 8080 \
  --cookie-secure false \
  --init-volume
```

3. 首次启动后，在浏览器打开 `http://192.168.1.20:8080` 并完成下方初始设置。这个 HTTP 示例适合可信局域网测试；公开网络请配置 HTTPS，详见[部署指南](docs/DEPLOYMENT.md)。

后续更新时，继续使用原项目名、数据卷和备份目录，去掉 `--init-volume`。Git 克隆的 `main` checkout 可在原部署命令上加 `--from-main`，让脚本安全快进到 `origin/main` 后升级；Windows PowerShell 对应加 `-FromMain`。该模式拒绝非 main、tracked 文件有修改、本地领先/分叉以及非快进更新。下载包用户需另行取得新版源码，不能使用此开关。`.sqlite` 升级快照不含 SMTP 密钥；升级前的数据保护与固定 digest 路径见[部署指南](docs/DEPLOYMENT.md)。不要更换项目名、卷名或删除数据卷。

## Windows 本机体验

仅部署者需要安装 [PowerShell 7](https://learn.microsoft.com/en-us/powershell/scripting/install/install-powershell-on-windows?view=powershell-7.6) 和 [Node.js 24 LTS](https://nodejs.org/en/download)；团队成员只需浏览器。获取或解压项目后，在包含 `README.md` 的项目根目录运行：

```powershell
pwsh -NoProfile -File .\scripts\start-local.ps1
```

新配置默认打开 `http://localhost:8080`，仅供这台电脑本机体验。若要让其他成员访问，需将 `.env` 中的 `APP_ORIGIN` 配置为他们可访问的地址；参见[部署指南](docs/DEPLOYMENT.md)。保持启动终端运行，按 `Ctrl+C` 停止。

## 首次设置

1. 在网页初始化页面输入项目根目录 `.env` 文件中的 `SETUP_TOKEN`。本机和 NAS 的配置都在各自项目根目录；只在网页输入，不要发给团队成员或贴入命令、截图和日志。
2. 按提示设置管理员姓名、邮箱和网页登录密码。密码由你自行创建，与 `SETUP_TOKEN` 不同。
3. 初始化完成后用邮箱和密码登录，再邀请团队成员并分配角色。

## 权限与数据

![TeamShelf 文档访问权限设置界面](docs/images/teamshelf-access-demo.png)

owner/admin 可以查看本团队全部知识库和文档，包括受限内容。管理员角色管理另有边界：只有 owner 可以任命或撤销 admin。普通成员按团队角色和资源授权访问；受限知识库需要知识库授权，受限文档还需要文档授权，文档授权不能绕过所属知识库权限。MCP 使用成员现有账号，并在每次调用时检查当前角色和资源 ACL，详见[架构与权限](docs/ARCHITECTURE.md)和[Agent / MCP 指南](docs/MCP.md)。管理员个人邮箱配置、邮件邀请和重发方式见[邮箱与邀请指南](docs/EMAIL.md)。

文档列表按父子关系显示文档；“新建文档”创建根文档，打开可编辑文档后可用“新建子文档”。子文档默认继承空间权限，实际读写权限还要同时满足每一级父文档权限，因此不能扩大祖先文档的访问范围。包含子文档的父文档须先处理子项才能删除。若知识库要求审阅，新建子文档会先提交提案，其他管理员批准后才加入正式文档树。

SQLite 数据默认位于本机 `DATA_DIR` 或 Docker 持久命名卷。不要把活动数据库放在 SMB/NFS 共享目录，也不要同时运行多个写入实例。更新前做好备份；部署脚本在更新过程中创建一致性备份。备份和恢复步骤见[部署指南](docs/DEPLOYMENT.md)。

## 邮箱与邀请

团队管理员可在“邮箱与邀请”中配置自己的 SMTP 发信邮箱，测试邮件只会发送到自己的登录邮箱。成员邀请默认通过邮件发送；也可单独生成手动链接，该操作不会发送邮件或验证邮箱。配置与故障处理见[邮箱与邀请指南](docs/EMAIL.md)。新账号和修改密码要求密码至少 8 个 Unicode 字符（最多 128 个）；常见弱密码仍会被拒绝。

## 协作、审阅与资料室

![多人协作草稿与文档审阅界面](docs/images/teamshelf-collaboration-demo.png)

*演示使用隔离数据库和虚构团队数据。协作草稿与正式文档分开；正式正文只在发布或提案获批后更新。*

多人可在 Markdown 或富文本协作草稿中同步编辑，并使用段落评论、回复和 @ 提醒讨论。启用知识库审阅后，新建、修改、恢复和删除会先成为提案；作者可以查看或撤回自己的提案，另一位管理员核对前后差异后批准或驳回。版本冲突时，草稿保留，作者先查看正式版与草稿差异，再明确确认新基线。

文档还可设置负责人、复核和到期时间；管理员能查看服务端计算的权限解释、变更影响预览与团队权限体检。外部资料室只展示管理员选定的正式版本快照，可设口令和有效期，并可撤销及查看访问记录。

![提案差异审阅示例](docs/images/teamshelf-review-demo.png)

![权限变更影响预览示例](docs/images/teamshelf-permissions-demo.png)

![知屿 TeamShelf 协作、审阅与资料室数据流](docs/images/teamshelf-collaboration-architecture.svg)

完整功能边界、部署 WebSocket 反向代理和提醒说明见[协作与审阅指南](docs/COLLABORATION.md)。

## 开发者进阶

Windows 开发环境需要 [PowerShell 7](https://learn.microsoft.com/en-us/powershell/scripting/install/install-powershell-on-windows?view=powershell-7.6)、[Node.js 24 LTS](https://nodejs.org/en/download) 和 npm。在项目根目录运行：

```powershell
pwsh -NoProfile -File .\scripts\start-dev.ps1
```

网页默认地址为 `http://localhost:5173`。开发服务与生产服务不要同时使用同一数据目录。接口、测试、固定 digest 部署和 GitHub 自动更新细节分别见[API 契约](docs/API.md)、[测试说明](docs/TESTING.md)、[部署指南](docs/DEPLOYMENT.md)和[CI/CD 指南](docs/CICD.md)。
