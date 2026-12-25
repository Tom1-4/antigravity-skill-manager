# Skill 管理器 (Antigravity Plugin)

一个用于 **Google Antigravity** 的轻量级本地 Skill 可视化管理插件（基于 MCP Apps）。  
运行时零外部依赖，开箱即用，支持 Windows / macOS / Linux。

![Skill 管理器界面截图](./assets/screenshot.png)

## 功能

- **逐个开关**：通过切换用户 `SKILL.md` 顶部 YAML frontmatter 的 `disable-model-invocation: true` 实现启用/禁用（保留原文件与换行符，新对话或下一轮生效）。
- **符号链接去重**：自动识别 symlink / junction，多个目录指向同一真实目录时合并显示并标出挂载来源。
- **失效链接清理**：自动检测指向不存在目标的失效链接，二次确认后仅删除链接本身。
- **搜索、筛选与预览**：支持全部 / 已启用 / 已禁用 / 失效链接 / 内置筛选，查看完整 `SKILL.md` 内容，并在支持侧栏的视图中直接打开文件。
- **内置 Skill 只读展示**：展示内置 skill 供参考，禁止修改。
- **主题自适应**：自动跟随 Antigravity 亮/暗主题。

## 扫描目录

- `~/.gemini/config/skills/`（可编辑）
- `~/.agents/skills/`（可编辑）
- `~/.gemini/antigravity/builtin/skills/`（只读）

## 安装

### 方式一：通过 Antigravity CLI 安装
```bash
agy plugin install https://github.com/Tom1-4/antigravity-skill-manager
```

### 方式二：手动安装
将本仓库整个目录复制到全局插件目录：

- **Windows**：`%USERPROFILE%\.gemini\config\plugins\skill-manager`
- **macOS / Linux**：`~/.gemini/config/plugins/skill-manager`

要求本机环境已安装 **Node.js >= 18** 且在 `PATH` 中可用。

## 使用

- **侧栏打开**：右侧栏 **`+`** 菜单 → **「Skill 管理」**
- **全屏打开**：左侧导航栏 → **「Skill 管理」**
- **对话打开**：直接说 **「打开 Skill 管理器」**（触发 `open_skill_manager` 工具）

> 若刚手动复制完插件在界面中尚未显示，刷新页面或重启 Antigravity 即可。

## 安全说明

- 写操作仅允许发生在 `~/.gemini/config/skills/` 与 `~/.agents/skills/` 之下。
- 拒绝修改内置目录，拒绝删除非符号链接目录或仍然有效的链接。
- 除 `ui/index.html` 外不依赖任何外部网络请求。

## 二次开发

仓库已包含构建好的 `ui/index.html`，普通用户无需执行构建。如需修改前端界面：

```bash
npm install
npm run build
```

修改 `src/` 后重新运行 `npm run build` 即可生成新的单文件 `ui/index.html`。

## License

MIT
