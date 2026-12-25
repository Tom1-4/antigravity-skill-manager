import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

const app = new App({ name: 'Skill 管理器', version: '1.0.0' }, {});

const state = {
  skills: [],
  brokenLinks: [],
  roots: [],
  stats: { total: 0, userTotal: 0, enabled: 0, disabled: 0, builtin: 0, broken: 0 },
  filter: 'all',
  query: '',
  expandedId: null,
  busyIds: new Set(),
  hasLoaded: false,
  confirmDeletePath: null,
  modalContent: '',
};

const els = {
  stats: document.getElementById('stats'),
  tabs: document.getElementById('tabs'),
  list: document.getElementById('list'),
  search: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  refreshIcon: document.getElementById('refreshIcon'),
  toast: document.getElementById('toast'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalTitle: document.getElementById('modalTitle'),
  modalBody: document.getElementById('modalBody'),
  modalCloseBtn: document.getElementById('modalCloseBtn'),
  modalCopyBtn: document.getElementById('modalCopyBtn'),
};

let toastTimer = null;
function showToast(msg, kind = 'info') {
  els.toast.textContent = msg;
  els.toast.className = `toast ${kind}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.className = 'toast hidden';
  }, 2600);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applySnapshot(data) {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data.skills)) state.skills = data.skills;
  if (Array.isArray(data.brokenLinks)) state.brokenLinks = data.brokenLinks;
  if (Array.isArray(data.roots)) state.roots = data.roots;
  if (data.stats) state.stats = data.stats;
  if (data.initialFilter && !state.hasLoaded) {
    state.filter = data.initialFilter;
  }
  state.hasLoaded = true;
  render();
}

function getFilteredItems() {
  const q = state.query.trim().toLowerCase();
  const items = [];

  if (state.filter === 'all' || state.filter === 'broken') {
    for (const b of state.brokenLinks) {
      items.push({ kind: 'broken', data: b });
    }
  }

  for (const s of state.skills) {
    if (state.filter === 'enabled' && !(s.scope === 'user' && s.enabled)) continue;
    if (state.filter === 'disabled' && !(s.scope === 'user' && !s.enabled)) continue;
    if (state.filter === 'builtin' && s.scope !== 'builtin') continue;
    if (state.filter === 'broken') continue;
    items.push({ kind: 'skill', data: s });
  }

  if (!q) return items;

  return items.filter(({ kind, data }) => {
    if (kind === 'broken') {
      return (
        data.name.toLowerCase().includes(q) ||
        data.linkPath.toLowerCase().includes(q) ||
        data.linkTarget.toLowerCase().includes(q)
      );
    }
    return (
      data.name.toLowerCase().includes(q) ||
      data.description.toLowerCase().includes(q) ||
      data.realDir.toLowerCase().includes(q) ||
      data.mounts.some((m) => m.rootLabel.toLowerCase().includes(q))
    );
  });
}

function renderStats() {
  const { enabled, disabled, broken, builtin } = state.stats;
  els.stats.innerHTML = `
    <span class="stat-pill"><span class="dot dot-on"></span>已启用 <strong>${enabled}</strong></span>
    <span class="stat-pill"><span class="dot dot-off"></span>已禁用 <strong>${disabled}</strong></span>
    ${broken > 0 ? `<span class="stat-pill"><span class="dot dot-broken"></span>失效链接 <strong>${broken}</strong></span>` : ''}
    <span class="stat-pill"><span class="dot dot-builtin"></span>内置 <strong>${builtin}</strong></span>
  `;
}

function renderTabs() {
  const { total, enabled, disabled, broken, builtin } = state.stats;
  const defs = [
    { id: 'all', label: '全部', count: total },
    { id: 'enabled', label: '已启用', count: enabled },
    { id: 'disabled', label: '已禁用', count: disabled },
    { id: 'broken', label: '失效链接', count: broken },
    { id: 'builtin', label: '内置', count: builtin },
  ];

  els.tabs.innerHTML = defs
    .map(
      (t) => `
      <button type="button" class="tab ${state.filter === t.id ? 'active' : ''}" data-filter="${t.id}">
        ${escapeHtml(t.label)} <span class="tab-count">${t.count}</span>
      </button>
    `
    )
    .join('');

  els.tabs.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      render();
    });
  });
}

function renderBrokenCard(b) {
  const isBusy = state.busyIds.has(b.id);
  const isConfirming = state.confirmDeletePath === b.linkPath;
  return `
    <article class="card broken">
      <div class="card-main">
        <div class="card-info" style="cursor:default;">
          <div class="card-title-row">
            <span class="skill-name">${escapeHtml(b.name)}</span>
            <span class="badge badge-broken">失效链接</span>
            <span class="badge badge-mount">${escapeHtml(b.rootLabel)}</span>
          </div>
          <p class="card-desc">链接指向不存在的目标：<code>${escapeHtml(b.linkTarget || '(未知)')}</code></p>
        </div>
        <div class="card-control">
          ${
            isConfirming
              ? `
                <button type="button" class="btn btn-sm btn-danger" data-action="confirm-remove" data-path="${escapeHtml(b.linkPath)}" ${isBusy ? 'disabled' : ''}>确认删除</button>
                <button type="button" class="btn btn-sm" data-action="cancel-remove">取消</button>
              `
              : `
                <button type="button" class="btn btn-sm btn-danger" data-action="ask-remove" data-path="${escapeHtml(b.linkPath)}" ${isBusy ? 'disabled' : ''}>清理链接</button>
              `
          }
        </div>
      </div>
      <div class="card-details">
        <div class="meta-row"><span class="meta-label">链接路径</span><span class="meta-val">${escapeHtml(b.linkPath)}</span></div>
        <div class="meta-row"><span class="meta-label">原目标</span><span class="meta-val">${escapeHtml(b.linkTarget || '(无法读取)')}</span></div>
        <div class="detail-actions">
          <button type="button" class="btn btn-sm" data-action="copy" data-text="${escapeHtml(b.linkPath)}">复制链接路径</button>
        </div>
      </div>
    </article>
  `;
}

function renderSkillCard(s) {
  const isExpanded = state.expandedId === s.id;
  const isBusy = state.busyIds.has(s.id);
  const isUser = s.scope === 'user';
  const mountLabels = [...new Set(s.mounts.map((m) => m.rootLabel))];

  const statusBadge = isUser
    ? s.enabled
      ? '<span class="badge badge-on">已启用</span>'
      : '<span class="badge badge-off">已禁用</span>'
    : '<span class="badge badge-builtin">内置 · 只读</span>';

  const dedupBadge =
    s.mounts.length > 1
      ? `<span class="badge badge-dedup" title="检测到多个目录指向同一真实路径，已自动去重">已去重 · ${s.mounts.length} 处挂载</span>`
      : '';

  const mountBadges = mountLabels
    .map((lbl) => `<span class="badge badge-mount">${escapeHtml(lbl)}</span>`)
    .join('');

  const control = isUser
    ? `
      <label class="switch" title="${s.enabled ? '点击禁用自动调用' : '点击启用自动调用'}">
        <input type="checkbox" data-action="toggle" data-id="${escapeHtml(s.id)}" data-path="${escapeHtml(s.skillMdPath)}" ${s.enabled ? 'checked' : ''} ${isBusy ? 'disabled' : ''} />
        <span class="slider"></span>
      </label>
    `
    : `<span class="badge badge-off">只读</span>`;

  const details = isExpanded
    ? `
      <div class="card-details">
        <p class="detail-desc">${escapeHtml(s.description)}</p>
        <div class="meta-row"><span class="meta-label">真实路径</span><span class="meta-val">${escapeHtml(s.realDir)}</span></div>
        <div class="meta-row">
          <span class="meta-label">挂载来源</span>
          <div class="mount-list">
            ${s.mounts
              .map(
                (m) =>
                  `<span class="meta-val">${escapeHtml(m.rootLabel)}: ${escapeHtml(m.path)}${m.isLink ? ` → ${escapeHtml(m.linkTarget || '')}` : ''}</span>`
              )
              .join('')}
          </div>
        </div>
        <div class="detail-actions">
          <button type="button" class="btn btn-sm btn-primary" data-action="preview" data-name="${escapeHtml(s.name)}" data-path="${escapeHtml(s.skillMdPath)}">预览 SKILL.md</button>
          <button type="button" class="btn btn-sm" data-action="open-file" data-uri="${escapeHtml(s.skillMdUri)}" data-path="${escapeHtml(s.skillMdPath)}">在侧栏打开</button>
          <button type="button" class="btn btn-sm" data-action="copy" data-text="${escapeHtml(s.skillMdPath)}">复制路径</button>
        </div>
      </div>
    `
    : '';

  return `
    <article class="card ${isUser && !s.enabled ? 'disabled' : ''}">
      <div class="card-main">
        <div class="card-info" data-action="expand" data-id="${escapeHtml(s.id)}" role="button" tabindex="0">
          <div class="card-title-row">
            <span class="skill-name">${escapeHtml(s.name)}</span>
            ${statusBadge}
            ${mountBadges}
            ${dedupBadge}
          </div>
          <p class="card-desc">${escapeHtml(s.description)}</p>
        </div>
        <div class="card-control">${control}</div>
      </div>
      ${details}
    </article>
  `;
}

function renderList() {
  if (!state.hasLoaded) {
    els.list.innerHTML = '<div class="empty">正在扫描本地 Skill…</div>';
    return;
  }

  const items = getFilteredItems();
  if (items.length === 0) {
    const emptyText =
      state.filter === 'broken'
        ? '没有检测到失效的 Skill 链接。'
        : state.query.trim()
          ? '没有找到匹配的 Skill。'
          : '当前筛选下没有 Skill。';
    els.list.innerHTML = `<div class="empty">${escapeHtml(emptyText)}</div>`;
    return;
  }

  els.list.innerHTML = items
    .map((item) => (item.kind === 'broken' ? renderBrokenCard(item.data) : renderSkillCard(item.data)))
    .join('');

  bindListEvents();
}

function bindListEvents() {
  els.list.querySelectorAll('[data-action="expand"]').forEach((el) => {
    const toggleExpand = () => {
      const id = el.dataset.id;
      state.expandedId = state.expandedId === id ? null : id;
      renderList();
    };
    el.addEventListener('click', toggleExpand);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleExpand();
      }
    });
  });

  els.list.querySelectorAll('[data-action="toggle"]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
      const id = checkbox.dataset.id;
      const skillMdPath = checkbox.dataset.path;
      const nextEnabled = checkbox.checked;
      await toggleSkill(id, skillMdPath, nextEnabled);
    });
  });

  els.list.querySelectorAll('[data-action="ask-remove"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.confirmDeletePath = btn.dataset.path;
      renderList();
    });
  });

  els.list.querySelectorAll('[data-action="cancel-remove"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.confirmDeletePath = null;
      renderList();
    });
  });

  els.list.querySelectorAll('[data-action="confirm-remove"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await removeBrokenLink(btn.dataset.path);
    });
  });

  els.list.querySelectorAll('[data-action="preview"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await openPreview(btn.dataset.name, btn.dataset.path);
    });
  });

  els.list.querySelectorAll('[data-action="open-file"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await openInAuxPane(btn.dataset.uri, btn.dataset.path);
    });
  });

  els.list.querySelectorAll('[data-action="copy"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await copyText(btn.dataset.text);
    });
  });
}

function render() {
  renderStats();
  renderTabs();
  renderList();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('已复制到剪贴板', 'success');
  } catch {
    showToast('复制失败，请手动选中复制', 'error');
  }
}

async function refreshSkills(silent = false) {
  els.refreshBtn.disabled = true;
  els.refreshIcon.classList.add('spin');
  try {
    const res = await app.callServerTool({ name: 'sm_list_skills', arguments: {} });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || '扫描失败');
    }
    applySnapshot(res.structuredContent);
    if (!silent) showToast('已刷新 Skill 列表', 'success');
  } catch (err) {
    showToast(`刷新失败：${err.message || err}`, 'error');
  } finally {
    els.refreshBtn.disabled = false;
    els.refreshIcon.classList.remove('spin');
  }
}

async function toggleSkill(id, skillMdPath, enabled) {
  state.busyIds.add(id);
  const target = state.skills.find((s) => s.id === id);
  const prevEnabled = target ? target.enabled : !enabled;
  if (target) {
    target.enabled = enabled;
    target.status = enabled ? 'enabled' : 'disabled';
  }
  renderList();

  try {
    const res = await app.callServerTool({
      name: 'sm_toggle_skill',
      arguments: { skillMdPath, enabled },
    });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || '修改失败');
    }
    applySnapshot(res.structuredContent);
    showToast(`${target?.name || 'Skill'} ${enabled ? '已启用' : '已禁用'}`, 'success');
  } catch (err) {
    if (target) {
      target.enabled = prevEnabled;
      target.status = prevEnabled ? 'enabled' : 'disabled';
    }
    showToast(`操作失败：${err.message || err}`, 'error');
  } finally {
    state.busyIds.delete(id);
    render();
  }
}

async function removeBrokenLink(linkPath) {
  const id = `broken:${linkPath.toLowerCase()}`;
  state.busyIds.add(id);
  renderList();
  try {
    const res = await app.callServerTool({
      name: 'sm_remove_broken_link',
      arguments: { linkPath },
    });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || '清理失败');
    }
    state.confirmDeletePath = null;
    applySnapshot(res.structuredContent);
    showToast('已清理失效链接', 'success');
  } catch (err) {
    showToast(`清理失败：${err.message || err}`, 'error');
  } finally {
    state.busyIds.delete(id);
    render();
  }
}

async function openPreview(name, skillMdPath) {
  els.modalTitle.textContent = `${name} — SKILL.md`;
  els.modalBody.textContent = '加载中…';
  els.modalBackdrop.classList.remove('hidden');
  try {
    const res = await app.callServerTool({
      name: 'sm_read_skill',
      arguments: { skillMdPath },
    });
    if (res?.isError) {
      throw new Error(res.content?.[0]?.text || '读取失败');
    }
    state.modalContent = res.structuredContent?.content || '';
    els.modalBody.textContent = state.modalContent;
  } catch (err) {
    state.modalContent = '';
    els.modalBody.textContent = `读取失败：${err.message || err}`;
  }
}

async function openInAuxPane(uri, fallbackPath) {
  try {
    const result = await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri },
      },
      z.object({ isError: z.boolean().optional() }).passthrough()
    );
    if (result?.isError) {
      await copyText(fallbackPath);
      showToast('当前视图不支持侧栏打开，已复制路径', 'info');
    }
  } catch {
    await copyText(fallbackPath);
    showToast('当前视图不支持侧栏打开，已复制路径', 'info');
  }
}

function closeModal() {
  els.modalBackdrop.classList.add('hidden');
}

els.search.addEventListener('input', () => {
  state.query = els.search.value;
  renderList();
});

els.refreshBtn.addEventListener('click', () => refreshSkills(false));
els.modalCloseBtn.addEventListener('click', closeModal);
els.modalCopyBtn.addEventListener('click', () => copyText(state.modalContent));
els.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.modalBackdrop.classList.contains('hidden')) {
    closeModal();
  }
});

// Register SDK handlers before connect()
app.ontoolinput = () => {
  if (!state.hasLoaded) {
    els.list.innerHTML = '<div class="empty">正在扫描本地 Skill…</div>';
  }
};

app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    applySnapshot(result.structuredContent);
  } else if (result?.isError) {
    els.list.innerHTML = `<div class="empty">加载失败：${escapeHtml(result.content?.[0]?.text || '未知错误')}</div>`;
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  // Fallback load if opened without tool result delivered yet
  setTimeout(() => {
    if (!state.hasLoaded) {
      refreshSkills(true);
    }
  }, 260);
}

init().catch((err) => {
  els.list.innerHTML = `<div class="empty">初始化失败：${escapeHtml(err.message || err)}</div>`;
});
