import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DEFAULT_HTML_PATH = path.join(PLUGIN_ROOT, 'ui', 'index.html');
const HTML_PATH = process.env.SKILL_MANAGER_APP_HTML || DEFAULT_HTML_PATH;

const APP_URI = 'ui://skill-manager/app.html';
const HOME = os.homedir();

const SKILL_ROOTS = [
  { id: 'config', label: '全局配置', path: path.join(HOME, '.gemini', 'config', 'skills'), editable: true },
  { id: 'agents', label: '通用目录', path: path.join(HOME, '.agents', 'skills'), editable: true },
  { id: 'builtin', label: '内置', path: path.join(HOME, '.gemini', 'antigravity', 'builtin', 'skills'), editable: false },
];

const TOOLS = [
  {
    name: 'open_skill_manager',
    title: 'Skill 管理',
    description: '打开本地 Skill 可视化管理面板，支持逐个启用/禁用用户 Skill、识别符号链接去重、清理失效链接以及预览 SKILL.md。',
    inputSchema: {
      type: 'object',
      properties: {
        filter: {
          type: 'string',
          enum: ['all', 'enabled', 'disabled', 'broken', 'builtin'],
          description: '可选初始筛选条件',
        },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Skill 管理', hideFloatingComposer: true },
          { type: 'global', title: 'Skill 管理' },
        ],
      },
    },
  },
  {
    name: 'sm_list_skills',
    title: '列出 Skill',
    description: '供 Skill 管理面板调用：扫描并返回所有用户与内置 Skill 的状态、来源和失效链接。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'sm_toggle_skill',
    title: '切换 Skill 启用状态',
    description: '供 Skill 管理面板调用：通过切换 SKILL.md frontmatter 中的 disable-model-invocation 启用或禁用指定用户 Skill。',
    inputSchema: {
      type: 'object',
      properties: {
        skillMdPath: { type: 'string', description: 'SKILL.md 的绝对路径' },
        enabled: { type: 'boolean', description: 'true 表示启用自动调用，false 表示禁用自动调用' },
      },
      required: ['skillMdPath', 'enabled'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'sm_read_skill',
    title: '读取 SKILL.md',
    description: '供 Skill 管理面板调用：读取指定 Skill 的 SKILL.md 内容用于预览。',
    inputSchema: {
      type: 'object',
      properties: {
        skillMdPath: { type: 'string', description: 'SKILL.md 的绝对路径' },
      },
      required: ['skillMdPath'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'sm_remove_broken_link',
    title: '清理失效 Skill 链接',
    description: '供 Skill 管理面板调用：仅删除指向不存在目标的失效符号链接/目录联接。',
    inputSchema: {
      type: 'object',
      properties: {
        linkPath: { type: 'string', description: '失效符号链接的绝对路径' },
      },
      required: ['linkPath'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
];

function normPath(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSubPath(parentDir, targetPath) {
  const normParent = normPath(parentDir) + path.sep;
  const normTarget = normPath(targetPath);
  return normTarget.startsWith(normParent);
}

function isUnderRoots(targetPath, roots) {
  return roots.some((r) => isSubPath(r.path, targetPath));
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---(\r?\n)([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { hasFrontmatter: false, eol: '\n', block: '', body: raw, fields: {} };
  }
  const eol = match[1];
  const block = match[2];
  const body = raw.slice(match[0].length);
  const lines = block.split(/\r?\n/);

  const fields = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();

    if (val === '>' || val === '>-' || val === '|' || val === '|-') {
      const chunks = [];
      let j = i + 1;
      while (j < lines.length && (/^\s+/.test(lines[j]) || lines[j].trim() === '')) {
        chunks.push(lines[j].trim());
        j++;
      }
      val = chunks.filter(Boolean).join(val.startsWith('|') ? '\n' : ' ');
      i = j - 1;
    } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fields[key] = val;
  }

  return { hasFrontmatter: true, eol, headerEnd: match[0].length, block, body, fields };
}

function toggleDisableModelInvocation(raw, enabled) {
  const match = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/);
  if (!match) {
    throw new Error('SKILL.md 缺少合法的 YAML frontmatter（--- ... ---），无法自动修改。');
  }
  const open = match[1];
  const eol = open.endsWith('\r\n') ? '\r\n' : '\n';
  const block = match[2];
  const close = match[3];
  const rest = raw.slice(match[0].length);

  const lines = block.split(/\r?\n/);
  const filtered = lines.filter((l) => !/^\s*disable-model-invocation\s*:/.test(l));

  if (!enabled) {
    filtered.push('disable-model-invocation: true');
  }

  return open + filtered.join(eol) + close + rest;
}

function scanSkills() {
  const byRealDir = new Map();
  const brokenLinks = [];
  const rootSummaries = [];

  for (const root of SKILL_ROOTS) {
    const exists = fs.existsSync(root.path);
    rootSummaries.push({
      id: root.id,
      label: root.label,
      path: root.path,
      editable: root.editable,
      exists,
    });
    if (!exists) continue;

    let entries = [];
    try {
      entries = fs.readdirSync(root.path);
    } catch {
      continue;
    }

    for (const entryName of entries) {
      const entryPath = path.join(root.path, entryName);
      let lstat;
      try {
        lstat = fs.lstatSync(entryPath);
      } catch {
        continue;
      }

      const isLink = lstat.isSymbolicLink();
      let linkTarget = null;
      if (isLink) {
        try {
          linkTarget = fs.readlinkSync(entryPath);
        } catch {
          linkTarget = '(无法读取目标)';
        }
      }

      let realDir = entryPath;
      let targetExists = true;
      try {
        realDir = fs.realpathSync(entryPath);
      } catch {
        targetExists = false;
      }

      if (!targetExists) {
        brokenLinks.push({
          id: `broken:${normPath(entryPath)}`,
          dirName: entryName,
          name: entryName,
          rootId: root.id,
          rootLabel: root.label,
          linkPath: entryPath,
          linkTarget: linkTarget || '',
          editable: root.editable,
          status: 'broken',
        });
        continue;
      }

      let rstat;
      try {
        rstat = fs.statSync(realDir);
      } catch {
        continue;
      }
      if (!rstat.isDirectory()) continue;

      const skillMdPath = path.join(realDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) {
        continue;
      }

      const key = normPath(realDir);
      if (byRealDir.has(key)) {
        const existing = byRealDir.get(key);
        existing.mounts.push({
          rootId: root.id,
          rootLabel: root.label,
          path: entryPath,
          isLink,
          linkTarget,
        });
        // Prefer editable status if any mount is editable (though builtin is distinct realDir)
        if (root.editable && !existing.editable) {
          existing.editable = true;
          existing.scope = 'user';
        }
        continue;
      }

      let raw = '';
      try {
        raw = fs.readFileSync(skillMdPath, 'utf-8');
      } catch {
        continue;
      }
      const parsed = parseFrontmatter(raw);
      const disabledRaw = (parsed.fields['disable-model-invocation'] || '').toLowerCase();
      const isDisabled = disabledRaw === 'true' || disabledRaw === 'yes';

      byRealDir.set(key, {
        id: key,
        dirName: entryName,
        name: parsed.fields.name || entryName,
        description: parsed.fields.description || '（无描述）',
        realDir,
        skillMdPath,
        skillMdUri: pathToFileURL(skillMdPath).href,
        scope: root.editable ? 'user' : 'builtin',
        editable: root.editable,
        enabled: !isDisabled,
        hasFrontmatter: parsed.hasFrontmatter,
        mounts: [
          {
            rootId: root.id,
            rootLabel: root.label,
            path: entryPath,
            isLink,
            linkTarget,
          },
        ],
        status: root.editable ? (isDisabled ? 'disabled' : 'enabled') : 'builtin',
      });
    }
  }

  const skills = Array.from(byRealDir.values()).sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'user' ? -1 : 1;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const userSkills = skills.filter((s) => s.scope === 'user');
  const stats = {
    total: skills.length + brokenLinks.length,
    userTotal: userSkills.length,
    enabled: userSkills.filter((s) => s.enabled).length,
    disabled: userSkills.filter((s) => !s.enabled).length,
    builtin: skills.filter((s) => s.scope === 'builtin').length,
    broken: brokenLinks.length,
  };

  return {
    skills,
    brokenLinks,
    roots: rootSummaries,
    stats,
    updatedAt: new Date().toISOString(),
  };
}

function handleToggleSkill(args) {
  const { skillMdPath, enabled } = args || {};
  if (typeof skillMdPath !== 'string' || typeof enabled !== 'boolean') {
    throw new Error('参数无效：需要 skillMdPath (string) 与 enabled (boolean)。');
  }
  const editableRoots = SKILL_ROOTS.filter((r) => r.editable);
  const resolved = path.resolve(skillMdPath);
  if (path.basename(resolved) !== 'SKILL.md') {
    throw new Error('只允许操作 SKILL.md 文件。');
  }
  if (!fs.existsSync(resolved)) {
    throw new Error(`文件不存在：${resolved}`);
  }
  const realPath = fs.realpathSync(resolved);
  if (!isUnderRoots(realPath, editableRoots)) {
    throw new Error('安全限制：只允许修改用户目录（.gemini/config/skills 或 .agents/skills）下的 Skill。');
  }

  const raw = fs.readFileSync(realPath, 'utf-8');
  const updated = toggleDisableModelInvocation(raw, enabled);
  if (updated !== raw) {
    fs.writeFileSync(realPath, updated, 'utf-8');
  }

  const snapshot = scanSkills();
  return {
    ok: true,
    skillMdPath: realPath,
    enabled,
    ...snapshot,
  };
}

function handleReadSkill(args) {
  const { skillMdPath } = args || {};
  if (typeof skillMdPath !== 'string') {
    throw new Error('参数无效：需要 skillMdPath (string)。');
  }
  const resolved = path.resolve(skillMdPath);
  if (path.basename(resolved) !== 'SKILL.md' || !fs.existsSync(resolved)) {
    throw new Error(`找不到 SKILL.md：${resolved}`);
  }
  const realPath = fs.realpathSync(resolved);
  if (!isUnderRoots(realPath, SKILL_ROOTS)) {
    throw new Error('安全限制：只允许读取已知 Skill 目录下的 SKILL.md。');
  }
  const content = fs.readFileSync(realPath, 'utf-8');
  const maxLen = 60000;
  return {
    skillMdPath: realPath,
    skillMdUri: pathToFileURL(realPath).href,
    truncated: content.length > maxLen,
    content: content.length > maxLen ? content.slice(0, maxLen) + '\n\n...(内容过长已截断)' : content,
  };
}

function handleRemoveBrokenLink(args) {
  const { linkPath } = args || {};
  if (typeof linkPath !== 'string') {
    throw new Error('参数无效：需要 linkPath (string)。');
  }
  const editableRoots = SKILL_ROOTS.filter((r) => r.editable);
  const resolved = path.resolve(linkPath);
  if (!isUnderRoots(resolved, editableRoots)) {
    throw new Error('安全限制：只允许清理用户目录下的失效链接。');
  }
  let lstat;
  try {
    lstat = fs.lstatSync(resolved);
  } catch {
    throw new Error(`路径不存在：${resolved}`);
  }
  if (!lstat.isSymbolicLink()) {
    throw new Error('安全限制：目标不是符号链接/目录联接，拒绝删除。');
  }
  if (fs.existsSync(resolved)) {
    throw new Error('目标链接当前有效，不属于失效链接，拒绝删除。');
  }

  try {
    fs.unlinkSync(resolved);
  } catch {
    // Windows directory junctions may require rmdirSync
    fs.rmdirSync(resolved);
  }

  return {
    ok: true,
    removedPath: resolved,
    ...scanSkills(),
  };
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  send({ jsonrpc: '2.0', id, error: err });
}

function handleRequest(req) {
  const { id, method, params } = req || {};
  const isNotification = id === undefined || id === null;

  try {
    if (method === 'initialize') {
      const protocolVersion = params?.protocolVersion || '2025-06-18';
      sendResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: {
          name: 'skill-manager',
          version: '1.0.0',
        },
      });
      return;
    }

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return;
    }

    if (method === 'ping') {
      if (!isNotification) sendResult(id, {});
      return;
    }

    if (method === 'resources/list') {
      sendResult(id, {
        resources: [
          {
            uri: APP_URI,
            name: 'Skill 管理器界面',
            description: '可视化开关本地 Antigravity Skill 的交互面板',
            mimeType: 'text/html;profile=mcp-app',
          },
        ],
      });
      return;
    }

    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri !== APP_URI) {
        sendError(id, -32002, `Resource not found: ${uri}`);
        return;
      }
      if (!fs.existsSync(HTML_PATH)) {
        sendError(id, -32603, `UI HTML file missing: ${HTML_PATH}`);
        return;
      }
      const html = fs.readFileSync(HTML_PATH, 'utf-8');
      sendResult(id, {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: html,
            _meta: {
              ui: {
                prefersBorder: false,
              },
            },
          },
        ],
      });
      return;
    }

    if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments || {};

      if (name === 'open_skill_manager') {
        const snapshot = scanSkills();
        const initialFilter = args.filter || 'all';
        const summary = `已打开 Skill 管理器：用户 Skill ${snapshot.stats.userTotal} 个（启用 ${snapshot.stats.enabled}，禁用 ${snapshot.stats.disabled}），内置 ${snapshot.stats.builtin} 个，失效链接 ${snapshot.stats.broken} 个。`;
        sendResult(id, {
          content: [{ type: 'text', text: summary }],
          structuredContent: {
            ...snapshot,
            initialFilter,
          },
        });
        return;
      }

      if (name === 'sm_list_skills') {
        const snapshot = scanSkills();
        sendResult(id, {
          content: [{ type: 'text', text: `已扫描 ${snapshot.stats.total} 项。` }],
          structuredContent: snapshot,
        });
        return;
      }

      if (name === 'sm_toggle_skill') {
        const res = handleToggleSkill(args);
        const stateText = args.enabled ? '已启用' : '已禁用';
        sendResult(id, {
          content: [{ type: 'text', text: `${stateText}：${args.skillMdPath}` }],
          structuredContent: res,
        });
        return;
      }

      if (name === 'sm_read_skill') {
        const res = handleReadSkill(args);
        sendResult(id, {
          content: [{ type: 'text', text: `已读取：${res.skillMdPath}` }],
          structuredContent: res,
        });
        return;
      }

      if (name === 'sm_remove_broken_link') {
        const res = handleRemoveBrokenLink(args);
        sendResult(id, {
          content: [{ type: 'text', text: `已清理失效链接：${res.removedPath}` }],
          structuredContent: res,
        });
        return;
      }

      sendError(id, -32601, `Unknown tool: ${name}`);
      return;
    }

    if (!isNotification) {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    if (method === 'tools/call' && !isNotification) {
      sendResult(id, {
        isError: true,
        content: [{ type: 'text', text: err?.message || String(err) }],
      });
    } else if (!isNotification) {
      sendError(id, -32603, err?.message || String(err));
    }
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch (err) {
    process.stderr.write(`[skill-manager] JSON parse error: ${err.message}\n`);
    return;
  }
  handleRequest(msg);
});

rl.on('close', () => {
  process.exit(0);
});
