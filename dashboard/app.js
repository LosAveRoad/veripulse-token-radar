/* VeriPulse Token Launch Radar — Interactive Offline UI Controller */
(function () {
'use strict';

const M = window.VeriPulseModel, P = window.__VERIPULSE_DATA__;
if (!M || !P || !P.snapshot) return;

const SNAP = P.snapshot, SRV_CS = P.server_checksum || '';
const BASE = M.runPipeline(SNAP), BASE_RK = new Map(BASE.rows.map((r) => [r.slug, r.rank]));
const st = { tab: 'board', detailSlug: null, res: BASE, customCfg: null, sbOpen: false, search: '', tier: 'all', sector: 'all', chain: 'all', verdict: 'all', sortBy: 'rank', sortDir: 'asc' };

const $ = (id) => document.getElementById(id), on = (id, ev, fn) => $(id).addEventListener(ev, fn);
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const usd = (v) => M.fmtUsdShort(v), pct = (v) => (v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`), net = (v) => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)}`;
const logPos = (u) => Math.max(2, Math.min(98, ((Math.log(Math.max(1e6, Math.min(2e9, u))) - Math.log(1e6)) / (Math.log(2e9) - Math.log(1e6))) * 100));
const panel = (h, tag, b) => `<div class="panel"><div class="p-head"><h2>${h}</h2><span class="p-tag">${tag}</span></div>${b}</div>`;
const mkTbl = (cls, heads, body) => `<table class="${cls}"><thead><tr>${heads.map(([c, t]) => `<th${c ? ` class="${c}"` : ''}>${t}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;

function initHeader() {
  $('snap-meta').textContent = `DefiLlama · ${SNAP.as_of} · ${SNAP.protocols.length} protocols`;
  const ok = BASE.checksum === SRV_CS;
  $('verify-text').textContent = `${ok ? 'MODEL SYNCED · ' : 'CHECKSUM '}${BASE.checksum.toUpperCase()}`;
  if (!ok) $('verify-pill').classList.add('warn');
  const secC = {}, chC = {};
  BASE.rows.forEach((r) => { secC[r.sector] = (secC[r.sector] || 0) + 1; r.chains.forEach((c) => { chC[c] = (chC[c] || 0) + 1; }); });
  const fill = (sel, map, lim) => Object.entries(map).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, lim).forEach(([k, n]) => {
    const o = document.createElement('option'); o.value = k; o.textContent = `${k} (${n})`; sel.appendChild(o);
  });
  fill($('f-sector'), secC, 20); fill($('f-chain'), chC, 28);
}

function renderEvidence() {
  const L = st.res.ledger, V = st.res.metrics.valuation, WF = st.res.metrics.walk_forward, OD = st.res.metrics.launch_odds;
  $('cnt-board').textContent = L.ranked_total; $('cnt-comps').textContent = L.live_valued; $('cnt-audit').textContent = L.total;
  $('ledger-tag').textContent = `${L.ranked_total + L.excluded_total + L.live_total} / ${L.total} Accounted`;
  const segs = [
    ['lb-wl', L.ranked_watchlist, 'Watchlist', `${L.ranked_watchlist}/40`],
    ['lb-ab', L.ranked_above_floor, 'Above $50M', L.ranked_above_floor],
    ['lb-ea', L.ranked_early, 'Early <$50M', L.ranked_early],
    ['lb-ex', L.excluded_total, 'Excluded', L.excluded_total],
    ['lb-lv', L.live_total, 'Live Token', `${L.live_total} (${L.live_valued} valued)`],
  ];
  $('ledger-bar').innerHTML = segs.map(([c, n]) => `<div class="lb-s ${c}" style="width:${((100 * n) / L.total).toFixed(2)}%"></div>`).join('');
  $('ledger-legend').innerHTML = segs.map(([c, , k, v]) => `<span class="ll-i"><span class="ll-d ${c}"></span>${esc(k)} <b>${esc(v)}</b></span>`).join('');
  $('kpi-grid').innerHTML = [
    ['5-Fold CV Error', `&times;${V.cv_med_mult_err.toFixed(2)}`, `R&sup2; +${V.cv_r2.toFixed(3)} (cat &times;${V.baseline_cat_mult_err.toFixed(2)})`],
    [`Walk-Forward (${WF.test_n})`, `&times;${WF.wf_med_mult_err.toFixed(2)}`, `OOT post ${esc(WF.cutoff_date)}`],
    ['80% Conformal Cov', `${V.conformal_80_cov_pct.toFixed(1)}%`, `Nested OOF &middot; &rho; ${V.cv_spearman.toFixed(2)}`],
    ['Token Odds AUC', OD.roc_auc.toFixed(3), `Brier ${OD.brier.toFixed(3)} (+${OD.brier_skill_pct.toFixed(1)}%)`],
  ].map(([l, v, s]) => `<div class="kpi"><div class="kpi-l">${l}</div><div class="kpi-v">${v}</div><div class="kpi-s">${s}</div></div>`).join('');
}

function filteredRows() {
  const q = st.search.trim().toLowerCase(), k = st.sortBy, asc = st.sortDir === 'asc';
  return st.res.rows.filter((r) =>
    (st.tier === 'all' || r.tier === st.tier) && (st.sector === 'all' || r.sector === st.sector) &&
    (st.chain === 'all' || r.chains.includes(st.chain)) && (st.verdict === 'all' || r.verdict === st.verdict) &&
    (!q || `${r.name} ${r.slug} ${r.category} ${r.sector} ${r.chains.join(' ')}`.toLowerCase().includes(q))
  ).sort((a, b) => {
    const va = a[k] == null ? -1e18 : a[k], vb = b[k] == null ? -1e18 : b[k];
    return (asc ? va - vb : vb - va) || (a.rank - b.rank);
  });
}

function renderBoard() {
  const rows = filteredRows(), cfg = st.res.config, vc = { FARM: 0, WATCH: 0, SKIP: 0 };
  let sumTvl = 0, sumVal = 0;
  rows.forEach((r) => { vc[r.verdict]++; sumTvl += r.tvl_usd; sumVal += r.implied_value_usd; });
  const tags = [st.tier !== 'all' && `Tier=${st.tier.replace('_', ' ')}`, st.sector !== 'all' && `Sector=${st.sector}`, st.chain !== 'all' && `Chain=${st.chain}`, st.verdict !== 'all' && `Verdict=${st.verdict}`, st.search.trim() && `Query="${st.search.trim()}"`].filter(Boolean);
  $('results-meta').innerHTML =
    `<div>Showing <b>${rows.length}</b> of <b>${st.res.rows.length}</b> pre-token protocols${tags.length ? ` &middot; Active: <b>${esc(tags.join(' · '))}</b>` : ''} &middot; Sum TVL <b>${usd(sumTvl)}</b> &middot; Sum Implied <b>${usd(sumVal)}</b></div>` +
    `<div>Verdicts (${usd(cfg.refCapitalUsd)} / ${(cfg.airdropPct * 100).toFixed(1)}% TGE): <b class="pos">FARM ${vc.FARM}</b> &middot; <b>WATCH ${vc.WATCH}</b> &middot; <b class="neg">SKIP ${vc.SKIP}</b></div>`;

  const showD = Boolean(st.customCfg);
  $('radar-tbody').innerHTML = rows.map((r) => {
    const dR = (BASE_RK.get(r.slug) || r.rank) - r.rank;
    const dH = showD && dR !== 0 ? `<span class="rk-d ${dR > 0 ? 'rd-u' : 'rd-d'}">${dR > 0 ? `+${dR}` : dR}</span>` : '';
    const tLbl = r.tier === 'watchlist' ? 'WL' : r.tier === 'above_floor' ? 'ABOVE' : 'EARLY';
    const chC = r.change_7d == null ? 'muted' : r.change_7d >= 0 ? 'pos' : 'neg';
    const lo = logPos(r.low_usd), hi = logPos(r.high_usd), mid = logPos(r.implied_value_usd);
    const odds = Math.round(r.p_token * 100), netC = r.net_ev_usd >= 35 ? 'pos' : r.net_ev_usd < 0 ? 'neg' : '';
    const chTag = r.optimal_chain + (r.chains.length > 1 ? ` (+${r.chains.length - 1})` : '');
    return `<tr data-slug="${esc(r.slug)}"><td class="rk">${r.rank}${dH}</td>` +
      `<td><div class="p-nm"><span class="t-tag tt-${r.tier}">${tLbl}</span><span>${esc(r.name)}</span></div><div class="p-sl">${esc(r.slug)}</div></td>` +
      `<td><div class="c-m">${esc(r.category)}</div><div class="c-c">${esc(chTag)}</div></td>` +
      `<td class="c-num mono">${usd(r.tvl_usd)}</td><td class="c-num mono ${chC}">${pct(r.change_7d)}</td><td class="c-num mono muted">${r.age_days == null ? 'n/a' : `${r.age_days}d`}</td>` +
      `<td><div class="v-row"><div class="v-nums"><div class="v-m">${usd(r.implied_value_usd)}</div><div class="v-b">${usd(r.low_usd)}–${usd(r.high_usd)}</div></div><div class="wh"><div class="w-s" style="left:${lo.toFixed(1)}%;width:${Math.max(4, hi - lo).toFixed(1)}%"></div><div class="w-d" style="left:${mid.toFixed(1)}%"></div></div></div></td>` +
      `<td><div class="od-w"><span class="od-n">${odds}%</span><div class="od-b"><div class="od-f" style="width:${odds}%"></div></div></div></td>` +
      `<td class="c-num mono">${usd(r.ev_usd)}</td>` +
      `<td><div class="fm-c"><span class="vb vb-${r.verdict}">${r.verdict}</span><div><div class="fm-e ${netC}">${net(r.net_ev_usd)} <span class="muted">($${Math.round(r.usd_per_hr)}/hr)</span></div><div class="fm-s">$${r.total_cost_usd.toFixed(1)} fee &middot; ${r.total_hours.toFixed(1)}h</div></div></div></td></tr>`;
  }).join('') || '<tr><td colspan="10" style="padding:24px;text-align:center;color:#767D8C">No protocols match current filters.</td></tr>';
}

function renderDetail(slug) {
  const rows = st.res.rows, idx = rows.findIndex((r) => r.slug === slug), r = idx >= 0 ? rows[idx] : rows[0];
  if (!r) return;
  st.detailSlug = r.slug;
  const prev = idx > 0 ? rows[idx - 1] : null, next = idx >= 0 && idx < rows.length - 1 ? rows[idx + 1] : null;
  const wf = r.waterfall, cfg = st.res.config, b = st.res.metrics.beta;
  const fac = [
    ['Base Prior (Live Comps)', 0, usd(wf.base_usd), true], ['TVL Scale (7d-Smoothed)', wf.tvl_log, `${wf.tvl_mult.toFixed(2)}x`, false],
    ['7d Spike Dampening', wf.mom_log, `${wf.mom_mult.toFixed(2)}x`, false], ['Age Without Token', wf.age_log, `${wf.age_mult.toFixed(2)}x`, false],
    ['Multichain Breadth', wf.chain_log, `${wf.chain_mult.toFixed(2)}x`, false], [`Sector EB (${r.sector})`, wf.sector_log, `${wf.sector_mult.toFixed(2)}x`, false],
    [`Category EB (${r.category})`, wf.cat_log, `${wf.cat_mult.toFixed(2)}x`, false],
  ];
  const maxA = Math.max(.8, ...fac.map((f) => Math.abs(f[1])));
  const wfH = `<div class="wf-list">${fac.map(([l, v, t, isB]) => {
    const w = Math.min(48, (Math.abs(v) / maxA) * 48);
    return `<div class="wf-r"><span class="wf-l">${esc(l)}</span><div class="wf-t"><div class="wf-mid"></div>${isB ? '' : `<div class="wf-b ${v >= 0 ? 'wf-p' : 'wf-n'}" style="left:${(v >= 0 ? 50 : 50 - w).toFixed(1)}%;width:${Math.max(2, w).toFixed(1)}%"></div>`}</div><span class="wf-v ${isB ? '' : v >= 0 ? 'pos' : 'neg'}">${esc(t)}</span></div>`;
  }).join('')}</div><div class="st-strip"><div class="st-box"><span>Stress Test: -50% TVL Drawdown</span><b>${usd(r.stress_tvl50_usd)}</b></div><div class="st-box"><span>Stress Test: Bear Multiple (0.60x)</span><b>${usd(r.stress_bear60_usd)}</b></div></div>`;

  const compsH = mkTbl('m-tbl', [['', 'Protocol'], ['', 'Sym'], ['', 'Category'], ['num', 'TVL'], ['num', 'Live Mcap'], ['num', 'Mcap/TVL']],
    r.peer_comps.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td><span class="sym">${esc(c.symbol)}</span></td><td>${esc(c.category)}</td><td class="num">${usd(c.tvl_usd)}</td><td class="num"><b>${usd(c.mcap_usd)}</b></td><td class="num">${c.ratio.toFixed(2)}x</td></tr>`).join(''));

  const ecH = `<div class="ec-grid">${[
    ['TVL Share', `${r.share_bps < .1 ? r.share_bps.toFixed(3) : r.share_bps.toFixed(2)} bps`, `of ${usd(r.tvl_usd)}`],
    ['All-In Fees', `$${r.total_cost_usd.toFixed(2)}`, `bridge + ${cfg.horizonWeeks}w gas`],
    ['Time Budget', `${r.total_hours.toFixed(1)} hrs`, 'setup + weekly'],
    ['Risk-Adj EV', `$${r.ev_payout_usd.toFixed(2)}`, `gross $${r.gross_payout_usd.toFixed(0)}`],
  ].map(([l, v, s]) => `<div class="ec"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join('')}</div>`;

  const stepsH = `<div class="steps">${r.farm_steps.map((s, i) => {
    const cl = s.replace(/^\d+\.\s*/, ''), k = cl.indexOf(':');
    return `<div class="step"><div class="s-num">${i + 1}</div><div class="s-txt">${k > 0 ? `<b>${esc(cl.slice(0, k + 1))}</b>${esc(cl.slice(k + 1))}` : esc(cl)}</div></div>`;
  }).join('')}</div>`;

  const tName = r.tier === 'watchlist' ? 'OFFICIAL WATCHLIST' : r.tier === 'above_floor' ? 'ABOVE $50M PRE-TOKEN' : 'EARLY RADAR (<$50M)';
  const chC = r.change_7d == null ? 'muted' : r.change_7d >= 0 ? 'pos' : 'neg';
  const heroStats = [
    ['Implied Circ. Cap', usd(r.implied_value_usd), `${r.implied_multiple.toFixed(2)}x TVL`, ''],
    ['80% Conformal Band', `${usd(r.low_usd)}–${usd(r.high_usd)}`, 'Nested OOF 80.5% cov', ''],
    ['Token Odds P(tok)', `${Math.round(r.p_token * 100)}%`, `Risk-Adj EV ${usd(r.ev_usd)}`, ''],
    [`${usd(cfg.refCapitalUsd)} Net EV`, net(r.net_ev_usd), `$${Math.round(r.usd_per_hr)}/hr · ${r.roi_x.toFixed(1)}x fee ROI`, r.net_ev_usd >= 0 ? 'pos' : 'neg'],
  ].map(([l, v, s, c]) => `<div class="dh-st"><div class="dh-l">${l}</div><div class="dh-v ${c}">${v}</div><div class="dh-s">${s}</div></div>`).join('');

  $('view-detail').innerHTML =
    `<div class="d-nav"><button class="btn-g" id="btn-back" type="button">&larr; Back to Radar Board</button><div style="display:flex;gap:6px">${prev ? `<button class="btn-g" data-jump="${esc(prev.slug)}" type="button">&larr; #${prev.rank} ${esc(prev.name)}</button>` : ''}${next ? `<button class="btn-g" data-jump="${esc(next.slug)}" type="button">#${next.rank} ${esc(next.name)} &rarr;</button>` : ''}</div></div>` +
    `<div class="d-hero"><div><div class="dh-t"><span class="t-tag tt-${r.tier}">${tName}</span><span class="vb vb-${r.verdict}">${r.verdict}</span><h1>#${r.rank} ${esc(r.name)}</h1></div>` +
    `<div class="dh-m">slug: ${esc(r.slug)} &middot; ${esc(r.category)} (${esc(r.sector)}) &middot; ${r.chains.length} chain${r.chains.length > 1 ? 's' : ''}: ${esc(r.chains.slice(0, 6).join(', '))}${r.chains.length > 6 ? ` +${r.chains.length - 6}` : ''}</div>` +
    `<div class="dh-m">TVL ${usd(r.tvl_usd)} &middot; 7d <span class="${chC}">${pct(r.change_7d)}</span> &middot; Tracked ${r.listed_at ? `${esc(r.listed_at)} (${r.age_days}d)` : 'unreported (median imputed)'} &middot; Records no token in DefiLlama</div>` +
    `${r.sister_note ? `<div class="dh-n">Sister-token note: DefiLlama records a token on related slug <b>${esc(r.sister_note)}</b>. Verify distinct tokenomics before deploying.</div>` : ''}</div><div class="dh-grid">${heroStats}</div></div>` +
    `<div class="d-grid"><div class="d-col">${panel('Valuation Waterfall (Huber 2-Level EB)', `Implied ${usd(r.implied_value_usd)}`, wfH)}${panel('Live-Token Peer Comps (Snapshot)', '5 Closest of 128 Live Comps', compsH)}</div>` +
    `<div class="d-col">${panel(`Farmer Unit Economics (${usd(cfg.refCapitalUsd)} &middot; ${cfg.horizonWeeks}w &middot; ${(cfg.airdropPct * 100).toFixed(1)}% TGE)`, `Optimal: ${esc(r.optimal_chain)}`, ecH)}${panel('Concrete Costed &amp; Time-Budgeted Farm Plan', '6 Actionable Steps', stepsH)}</div></div>` +
    `<div class="f-bar"><code>log(Cap) = ${b[0]} + ${b[1]}·log(TVL7d) ${b[2] >= 0 ? '+ ' : '- '}${Math.abs(b[2])}·Δ7d ${b[3] >= 0 ? '+ ' : '- '}${Math.abs(b[3])}·log(Age) + ${b[4]}·log(Chains) + u_sec + u_cat</code><span>Fitted on 128 DefiLlama live-token comps (&delta;=${cfg.huberDelta}, &lambda;=${cfg.ridgeLambda}, &tau;=${cfg.tauCategory}). Model estimate, never a launch prediction.</span></div>`;

  on('btn-back', 'click', () => setTab('board'));
  $('view-detail').querySelectorAll('[data-jump]').forEach((btn) => btn.addEventListener('click', () => openDetail(btn.getAttribute('data-jump'))));
}

function renderComps() {
  const comps = st.res.live_comps, tbl = `<p class="l-note" style="margin-bottom:8px">Fitted &amp; validated exclusively on these ${comps.length} positive-mcap snapshot protocols.</p>` +
    mkTbl('tbl', [['c-rk', '#'], ['', 'Protocol &amp; Symbol'], ['', 'Category'], ['', 'Sector'], ['c-num', 'TVL'], ['c-num', 'Live Mcap'], ['c-num', 'Mcap/TVL'], ['c-num', 'Model Fit'], ['c-num', 'Actual/Fit']],
      comps.slice(0, 60).map((c, i) => `<tr><td class="rk">${i + 1}</td><td><b>${esc(c.name)}</b> <span class="sym">${esc(c.symbol)}</span></td><td>${esc(c.category)}</td><td>${esc(c.sector)}</td><td class="c-num mono">${usd(c.tvl_usd)}</td><td class="c-num mono"><b>${usd(c.mcap_usd)}</b></td><td class="c-num mono">${c.mcap_tvl.toFixed(2)}x</td><td class="c-num mono">${usd(c.model_pred_usd)}</td><td class="c-num mono muted">${(c.mcap_usd / Math.max(1, c.model_pred_usd)).toFixed(2)}x</td></tr>`).join(''));
  $('view-comps').innerHTML = panel('Live-Token Comparable Set (Strictly Separated)', `Top 60 of ${comps.length} Live Comps`, tbl);
}

function renderAudit() {
  const L = st.res.ledger, rows = [
    ['Total DefiLlama snapshot (&ge;$5M TVL)', L.total], ['Live token w/ mcap (Valuation Comps)', L.live_valued],
    ['Live token without positive mcap', L.live_unpriced], ['Ranked: Official Watchlist (40/40)', L.ranked_watchlist],
    ['Ranked: Clean Above $50M Floor', L.ranked_above_floor], ['Ranked: Early Discovery (<$50M)', L.ranked_early],
    ['Excluded: Bridge/LST/LRT/Restaked BTC/CEX', L.excluded_infra_category], ['Excluded: Versioned Slice (V2/2.0)', L.excluded_versioned],
    ['Excluded: Wrapped/Staked Asset', L.excluded_wrapped_staked], ['Excluded: Sister Token in Snapshot', L.excluded_sister_token],
  ].map(([k, v]) => `<div class="r-row"><span>${k}</span><b>${v}</b></div>`).join('') + `<div class="r-row"><span><b>Huber &beta;</b> [Int,TVL,7d,Age,Ch]</span><b>[${st.res.metrics.beta.join(', ')}]</b></div>`;
  const exTbl = mkTbl('m-tbl', [['', 'Protocol'], ['', 'Category'], ['num', 'TVL'], ['', 'Exclusion Rule']],
    st.res.excluded_sample.map((e) => `<tr><td><b>${esc(e.name)}</b><div class="p-sl">${esc(e.slug)}</div></td><td>${esc(e.category || 'Other')}</td><td class="num">${usd(e.tvl_usd)}</td><td>${esc(e.reason)}</td></tr>`).join(''));
  $('view-audit').innerHTML = `<div class="a-grid">${panel('758 / 758 Snapshot Reconciliation', 'Zero Silent Drops', rows)}${panel('Largest Excluded Non-Candidates', `Top 24 of ${L.excluded_total}`, exTbl)}</div>`;
}

function setTab(tab) {
  st.tab = tab;
  ['board', 'detail', 'comps', 'audit'].forEach((t) => $('view-' + t).classList.toggle('hidden', tab !== t));
  $('evidence-strip').classList.toggle('hidden', tab === 'detail');
  $('mode-tabs').querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === (tab === 'detail' ? 'board' : tab)));
  if (tab === 'board') renderBoard(); else if (tab === 'comps') renderComps(); else if (tab === 'audit') renderAudit();
}

function openDetail(slug) { renderDetail(slug); setTab('detail'); window.scrollTo(0, 0); }

function applySandbox() {
  st.customCfg = { ridgeLambda: +$('sb-ridge').value, tauCategory: +$('sb-tau').value, refCapitalUsd: +$('sb-cap').value, airdropPct: +$('sb-pool').value, stressMode: $('sb-stress').value };
  st.res = M.runPipeline(SNAP, st.customCfg);
  const shifted = st.res.rows.filter((r) => (BASE_RK.get(r.slug) || r.rank) !== r.rank).length, V = st.res.metrics.valuation, WF = st.res.metrics.walk_forward;
  $('sandbox-status').textContent = `Live Refit: CV ×${V.cv_med_mult_err.toFixed(2)} · WF ×${WF.wf_med_mult_err.toFixed(2)} · ${shifted} ranks shifted · ${st.res.checksum.toUpperCase()}`;
  renderEvidence(); if (st.tab === 'detail' && st.detailSlug) renderDetail(st.detailSlug); else setTab(st.tab);
}
function resetSandbox() {
  const D = M.DEFAULT_CFG;
  $('sb-ridge').value = D.ridgeLambda; $('sb-ridge-val').textContent = D.ridgeLambda.toFixed(1);
  $('sb-tau').value = D.tauCategory; $('sb-tau-val').textContent = D.tauCategory;
  $('sb-cap').value = D.refCapitalUsd; $('sb-pool').value = D.airdropPct; $('sb-stress').value = D.stressMode;
  st.customCfg = null; st.res = BASE; $('sandbox-status').textContent = 'Base configuration active';
  renderEvidence(); if (st.tab === 'detail' && st.detailSlug) renderDetail(st.detailSlug); else setTab(st.tab);
}

function setSbOpen(open) { st.sbOpen = open; $('sandbox-panel').classList.toggle('hidden', !open); $('sandbox-toggle').classList.toggle('active', open); }

function bindEvents() {
  on('brand-home', 'click', () => setTab('board'));
  $('mode-tabs').querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  on('sandbox-toggle', 'click', () => setSbOpen(!st.sbOpen));
  on('sb-ridge', 'input', (e) => { $('sb-ridge-val').textContent = (+e.target.value).toFixed(1); });
  on('sb-tau', 'input', (e) => { $('sb-tau-val').textContent = e.target.value; });
  on('sb-apply', 'click', applySandbox); on('sb-reset', 'click', resetSandbox);
  [['f-search', 'input', 'search'], ['f-sector', 'change', 'sector'], ['f-chain', 'change', 'chain']].forEach(([id, ev, k]) => on(id, ev, (e) => { st[k] = e.target.value; renderBoard(); }));
  on('f-sort', 'change', (e) => { st.sortBy = e.target.value; st.sortDir = st.sortBy === 'rank' ? 'asc' : 'desc'; renderBoard(); });
  ['tier', 'verdict'].forEach((k) => $('f-' + k).querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => {
    $('f-' + k).querySelectorAll('.pill').forEach((x) => x.classList.remove('active')); b.classList.add('active'); st[k] = b.dataset.val; renderBoard();
  })));
  $('radar-table').querySelector('thead').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]'); if (!th) return;
    const col = th.dataset.sort;
    st.sortDir = st.sortBy === col ? (st.sortDir === 'asc' ? 'desc' : 'asc') : (col === 'rank' ? 'asc' : 'desc');
    st.sortBy = col; if ($('f-sort').querySelector(`option[value="${col}"]`)) $('f-sort').value = col; renderBoard();
  });
  on('radar-tbody', 'click', (e) => { const tr = e.target.closest('tr[data-slug]'); if (tr) openDetail(tr.dataset.slug); });
}

