// ManufacturingOS UI — vanilla JS, talks only to /api/*. Role-aware views:
// management dashboard, work orders, planning/MRP, inventory, shop floor,
// quality, costing, platform (super admin).
const state = { user: null, token: localStorage.getItem('mos_token') || null, view: 'dashboard', woId: null, woTab: 'overview', woMode: 'table', data: {}, msg: '' };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
const pill = s => `<span class="pill ${/FAIL|CANCELLED|BREAKDOWN|SHORT/.test(s) ? 'bad' : /RELEASED|IN_PROGRESS|RUNNING|COMPLETED|PASS|ACTIVE/.test(s) ? 'ok' : 'warn'}">${esc(s)}</span>`;
const fmt = n => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const WO_STATUSES = ['DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED'];
const WO_STATUS_COLORS = { DRAFT: '#64748b', PLANNED: '#38bdf8', RELEASED: '#f59e0b', IN_PROGRESS: '#22c55e', ON_HOLD: '#a78bfa', COMPLETED: '#34d399', CLOSED: '#94a3b8', CANCELLED: '#f43f5e' };

// Dependency-free HiDPI canvas bar chart. Empty / all-zero data draws "No data".
function drawBarChart(canvas, labels, values, opts = {}) {
  if (!canvas || !Array.isArray(labels) || !Array.isArray(values)) return;
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const cssW = rect.width || canvas.width || 600, cssH = rect.height || canvas.height || 220;
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const nums = values.map(v => { const n = Number(v); return Number.isFinite(n) ? n : 0; });
  const max = Math.max(0, ...nums);
  if (!labels.length || !nums.length || max <= 0) {
    ctx.fillStyle = '#8ea0c2'; ctx.font = '14px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('No data', cssW / 2, cssH / 2); return;
  }
  const padL = 8, padR = 8, padT = 26, padB = 32;
  const plotW = cssW - padL - padR, plotH = cssH - padT - padB;
  const slot = plotW / labels.length, barW = Math.min(56, slot * 0.62);
  ctx.strokeStyle = '#1e2c4d'; ctx.beginPath(); ctx.moveTo(padL, padT + plotH); ctx.lineTo(cssW - padR, padT + plotH); ctx.stroke();
  ctx.textAlign = 'center';
  labels.forEach((label, i) => {
    const h = (nums[i] / max) * plotH;
    const x = padL + i * slot + (slot - barW) / 2, y = padT + (plotH - h);
    const color = typeof opts.color === 'function' ? opts.color(label, i)
      : (Array.isArray(opts.colors) ? opts.colors[i % opts.colors.length] : (opts.color || '#f59e0b'));
    ctx.fillStyle = color; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, barW, Math.max(h, nums[i] > 0 ? 2 : 0), 4); else ctx.rect(x, y, barW, Math.max(h, nums[i] > 0 ? 2 : 0));
    ctx.fill();
    ctx.fillStyle = '#e6ecf7'; ctx.font = '12px Inter, system-ui, sans-serif'; ctx.textBaseline = 'bottom';
    ctx.fillText(String(nums[i]), x + barW / 2, y - 4);
    ctx.fillStyle = '#8ea0c2'; ctx.font = '11px Inter, system-ui, sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(String(label), x + barW / 2, padT + plotH + 8);
  });
}
// CSV cell escaping: quote fields containing commas, quotes or newlines (and formula-leading chars).
function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (/[",\r\n]/.test(s) || /^[=+\-@]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
// rows: array of arrays (first row is the header). Triggers a browser download, no server round-trip.
function downloadCsv(filename, rows) {
  const text = (rows || []).map(r => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename || 'export.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
window.drawBarChart = drawBarChart;
window.downloadCsv = downloadCsv;

function drawDashboardCharts() {
  if (state.view !== 'dashboard') return;
  const wos = Array.isArray(state.data.wos) ? state.data.wos : [];
  const sc = document.getElementById('woStatusChart');
  if (sc) drawBarChart(sc, WO_STATUSES, WO_STATUSES.map(s => wos.filter(w => w.status === s).length), { color: label => WO_STATUS_COLORS[label] || '#f59e0b' });
  const gc = document.getElementById('goodVsRejectedChart');
  const prod = state.data.dash?.production;
  if (gc && prod && typeof prod.goodQty === 'number' && typeof prod.rejectedQty === 'number') {
    drawBarChart(gc, ['Good', 'Rejected'], [prod.goodQty, prod.rejectedQty], { colors: ['#22c55e', '#f43f5e'] });
  }
}


async function loadAll() {
  try {
    const [me, dash, products, sites, wos, plans, inventory, machines, boms, routings, warehouses, ncrs, iplans, lowStock, capas, inspections, capacity] = await Promise.all([
      api('/api/auth/me'), api('/api/dashboard?orgId=' + (state.user?.orgId || '')).catch(() => null),
      api('/api/products').catch(() => []), api('/api/sites').catch(() => []), api('/api/work-orders').catch(() => []),
      api('/api/plans').catch(() => []), api('/api/inventory?orgId=' + (state.user?.orgId || '')).catch(() => []),
      api('/api/machines').catch(() => []), api('/api/boms').catch(() => []), api('/api/routings').catch(() => []),
      api('/api/warehouses').catch(() => []), api('/api/ncrs').catch(() => []), api('/api/inspection-plans').catch(() => []),
      api('/api/inventory/low-stock?orgId=' + (state.user?.orgId || '')).catch(() => []),
      api('/api/capas').catch(() => []), api('/api/inspections').catch(() => []),
      api('/api/capacity?orgId=' + (state.user?.orgId || '')).catch(() => []),
    ]);
    state.user = me; state.data = { dash, products, sites, wos, plans, inventory, machines, boms, routings, warehouses, ncrs, iplans, lowStock, capas, inspections, capacity };
    if (me.role === 'SUPER_ADMIN') state.data.platform = await api('/api/platform/overview').catch(() => null);
  } catch { state.token = null; localStorage.removeItem('mos_token'); state.user = null; }
}
function nav() {
  const u = state.user; const items = [['dashboard', 'Dashboard'], ['work-orders', 'Work Orders'], ['planning', 'Planning & MRP'], ['inventory', 'Inventory'], ['shopfloor', 'Shop Floor'], ['quality', 'Quality'], ['costing', 'Costing'], ['masters', 'Master Data']];
  if (u.role === 'SUPER_ADMIN') items.push(['platform', 'Platform']);
  return items.map(([v, l]) => `<button class="${state.view === v ? 'active' : ''}" onclick="go('${v}')">${l}</button>`).join('');
}
function render() {
  const app = $('#app');
  if (!state.user) {
    app.innerHTML = `<div class="login"><h1 class="logo">Manufacturing<span>OS</span></h1><p class="sub">Multi-tenant MES — sign in to your workspace.</p>
      <form onsubmit="doLogin(event)"><label>Email</label><input name="email" type="email" autocomplete="username" required value="admin@alpha.local">
      <label>Password</label><input name="password" type="password" autocomplete="current-password" required value="Alpha@123">
      <div style="margin-top:16px"><button class="btn" style="width:100%">Sign in</button></div></form>
      <p class="sub" style="margin-top:14px">Demo: admin@alpha.local / Alpha@123 · operator@alpha.local / Operator@123 · quality@alpha.local / Quality@123 · superadmin@manufacturingos.local / SuperAdmin@123</p>${state.msg ? `<div class="err">${esc(state.msg)}</div>` : ''}</div>`;
    return;
  }
  app.innerHTML = `<header><div class="logo">Manufacturing<span>OS</span></div><nav>${nav()}</nav><div class="user">${esc(state.user.name)} · ${esc(state.user.role)} · ${esc(state.user.orgId || 'platform')}<br><button class="btn ghost small" onclick="logout()">Sign out</button></div></header>
  <main>${views[state.view] ? views[state.view]() : '<p>Not found</p>'}</main>
  <footer>ManufacturingOS · inventory is an immutable ledger · BOM/routing revisions immutable once released</footer>`;
  drawDashboardCharts();
}
window.go = async v => { state.view = v; state.woId = null; await loadAll(); render(); };
window.logout = () => { state.token = null; localStorage.removeItem('mos_token'); state.user = null; render(); };
window.doLogin = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { const r = await api('/api/auth/login', { method: 'POST', body: { email: f.get('email'), password: f.get('password') } }); state.token = r.token; localStorage.setItem('mos_token', r.token); await loadAll(); render(); }
  catch (err) { state.msg = err.message; render(); }
};
window.openWo = async id => { state.view = 'work-order'; state.woId = id; state.woTab = 'overview'; state.data.wo = await api(`/api/work-orders/${id}`).catch(() => null); render(); };

const views = {
  dashboard() {
    const d = state.data.dash || {};
    return `<h1>Management Dashboard</h1><p class="sub">Computed from real production, inventory and quality records.</p>
    <div class="cards">
      <div class="card"><b>${d.workOrders?.active ?? 0}</b><span>Active work orders</span></div>
      <div class="card"><b>${d.production?.goodQty ?? 0}</b><span>Good units produced</span></div>
      <div class="card"><b>${d.production?.rejectionRate ?? 0}%</b><span>Rejection rate</span></div>
      <div class="card"><b>${d.quality?.failureRate ?? 0}%</b><span>Inspection failure rate</span></div>
      <div class="card"><b>${d.downtime?.minutes ?? 0} min</b><span>Downtime recorded</span></div>
    </div>
    <div class="panel"><h3>Low / out-of-stock materials</h3>${(d.stock?.length ? `<table><tr><th>Material</th><th>On hand</th><th>Reserved</th><th>Available</th></tr>${d.stock.map(s => `<tr><td>${esc(s.code)} — ${esc(s.name)}</td><td>${fmt(s.onHand)}</td><td>${fmt(s.reserved)}</td><td>${fmt(s.available)}</td></tr>`).join('')}</table>` : '<div class="empty">No shortages — all tracked materials have available stock.</div>')}</div>
    <div class="panel"><h3>Recent work orders</h3><table><tr><th>Number</th><th>Product</th><th>Qty</th><th>Status</th></tr>${state.data.wos.slice(0, 8).map(w => `<tr><td><a href="#" onclick="openWo('${w.id}');return false">${esc(w.number)}</a></td><td>${esc(w.productCode)}</td><td>${fmt(w.quantity)}</td><td>${pill(w.status)}</td></tr>`).join('') || '<tr><td colspan="4">No work orders yet.</td></tr>'}</table></div>`;
  },
  'work-orders'() {
    if (state.woMode === 'kanban') {
      const order = ['DRAFT', 'PLANNED', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED'];
      const groups = order.map(s => ({ status: s, wos: state.data.wos.filter(w => w.status === s) }));
      return `<h1>Work Orders</h1><p class="sub">Kanban board grouped by status. Release is blocked on material shortages.</p>
      <div class="row" style="margin-bottom:12px"><button class="btn ghost small" onclick="state.woMode='table';render()">Table view</button>
      <button class="btn ghost small" onclick="downloadCsv('work-orders.csv', [['Number','Product','Qty','Done','Status','BOM rev'], ...state.data.wos.map(w => [w.number, w.productCode, w.quantity, w.completedQty, w.status, w.bomRevision])])">Export CSV</button></div>
      <div class="kanban">${groups.map(g => `<div class="kanbanCol"><h4>${g.status} <span>(${g.wos.length})</span></h4>${g.wos.map(w => `<button class="kanbanCard" onclick="openWo('${w.id}')"><b>${esc(w.number)}</b> · ${esc(w.productCode)}<span style="display:block;color:var(--muted);font-size:12px">${fmt(w.quantity)} pcs · Done ${fmt(w.completedQty)} · BOM ${esc(w.bomRevision)}</span></button>`).join('') || '<div class="empty">—</div>'}</div>`).join('')}</div>`;
    }
    return `<h1>Work Orders</h1><p class="sub">Lifecycle: DRAFT → PLANNED → RELEASED → IN_PROGRESS ⇄ ON_HOLD → COMPLETED → CLOSED. Release is blocked on material shortages.</p>
    <div class="row" style="margin-bottom:12px"><button class="btn ghost small" onclick="state.woMode='kanban';render()">Kanban board</button>
    <button class="btn ghost small" onclick="downloadCsv('work-orders.csv', [['Number','Product','Qty','Done','Status','BOM rev'], ...state.data.wos.map(w => [w.number, w.productCode, w.quantity, w.completedQty, w.status, w.bomRevision])])">Export CSV</button></div>
    <table><tr><th>Number</th><th>Product</th><th>Qty</th><th>Done</th><th>Status</th><th>BOM rev</th><th></th></tr>
    ${state.data.wos.map(w => `<tr><td><a href="#" onclick="openWo('${w.id}');return false">${esc(w.number)}</a></td><td>${esc(w.productCode)}</td><td>${fmt(w.quantity)}</td><td>${fmt(w.completedQty)}</td><td>${pill(w.status)}</td><td>${esc(w.bomRevision)}</td><td><button class="btn ghost small" onclick="openWo('${w.id}')">Open</button></td></tr>`).join('') || '<tr><td colspan="7">No work orders.</td></tr>'}</table>`;
  },
  'work-order'() {
    const w = state.data.wo; if (!w) return '<p>Loading…</p>';
    const tabs = ['overview', 'operations', 'production', 'history'];
    const body = state.woTab === 'overview'
      ? `<div class="kpiRow"><div class="card"><b>${fmt(w.quantity)}</b><span>Planned</span></div><div class="card"><b>${fmt(w.completedQty)}</b><span>Completed</span></div><div class="card"><b>${fmt(w.goodQty)}</b><span>Good</span></div><div class="card"><b>${fmt(w.rejectedQty)}</b><span>Rejected</span></div><div class="card"><b>${fmt(w.scrapQty)}</b><span>Scrap</span></div></div>
         <p style="margin-top:14px">BOM ${esc(w.bomRevision)} · Routing ${esc(w.routingRevision)} · Priority ${esc(w.priority)} · Site ${esc(w.siteId)}</p>
         <div style="display:flex;gap:8px;flex-wrap:wrap">${['PLANNED', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CLOSED', 'CANCELLED'].map(t => `<button class="btn ghost small" onclick="woTransition('${w.id}','${t}')">${t}</button>`).join('')}
         <button class="btn small" onclick="autoReserve('${w.id}')">Auto-reserve materials</button></div>`
      : state.woTab === 'operations'
      ? `<table><tr><th>Seq</th><th>Operation</th><th>Status</th><th>Good</th><th>Rejected</th><th>Scrap</th><th></th></tr>${w.operations.map(o => `<tr><td>${o.seq}</td><td>${esc(o.name)}</td><td>${pill(o.status)}</td><td>${fmt(o.goodQty)}</td><td>${fmt(o.rejectedQty)}</td><td>${fmt(o.scrapQty)}</td><td>${o.status === 'PENDING' ? `<button class="btn small" onclick="opStart('${w.id}',${o.seq})">Start</button>` : o.status === 'RUNNING' ? `<button class="btn small" onclick="opComplete('${w.id}',${o.seq})">Complete</button>` : ''}</td></tr>`).join('')}</table>
         <div class="panel" style="margin-top:14px"><h3>Report production</h3><form onsubmit="reportProd(event,'${w.id}')"><div class="formrow"><label>Operation seq<input name="seq" type="number" required></label><label>Good qty<input name="goodQty" type="number" min="0" value="0"></label><label>Rejected<input name="rejectedQty" type="number" min="0" value="0"></label><label>Scrap<input name="scrapQty" type="number" min="0" value="0"></label><label>Labour hours<input name="laborHours" type="number" step="0.1" min="0" value="0"></label><label>Machine hours<input name="machineHours" type="number" step="0.1" min="0" value="0"></label></div><button class="btn" style="margin-top:12px">Submit report</button></form></div>`
      : state.woTab === 'production'
      ? `<table><tr><th>Seq</th><th>Good</th><th>Rejected</th><th>Rework</th><th>Scrap</th></tr>${w.reports.map(r => `<tr><td>${r.seq}</td><td>${r.goodQty}</td><td>${r.rejectedQty}</td><td>${r.reworkQty}</td><td>${r.scrapQty}</td></tr>`).join('') || '<tr><td colspan="5">No production reports yet.</td></tr>'}</table>
         <div style="display:flex;gap:8px;margin-top:12px"><button class="btn ghost" onclick="woCost('${w.id}','estimate')">Estimate cost</button><button class="btn ghost" onclick="woCost('${w.id}','actual')">Calculate actual cost</button></div>`
      : `<table><tr><th>Action</th><th>From</th><th>To</th><th>When</th></tr>${(w.history || []).map(h => `<tr><td>${esc(h.action)}</td><td>${esc(h.fromStatus || '')}</td><td>${esc(h.toStatus || '')}</td><td>${esc(h.at || h.createdAt)}</td></tr>`).join('')}</table>`;
    return `<h1>${esc(w.number)} — ${esc(w.productCode)}</h1><p class="sub">Status ${pill(w.status)}</p>
      <div class="tabs">${tabs.map(t => `<button class="${state.woTab === t ? 'active' : ''}" onclick="state.woTab='${t}';render()">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}<button class="tabs" onclick="go('work-orders')">← All work orders</button></div>
      <div class="panel">${body}</div>`;
  },
  planning() {
    const firstSite = state.data.sites[0]?.id, firstProduct = state.data.products.find(p => p.type === 'FINISHED')?.id;
    return `<h1>Production Planning &amp; MRP</h1><p class="sub">Plans explode the released BOM, net against stock and reservations, and flag shortages before work orders are released.</p>
    <div class="panel"><h3>New production plan</h3><form onsubmit="createPlan(event)"><div class="formrow"><label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label>Product<select name="productId">${state.data.products.filter(p => p.type !== 'RAW').map(p => `<option value="${p.id}">${esc(p.code)} — ${esc(p.name)}</option>`).join('')}</select></label>
    <label>Quantity<input name="quantity" type="number" min="1" value="1000" required></label><label>Due date<input name="dueDate" type="date" value="2026-12-31" required></label></div>
    <button class="btn" style="margin-top:12px">Create plan &amp; run MRP</button></form>${state.data.mrpResult ? `<h4 style="margin-top:18px">MRP result — ${state.data.mrpResult.shortages.length} shortage(s)</h4><table><tr><th>Component</th><th>Gross</th><th>On hand</th><th>Available</th><th>Net required</th></tr>${state.data.mrpResult.requirements.map(r => `<tr><td>${esc(r.componentCode)}</td><td>${fmt(r.grossQty)}</td><td>${fmt(r.onHand)}</td><td>${fmt(r.available)}</td><td class="${r.shortage ? 'bad' : 'ok'}">${fmt(r.netQty)}</td></tr>`).join('')}</table><p>Capacity: ${esc(state.data.mrpResult.capacity.reason)}</p>` : ''}</div>
    <div class="panel"><h3>Plans</h3><table><tr><th>Product</th><th>Qty</th><th>Due</th><th>Status</th><th></th></tr>${state.data.plans.map(p => `<tr><td>${esc(p.productId)}</td><td>${fmt(p.quantity)}</td><td>${esc(p.dueDate)}</td><td>${pill(p.status)}</td><td>${['DRAFT', 'MRP_RUN'].includes(p.status) ? `<button class="btn small" onclick="planTransition('${p.id}','APPROVED')">Approve</button> <button class="btn ghost small" onclick="planTransition('${p.id}','CANCELLED')">Cancel</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No plans.</td></tr>'}</table></div>
    <div class="panel"><h3>Work-centre capacity</h3><table><tr><th>Work centre</th><th>Required (min)</th><th>Window</th><th>Utilisation</th><th>Overloaded</th></tr>${(state.data.capacity || []).map(c => `<tr><td>${esc(c.workCenterId)}</td><td>${fmt(c.requiredMinutes)}</td><td>${fmt(c.windowMinutes)}</td><td>${fmt(c.utilizationPct)}%</td><td>${c.overloaded ? 'Yes' : 'No'}</td></tr>`).join('') || '<tr><td colspan="5">No active work orders consuming capacity.</td></tr>'}</table></div>`;
  },
  inventory() {
    return `<h1>Materials &amp; Inventory</h1><p class="sub">Balances derive from the immutable movement ledger — never edited directly.</p>
    <div class="panel"><h3>Low stock / reorder alerts</h3>${state.data.lowStock?.length ? `<table><tr><th>Material</th><th>On hand</th><th>Available</th><th>Reorder point</th><th>Shortage</th></tr>${state.data.lowStock.map(a => `<tr><td>${esc(a.code)} — ${esc(a.name)}</td><td>${fmt(a.onHand)}</td><td>${fmt(a.available)}</td><td>${fmt(a.reorderPoint)}</td><td class="bad">${fmt(a.shortage)}</td></tr>`).join('')}</table>` : '<div class="empty">No reorder alerts.</div>'}</div>
    <div class="panel"><h3>Stock position</h3><table><tr><th>Material</th><th>UoM</th><th>On hand</th><th>Reserved</th><th>Available</th></tr>
    ${state.data.inventory.map(s => `<tr><td>${esc(s.code)} — ${esc(s.name)}</td><td>${esc(s.uom)}</td><td>${fmt(s.onHand)}</td><td>${fmt(s.reserved)}</td><td class="${s.available === 0 ? 'bad' : ''}">${fmt(s.available)}</td></tr>`).join('') || '<tr><td colspan="5">No materials.</td></tr>'}</table></div>
    <div class="grid"><div class="panel"><h3>Receive stock</h3><form onsubmit="receiveStock(event)"><div class="formrow"><label>Material<select name="productId">${state.data.products.map(p => `<option value="${p.id}">${esc(p.code)}</option>`).join('')}</select></label>
    <label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label>Warehouse<select name="warehouseId">${state.data.warehouses.map(w => `<option value="${w.id}">${esc(w.code)}</option>`).join('')}</select></label>
    <label>Qty<input name="qty" type="number" min="0.01" step="0.01" required></label><label>Batch no<input name="batchNo"></label></div><button class="btn" style="margin-top:12px">Receive</button></form></div>
    <div class="panel"><h3>Issue material</h3><form onsubmit="issueStock(event)"><div class="formrow"><label>Material<select name="productId">${state.data.products.map(p => `<option value="${p.id}">${esc(p.code)}</option>`).join('')}</select></label>
    <label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label>Warehouse<select name="warehouseId">${state.data.warehouses.map(w => `<option value="${w.id}">${esc(w.code)}</option>`).join('')}</select></label>
    <label>Qty<input name="qty" type="number" min="0.01" step="0.01" required></label></div><button class="btn" style="margin-top:12px">Issue</button></form></div></div>
    <div class="grid"><div class="panel"><h3>Reserve stock</h3><form onsubmit="reserveStock(event)"><div class="formrow"><label>Material<select name="productId">${state.data.products.map(p => `<option value="${p.id}">${esc(p.code)}</option>`).join('')}</select></label><label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label>Qty<input name="qty" type="number" min="0.01" step="0.01" required></label></div><button class="btn" style="margin-top:12px">Reserve</button></form></div>
    <div class="panel"><h3>Adjust stock</h3><form onsubmit="adjustStock(event)"><div class="formrow"><label>Material<select name="productId">${state.data.products.map(p => `<option value="${p.id}">${esc(p.code)}</option>`).join('')}</select></label><label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label>Delta (+/-)<input name="delta" type="number" step="0.01" required></label><label>Reason<input name="reason" required></label></div><button class="btn" style="margin-top:12px">Adjust</button></form></div></div>
    <div class="panel"><h3>Transfer between warehouses</h3><form onsubmit="transferStock(event)"><div class="formrow"><label>Material<select name="productId">${state.data.products.map(p => `<option value="${p.id}">${esc(p.code)}</option>`).join('')}</select></label><label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label>From warehouse<select name="warehouseId">${state.data.warehouses.map(w => `<option value="${w.id}">${esc(w.code)}</option>`).join('')}</select></label><label>To warehouse<select name="toWarehouseId">${state.data.warehouses.map(w => `<option value="${w.id}">${esc(w.code)}</option>`).join('')}</select></label><label>Qty<input name="qty" type="number" min="0.01" step="0.01" required></label></div><button class="btn" style="margin-top:12px">Transfer</button></form></div>`;
  },
  shopfloor() {
    return `<h1>Shop-Floor Terminal</h1><p class="sub">Large actions, minimal typing. Open a work order to start operations and report production.</p>
    <div class="panel"><h3>Machines</h3><table><tr><th>Code</th><th>Name</th><th>Status</th><th></th></tr>${state.data.machines.map(m => `<tr><td>${esc(m.code)}</td><td>${esc(m.name)}</td><td>${pill(m.status)}</td><td><select onchange="machineStatus('${m.id}',this.value)"><option value="">Set status…</option>${['IDLE', 'SETUP', 'RUNNING', 'PAUSED', 'MAINTENANCE', 'BREAKDOWN', 'OFFLINE'].map(s => `<option value="${s}">${s}</option>`).join('')}</select></td></tr>`).join('')}</table></div>
    <div class="panel"><h3>Active work orders</h3>${state.data.wos.filter(w => ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(w.status)).map(w => `<button class="btn bigbtn" style="margin:6px" onclick="openWo('${w.id}')">${esc(w.number)} · ${esc(w.productCode)} · ${fmt(w.quantity)} pcs</button>`).join('') || '<div class="empty">No active work orders on this site.</div>'}</div>
    <div class="panel"><h3>Record downtime</h3><form onsubmit="recordDowntime(event)"><div class="formrow"><label>Machine<select name="machineId">${state.data.machines.map(m => `<option value="${m.id}">${esc(m.code)}</option>`).join('')}</select></label><label>Site<select name="siteId">${state.data.sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label><label>Category<select name="category"><option>BREAKDOWN</option><option>SETUP</option><option>MATERIAL_WAIT</option><option>MAINTENANCE</option><option>OPERATOR_BREAK</option></select></label><label>Minutes<input name="durationMinutes" type="number" min="1" value="30"></label><label>Reason<input name="reason"></label></div><button class="btn" style="margin-top:12px">Record downtime</button></form></div>`;
  },
  quality() {
    const firstPlan = state.data.iplans[0];
    return `<h1>Quality Management</h1><p class="sub">Measurements are evaluated automatically against acceptance ranges. Failures create NCRs and quarantine stock.</p>
    <div class="grid"><div class="panel"><h3>Perform inspection</h3>${firstPlan ? `<form onsubmit="doInspection(event,'${firstPlan.id}')"><p>Plan: ${esc(firstPlan.name)} — ${esc(firstPlan.stage)}</p>${firstPlan.parameters.map(p => `<label>${esc(p.label)} (accept ${p.min}–${p.max} ${esc(p.unit)})<input name="${p.key}" type="number" step="0.01" required></label>`).join('')}<button class="btn" style="margin-top:12px">Submit inspection</button></form>` : '<div class="empty">No inspection plans.</div>'}</div>
    <div class="panel"><h3>Non-conformances</h3><table><tr><th>Defect</th><th>Qty</th><th>Status</th><th>Quarantined</th><th>Disposition</th><th>CAPA</th></tr>${state.data.ncrs.map(n => `<tr><td>${esc(n.defect)}</td><td>${fmt(n.affectedQty)}</td><td>${pill(n.status)}</td><td>${n.quarantined ? 'Yes' : 'No'}</td><td><select onchange="dispose('${n.id}',this.value)"><option value="">Disposition…</option>${['ACCEPT', 'REJECT', 'REWORK', 'SCRAP', 'CONDITIONAL_ACCEPT'].map(d => `<option value="${d}">${d}</option>`).join('')}</select></td><td><button class="btn ghost small" onclick="capaFromNcr('${n.id}')">Create CAPA</button></td></tr>`).join('') || '<tr><td colspan="6">No NCRs.</td></tr>'}</table></div>
    <div class="panel"><h3>CAPAs</h3><table><tr><th>Title</th><th>Root cause</th><th>Verified</th><th>Status</th><th></th></tr>${state.data.capas.map(c => `<tr><td>${esc(c.title)}</td><td>${esc(c.rootCause || '')}</td><td>${c.verified ? 'Yes' : 'No'}</td><td>${pill(c.status)}</td><td>${c.status === 'OPEN' ? `<button class="btn ghost small" onclick="capaVerify('${c.id}')">Verify</button> <button class="btn small" onclick="capaClose('${c.id}')">Close</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No CAPAs.</td></tr>'}</table></div>
    <div class="panel"><h3>Inspections</h3><table><tr><th>Plan</th><th>Result</th><th>Affected qty</th><th>Quarantine</th></tr>${state.data.inspections.map(i => `<tr><td>${esc(i.planId)}</td><td>${pill(i.overall)}</td><td>${fmt(i.affectedQty)}</td><td>${i.quarantine ? 'Yes' : 'No'}</td></tr>`).join('') || '<tr><td colspan="4">No inspections recorded.</td></tr>'}</table></div></div>`;
  },
  costing() {
    return `<h1>Costing</h1><p class="sub">Standard estimates from released BOM/routing rates; actuals from ledger issues and reported hours. Variance = actual − estimate.</p>
    <div class="panel"><h3>Work orders</h3><table><tr><th>Number</th><th>Product</th><th>Qty</th><th>Status</th><th></th></tr>${state.data.wos.map(w => `<tr><td>${esc(w.number)}</td><td>${esc(w.productCode)}</td><td>${fmt(w.quantity)}</td><td>${pill(w.status)}</td><td><button class="btn ghost small" onclick="woCost('${w.id}','estimate')">Estimate</button> <button class="btn ghost small" onclick="woCost('${w.id}','actual')">Actual</button> <button class="btn small" onclick="costApprove('${w.id}')">Approve sheet</button></td></tr>`).join('') || '<tr><td colspan="5">No work orders.</td></tr>'}</table></div>`;
  },
  masters() {
    return `<h1>Master Data</h1><p class="sub">Released BOM and routing revisions are immutable. Work orders pin the revision they were created with.</p>
    <div class="panel"><h3>Products (${state.data.products.length})</h3><table><tr><th>Code</th><th>Name</th><th>Type</th><th>UoM</th><th>Unit cost</th><th>Status</th></tr>${state.data.products.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}</td><td>${esc(p.type)}</td><td>${esc(p.uom)}</td><td>₹${fmt(p.unitCost)}</td><td>${pill(p.status)}</td></tr>`).join('')}</table></div>
    <div class="grid"><div class="panel"><h3>BOMs</h3><table><tr><th>Code</th><th>Rev</th><th>Status</th></tr>${state.data.boms.map(b => `<tr><td>${esc(b.code)}</td><td>${esc(b.revision)}</td><td>${pill(b.status)}</td></tr>`).join('')}</table></div>
    <div class="panel"><h3>Routings</h3><table><tr><th>Code</th><th>Rev</th><th>Status</th></tr>${state.data.routings.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.revision)}</td><td>${pill(r.status)}</td></tr>`).join('')}</table></div></div>`;
  },
  platform() {
    const p = state.data.platform;
    if (!p) return `<h1>Central Platform Admin</h1><p class="sub">Super admin manages organizations and subscriptions only — production operations belong to each organization.</p><div class="panel">Loading…</div>`;
    return `<h1>Central Platform Admin</h1><p class="sub">Super admin manages organizations and subscriptions only — production operations belong to each organization.</p>
    <div class="cards"><div class="card"><b>${p.organizations?.length ?? 0}</b><span>Organizations</span></div><div class="card"><b>${p.users?.length ?? 0}</b><span>Users</span></div><div class="card"><b>${p.sites?.length ?? 0}</b><span>Sites</span></div><div class="card"><b>${p.subscriptionCounts?.PROFESSIONAL ?? 0}</b><span>Professional subscriptions</span></div></div>
    <div class="panel"><h3>Organizations</h3><table><tr><th>Name</th><th>Plan</th><th>Active</th></tr>${(p.organizations || []).map(o => `<tr><td>${esc(o.name)}</td><td>${esc(o.plan)}</td><td>${o.active ? 'Yes' : 'No'}</td></tr>`).join('') || '<tr><td colspan="3">No organizations.</td></tr>'}</table></div>
    <div class="panel"><h3>Users</h3><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Org</th></tr>${(p.users || []).map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(u.orgId || 'platform')}</td></tr>`).join('') || '<tr><td colspan="4">No users.</td></tr>'}</table></div>`;
  },
};
window.woTransition = async (id, to) => { try { await api(`/api/work-orders/${id}/transition`, { method: 'POST', body: { to } }); state.data.wo = await api(`/api/work-orders/${id}`); } catch (e) { alert(e.message); } render(); };
window.autoReserve = async id => { try { await api(`/api/work-orders/${id}/auto-reserve`, { method: 'POST', body: {} }); alert('Materials reserved from available stock.'); } catch (e) { alert(e.message); } };
window.opStart = async (id, seq) => { try { await api(`/api/work-orders/${id}/operations/${seq}/start`, { method: 'POST', body: {} }); } catch (e) { alert(e.message); } state.data.wo = await api(`/api/work-orders/${id}`); render(); };
window.opComplete = async (id, seq) => { await api(`/api/work-orders/${id}/operations/${seq}/complete`, { method: 'POST', body: {} }); state.data.wo = await api(`/api/work-orders/${id}`); render(); };
window.reportProd = async (e, id) => { e.preventDefault(); const f = new FormData(e.target); try { await api(`/api/work-orders/${id}/report`, { method: 'POST', body: { seq: Number(f.get('seq')), goodQty: Number(f.get('goodQty')), rejectedQty: Number(f.get('rejectedQty')), scrapQty: Number(f.get('scrapQty')), laborHours: Number(f.get('laborHours')), machineHours: Number(f.get('machineHours')) } }); } catch (err) { alert(err.message); } state.data.wo = await api(`/api/work-orders/${id}`); render(); };
window.woCost = async (id, kind) => { const r = await api(`/api/work-orders/${id}/cost/${kind}`, { method: 'POST', body: {} }); alert(`${kind} cost: ₹${fmt(r.total)} total, ₹${fmt(r.unitCost)} / unit`); };
window.createPlan = async e => { e.preventDefault(); const f = new FormData(e.target); try { const p = await api('/api/plans', { method: 'POST', body: { orgId: state.user.orgId, siteId: f.get('siteId'), productId: f.get('productId'), quantity: Number(f.get('quantity')), dueDate: f.get('dueDate') } }); const r = await api(`/api/plans/${p.id}/mrp`, { method: 'POST', body: {} }); state.data.mrpResult = r; } catch (err) { alert(err.message); } render(); };
window.receiveStock = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/inventory/receive', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), qty: Number(f.get('qty')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.issueStock = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/inventory/issue', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), qty: Number(f.get('qty')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.machineStatus = async (id, status) => { if (!status) return; await api(`/api/machines/${id}/status`, { method: 'POST', body: { status } }); await loadAll(); render(); };
window.recordDowntime = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/downtime', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), durationMinutes: Number(f.get('durationMinutes')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.doInspection = async (e, planId) => { e.preventDefault(); const f = new FormData(e.target); const plan = state.data.iplans.find(p => p.id === planId); const results = plan.parameters.map(p => ({ key: p.key, value: Number(f.get(p.key)) })); try { const r = await api('/api/inspections', { method: 'POST', body: { planId, results, affectedQty: 10, quarantine: true } }); alert(`Inspection: ${r.overall}`); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.dispose = async (id, disposition) => { if (!disposition) return; await api(`/api/ncrs/${id}/disposition`, { method: 'POST', body: { disposition } }); await loadAll(); render(); };
window.planTransition = async (id, to) => { try { await api(`/api/plans/${id}/transition`, { method: 'POST', body: { to } }); } catch (e) { alert(e.message); } await loadAll(); render(); };
window.reserveStock = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/inventory/reserve', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), qty: Number(f.get('qty')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.adjustStock = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/inventory/adjust', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), delta: Number(f.get('delta')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.transferStock = async e => { e.preventDefault(); const f = new FormData(e.target); try { await api('/api/inventory/transfer', { method: 'POST', body: { orgId: state.user.orgId, ...Object.fromEntries(f), qty: Number(f.get('qty')) } }); await loadAll(); } catch (err) { alert(err.message); } render(); };
window.capaFromNcr = async id => { try { await api(`/api/ncrs/${id}/capa`, { method: 'POST', body: {} }); } catch (e) { alert(e.message); } await loadAll(); render(); };
window.capaVerify = async id => { try { await api(`/api/capas/${id}/verify`, { method: 'POST', body: {} }); } catch (e) { alert(e.message); } await loadAll(); render(); };
window.capaClose = async id => { try { await api(`/api/capas/${id}/close`, { method: 'POST', body: {} }); } catch (e) { alert(e.message); } await loadAll(); render(); };
window.costApprove = async woId => { try { const sheet = await api(`/api/work-orders/${woId}/cost/actual`, { method: 'POST', body: {} }); await api(`/api/cost-sheets/${sheet.id}/approve`, { method: 'POST', body: {} }); alert('Cost sheet approved.'); } catch (e) { alert(e.message); } render(); };

(async () => { if (state.token) await loadAll(); render(); })();