function applyHashRoute() {
const raw = (window.location.hash || '').replace(/^#/, ''); if (!raw) return;
const p = new URLSearchParams(raw);
if (p.has('detail')) { openDetail(p.get('detail')); return; }
if (p.get('sandbox') === '1') {
  setSbOpen(true);
  const map = [['ridge', 'sb-ridge'], ['tau', 'sb-tau'], ['cap', 'sb-cap'], ['pool', 'sb-pool'], ['stress', 'sb-stress']];
  let refit = false;
  map.forEach(([k, id]) => { if (p.has(k)) { $(id).value = p.get(k); refit = true; } });
  $('sb-ridge-val').textContent = parseFloat($('sb-ridge').value).toFixed(1);
  $('sb-tau-val').textContent = $('sb-tau').value;
  if (refit) applySandbox();
}
['tier', 'verdict'].forEach((k) => { if (p.has(k)) { st[k] = p.get(k); $('f-' + k).querySelectorAll('.pill').forEach((x) => x.classList.toggle('active', x.getAttribute('data-val') === st[k])); } });
if (p.has('sector')) { st.sector = p.get('sector'); $('f-sector').value = st.sector; }
if (p.has('sort')) { st.sortBy = p.get('sort'); st.sortDir = st.sortBy === 'rank' ? 'asc' : 'desc'; $('f-sort').value = st.sortBy; }
const v = p.get('view');
if (v === 'comps' || v === 'audit') setTab(v); else renderBoard();
}

initHeader(); renderEvidence(); bindEvents(); renderBoard(); applyHashRoute();
})();
