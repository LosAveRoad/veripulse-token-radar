/* VeriPulse Token Launch Radar — Shared Valuation, Propensity & Farm Engine
 * Runs identically in Node 22 (main.ts) and browser. Deterministic, zero network.
 */
(function (root) {
'use strict';

const DEFAULT_CFG = {
  huberDelta: 1.25, ridgeLambda: 6.0, tauSector: 5.0, tauCategory: 10.0,
  oddsL2: 4.0, oddsCatTau: 6.0, refCapitalUsd: 10000, airdropPct: 0.075,
  horizonWeeks: 12, stressMode: 'base',
};

const EXCL_CATS = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const VER_RE = /\s+(v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;

// Deterministic chain execution cost tiers: [setupGas, weeklyGas, bridgeUsd, exitGas]
function chainFeeProfile(ch) {
  if (ch === 'Ethereum') return [12, 4.5, 9, 9];
  if (ch === 'Bitcoin') return [10, 3.5, 14, 10];
  if (ch === 'Tron') return [1.8, .8, 2, 1.5];
  if (/^(Solana|Sui|Aptos|Flare|Stellar|Algorand|Ripple|Noble)$/i.test(ch)) return [.12, .04, 1.6, .12];
  if (/^(Base|Arbitrum|Optimism|Hyperliquid L1|Monad|Polygon|Binance|Ink|Plasma|Mantle|Berachain|Arc|Plume Mainnet)$/i.test(ch)) return [.38, .15, 2.0, .35];
  return [.7, .25, 2.8, .65];
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0), clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rnd = (x, d) => Math.round(x * 10 ** d) / 10 ** d, mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function fnv1a(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
const foldOf = (k, n) => fnv1a(k) % n;
function median(arr) { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : .5 * (a[m - 1] + a[m]); }
function fmtUsdShort(v) {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  return a >= 1e9 ? `${s}$${(a / 1e9).toFixed(2)}B` : a >= 1e8 ? `${s}$${Math.round(a / 1e6)}M` : a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${s}$${Math.round(a / 1e3)}K` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(1)}K` : `${s}$${Math.round(a)}`;
}
function sectorOf(c) {
  if (!c) return 'Other';
  if (/Dex|Derivatives|Options|Prediction|Basis|Perp|OTC|Launchpad|NFT/i.test(c)) return 'Trading & Markets';
  if (/Lending|CDP|Collateral|RWA|Stablecoin|Payments|Insurance|Card/i.test(c)) return 'Credit & RWA';
  if (/Yield|Curator|Allocator|Liquidity|Farm|Staking Pool|Indexes|Governance|DOR/i.test(c)) return 'Yield & Vaults';
  return /Bridge|Staking|Restaking|Chain|Privacy|AI|Locker|BTC/i.test(c) ? 'Infra & Staking' : 'Other';
}
function ageDaysOf(p, asOfMs) { if (!p.listed_at) return null; const ms = Date.parse(p.listed_at + 'T00:00:00Z'); return Number.isFinite(ms) ? Math.max(1, (asOfMs - ms) / 864e5) : null; }
const hasRecordedToken = (p) => p.gecko_id !== null || p.symbol !== null || (p.mcap_usd !== null && p.mcap_usd > 0);
function solveLinear(A, b) {
  const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
  for (let i = 0; i < n; i++) {
    let piv = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]]; const d = Math.abs(M[i][i]) > 1e-12 ? M[i][i] : 1e-12;
    for (let c = i; c <= n; c++) M[i][c] /= d;
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((r) => r[n]);
}
function spearman(xs, ys) {
  const rk = (a) => { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = new Array(a.length); idx.forEach((p, i) => { r[p[1]] = i + 1; }); return r; };
  const rx = rk(xs), ry = rk(ys), n = rx.length, m = (n + 1) / 2; let num = 0, d1 = 0, d2 = 0;
  for (let i = 0; i < n; i++) { num += (rx[i] - m) * (ry[i] - m); d1 += (rx[i] - m) ** 2; d2 += (ry[i] - m) ** 2; }
  return d1 > 0 && d2 > 0 ? num / Math.sqrt(d1 * d2) : 0;
}
function computeAuc(labels, probs) {
  let pos = 0, neg = 0, wins = 0;
  for (let i = 0; i < labels.length; i++) if (labels[i] === 1) { pos++; for (let j = 0; j < labels.length; j++) if (labels[j] === 0) wins += probs[i] > probs[j] ? 1 : probs[i] === probs[j] ? .5 : 0; } else neg++;
  return pos > 0 && neg > 0 ? wins / (pos * neg) : .5;
}
function logTvlSmooth(p, mult) {
  const tvl = Math.max(1, p.tvl_usd * (mult || 1)), ch = clamp(p.change_7d === null ? 0 : p.change_7d, -50, 100) / 100;
  return .5 * (Math.log(tvl) + Math.log(tvl / Math.max(.25, 1 + ch)));
}

/** Account for 100% of snapshot protocols in mutually exclusive buckets. */
function partitionUniverse(snapshot) {
  const wlSet = new Set(snapshot.watchlist || []), floor = snapshot.floor_usd || 5e7;
  const liveValued = [], liveUnpriced = [], liveRoots = new Map();
  for (const p of snapshot.protocols) {
    if (!hasRecordedToken(p)) continue;
    (p.mcap_usd !== null && p.mcap_usd > 0 ? liveValued : liveUnpriced).push(p);
    const tok = p.slug.split('-')[0];
    if (tok.length >= 4 && !liveRoots.has(tok)) liveRoots.set(tok, p.slug);
  }
  const ranked = [], excluded = [];
  const ledger = { total: snapshot.protocols.length, live_valued: liveValued.length, live_unpriced: liveUnpriced.length, live_total: liveValued.length + liveUnpriced.length, ranked_watchlist: 0, ranked_above_floor: 0, ranked_early: 0, ranked_total: 0, excluded_infra_category: 0, excluded_exchange_brand: 0, excluded_versioned: 0, excluded_wrapped_staked: 0, excluded_sister_token: 0, excluded_total: 0 };
  const drop = (p, k, reason) => { ledger[k]++; excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason }); };
  for (const p of snapshot.protocols) {
    if (hasRecordedToken(p)) continue;
    const tok = p.slug.split('-')[0], sister = tok.length >= 4 && liveRoots.has(tok) && p.slug !== tok ? liveRoots.get(tok) : null;
    if (wlSet.has(p.slug)) { ledger.ranked_watchlist++; ranked.push({ protocol: p, tier: 'watchlist', in_watchlist: true, sister_note: sister }); }
    else if (EXCL_CATS.has(p.category)) drop(p, 'excluded_infra_category', 'Infra/wrapper category');
    else if (EXCH_RE.test(p.name)) drop(p, 'excluded_exchange_brand', 'Exchange product');
    else if (VER_RE.test(p.name)) drop(p, 'excluded_versioned', 'Versioned slice');
    else if (WRAP_RE.test(p.name)) drop(p, 'excluded_wrapped_staked', 'Wrapped/staked asset');
    else if (sister) drop(p, 'excluded_sister_token', `Sister token (${sister})`);
    else { const tier = p.tvl_usd >= floor ? 'above_floor' : 'early'; ledger[tier === 'above_floor' ? 'ranked_above_floor' : 'ranked_early']++; ranked.push({ protocol: p, tier, in_watchlist: false, sister_note: null }); }
  }
  ledger.ranked_total = ranked.length; ledger.excluded_total = excluded.length;
  const oddsUniverse = snapshot.protocols.filter((p) => !EXCL_CATS.has(p.category) && !EXCH_RE.test(p.name) && !VER_RE.test(p.name) && !WRAP_RE.test(p.name));
  return { liveValued, liveUnpriced, ranked, excluded, oddsUniverse, ledger };
}

function featureCenters(train, asOfMs, tvlFn) {
  const ages = train.map((p) => ageDaysOf(p, asOfMs)).filter((v) => v !== null);
  const medAge = ages.length ? median(ages) : 365;
  return {
    medAge,
    mTvl: mean(train.map(tvlFn)),
    mAge: mean(train.map((p) => Math.log(1 + (ageDaysOf(p, asOfMs) || medAge)))),
    mCh: mean(train.map((p) => Math.log(1 + p.chains.length))),
  };
}

/** Two-Level Hierarchical Huber IRLS Ridge Regression + Empirical-Bayes Sector/Category Shrinkage. */
function fitValuationModel(train, asOfMs, cfg) {
  const c = featureCenters(train, asOfMs, (p) => logTvlSmooth(p, 1));
  const feat = (p, m) => [1, logTvlSmooth(p, m || 1) - c.mTvl, clamp(p.change_7d === null ? 0 : p.change_7d, -35, 50) / 100, Math.log(1 + (ageDaysOf(p, asOfMs) || c.medAge)) - c.mAge, Math.log(1 + p.chains.length) - c.mCh];
  const X = train.map((p) => feat(p, 1)), y = train.map((p) => Math.log(p.mcap_usd)), d = 5;
  let w = new Array(train.length).fill(1), beta = new Array(d).fill(0);

  for (let it = 0; it < 25; it++) {
    const A = Array.from({ length: d }, () => new Array(d).fill(0)), g = new Array(d).fill(0);
    for (let i = 0; i < train.length; i++) for (let a = 0; a < d; a++) { g[a] += w[i] * X[i][a] * y[i]; for (let b = 0; b < d; b++) A[a][b] += w[i] * X[i][a] * X[i][b]; }
    for (let a = 1; a < d; a++) A[a][a] += cfg.ridgeLambda;
    beta = solveLinear(A, g);
    const res = y.map((yi, i) => yi - X[i].reduce((s, v, j) => s + v * beta[j], 0));
    const th = cfg.huberDelta * (median(res.map(Math.abs)) * 1.4826 || 1);
    w = res.map((r) => (Math.abs(r) <= th ? 1 : th / Math.abs(r)));
  }

  const ebFit = (keys, residuals, cap, tau) => {
    const num = {}, den = {}, eff = {};
    keys.forEach((k, i) => { num[k] = (num[k] || 0) + w[i] * clamp(residuals[i], -cap, cap); den[k] = (den[k] || 0) + w[i]; });
    Object.keys(num).forEach((k) => { eff[k] = num[k] / (den[k] + tau); });
    return eff;
  };
  const basePred = X.map((xi) => xi.reduce((s, v, j) => s + v * beta[j], 0));
  const secEff = ebFit(train.map((p) => sectorOf(p.category)), y.map((yi, i) => yi - basePred[i]), 3, cfg.tauSector);
  const catEff = ebFit(train.map((p) => p.category || 'Other'), y.map((yi, i) => yi - basePred[i] - (secEff[sectorOf(train[i].category)] || 0)), 2.5, cfg.tauCategory);

  function explain(p, m) {
    const x = feat(p, m || 1), tL = x[1] * beta[1], mL = x[2] * beta[2], aL = x[3] * beta[3], cL = x[4] * beta[4], sL = secEff[sectorOf(p.category)] || 0, kL = catEff[p.category || 'Other'] || 0;
    const e = (v) => rnd(Math.exp(v), 3);
    return {
      totalLog: beta[0] + tL + mL + aL + cL + sL + kL,
      parts: { base_usd: Math.round(Math.exp(beta[0])), tvl_mult: e(tL), mom_mult: e(mL), age_mult: e(aL), chain_mult: e(cL), sector_mult: e(sL), cat_mult: e(kL), tvl_log: rnd(tL, 3), mom_log: rnd(mL, 3), age_log: rnd(aL, 3), chain_log: rnd(cL, 3), sector_log: rnd(sL, 3), cat_log: rnd(kL, 3) },
    };
  }
  return { beta: beta.map((v) => rnd(v, 4)), secEff, catEff, explain, predictLog: (p, m) => explain(p, m).totalLog };
}

/** Strict 5-fold CV + Nested Inner-OOF Split-Conformal 80% calibration + Baselines. */
function crossValidateValuation(liveValued, asOfMs, cfg) {
  const errs = [], yT = [], yP = [], bGlob = [], bCat = [], bCatP = [];
  let covHits = 0;
  for (let f = 0; f < 5; f++) {
    const tr = liveValued.filter((p) => foldOf(p.slug, 5) !== f), te = liveValued.filter((p) => foldOf(p.slug, 5) === f);
    const m = fitValuationModel(tr, asOfMs, cfg), inAbs = [];
    for (let g = 0; g < 4; g++) {
      const im = fitValuationModel(tr.filter((p) => foldOf(p.slug + '#in', 4) !== g), asOfMs, cfg);
      tr.filter((p) => foldOf(p.slug + '#in', 4) === g).forEach((p) => inAbs.push(Math.abs(Math.log(p.mcap_usd) - im.predictLog(p, 1))));
    }
    inAbs.sort((a, b) => a - b);
    const q80F = inAbs[Math.min(inAbs.length - 1, Math.ceil(.8 * (inAbs.length + 1)) - 1)];
    const medG = median(tr.map((p) => Math.log(p.mcap_usd / p.tvl_usd))), byC = {};
    tr.forEach((p) => (byC[p.category] || (byC[p.category] = [])).push(Math.log(p.mcap_usd / p.tvl_usd)));
    for (const p of te) {
      const yt = Math.log(p.mcap_usd), yp = m.predictLog(p, 1), ae = Math.abs(yt - yp);
      errs.push(ae); yT.push(yt); yP.push(yp); if (ae <= q80F) covHits++;
      bGlob.push(Math.abs(yt - (Math.log(p.tvl_usd) + medG)));
      const bc = Math.log(p.tvl_usd) + (byC[p.category] ? median(byC[p.category]) : medG);
      bCat.push(Math.abs(yt - bc)); bCatP.push(bc);
    }
  }
  const my = mean(yT), ssTot = yT.reduce((a, v) => a + (v - my) ** 2, 0), sOOF = errs.slice().sort((a, b) => a - b);
  return {
    n: liveValued.length, cv_med_mult_err: rnd(Math.exp(median(errs)), 2),
    cv_r2: rnd(1 - yT.reduce((a, v, i) => a + (v - yP[i]) ** 2, 0) / ssTot, 3),
    cv_spearman: rnd(spearman(yT, yP), 3), conformal_80_cov_pct: rnd((100 * covHits) / liveValued.length, 1),
    q80_log: rnd(sOOF[Math.min(sOOF.length - 1, Math.ceil(.8 * (sOOF.length + 1)) - 1)], 4),
    baseline_global_mult_err: rnd(Math.exp(median(bGlob)), 2), baseline_cat_mult_err: rnd(Math.exp(median(bCat)), 2),
    baseline_cat_r2: rnd(1 - yT.reduce((a, v, i) => a + (v - bCatP[i]) ** 2, 0) / ssTot, 3),
  };
}

/** Temporal walk-forward validation: train earliest 70% by listed_at, test newest 30%. */
function walkForwardValuation(liveValued, asOfMs, cfg) {
  const dated = liveValued.filter((p) => p.listed_at !== null).slice().sort((a, b) => cmp(a.listed_at, b.listed_at) || cmp(a.slug, b.slug));
  const sp = Math.floor(dated.length * .7), tr = dated.slice(0, sp), te = dated.slice(sp), m = fitValuationModel(tr, asOfMs, cfg);
  return { train_n: tr.length, test_n: te.length, cutoff_date: te.length ? te[0].listed_at : null, wf_med_mult_err: rnd(Math.exp(median(te.map((p) => Math.abs(Math.log(p.mcap_usd) - m.predictLog(p, 1))))), 2) };
}

/** L2-Regularized Logistic Regression for empirical token-presence propensity P(token). */
function fitLaunchOddsModel(train, asOfMs, cfg) {
  const c = featureCenters(train, asOfMs, (p) => Math.log(p.tvl_usd));
  const baseRate = clamp(mean(train.map((p) => (hasRecordedToken(p) ? 1 : 0))), .05, .95), baseL = Math.log(baseRate / (1 - baseRate)), cStat = {}, catL = {};
  train.forEach((p) => { const k = p.category || 'Other', st = cStat[k] || (cStat[k] = { n: 0, pos: 0 }); st.n++; if (hasRecordedToken(p)) st.pos++; });
  Object.keys(cStat).forEach((k) => { const sm = (cStat[k].pos + cfg.oddsCatTau * baseRate) / (cStat[k].n + cfg.oddsCatTau); catL[k] = Math.log(sm / (1 - sm)) - baseL; });

  const feat = (p) => [1, Math.log(p.tvl_usd) - c.mTvl, clamp(p.change_7d === null ? 0 : p.change_7d, -50, 100) / 100, Math.log(1 + (ageDaysOf(p, asOfMs) || c.medAge)) - c.mAge, Math.log(1 + p.chains.length) - c.mCh, catL[p.category || 'Other'] || 0];
  const X = train.map(feat), y = train.map((p) => (hasRecordedToken(p) ? 1 : 0)), d = 6;
  let beta = new Array(d).fill(0);
  for (let it = 0; it < 20; it++) {
    const H = Array.from({ length: d }, () => new Array(d).fill(0)), g = new Array(d).fill(0);
    for (let i = 0; i < train.length; i++) {
      const pr = 1 / (1 + Math.exp(-clamp(X[i].reduce((s, v, j) => s + v * beta[j], 0), -20, 20))), wi = Math.max(1e-6, pr * (1 - pr)), diff = y[i] - pr;
      for (let a = 0; a < d; a++) { g[a] += X[i][a] * diff; for (let b = 0; b < d; b++) H[a][b] += wi * X[i][a] * X[i][b]; }
    }
    for (let a = 1; a < d; a++) { g[a] -= cfg.oddsL2 * beta[a]; H[a][a] += cfg.oddsL2; }
    solveLinear(H, g).forEach((step, a) => { beta[a] += step; });
  }
  return { beta: beta.map((v) => rnd(v, 4)), baseRate: rnd(baseRate, 3), predict: (p) => 1 / (1 + Math.exp(-clamp(feat(p).reduce((s, v, j) => s + v * beta[j], 0), -20, 20))) };
}

function crossValidateLaunchOdds(oddsUniverse, asOfMs, cfg) {
  const labels = [], probs = [];
  for (let f = 0; f < 5; f++) {
    const m = fitLaunchOddsModel(oddsUniverse.filter((p) => foldOf(p.slug, 5) !== f), asOfMs, cfg);
    oddsUniverse.filter((p) => foldOf(p.slug, 5) === f).forEach((p) => { labels.push(hasRecordedToken(p) ? 1 : 0); probs.push(m.predict(p)); });
  }
  const brier = mean(labels.map((y, i) => (y - probs[i]) ** 2)), pBar = mean(labels), nullB = pBar * (1 - pBar);
  return { n: oddsUniverse.length, roc_auc: rnd(computeAuc(labels, probs), 3), brier: rnd(brier, 3), null_brier: rnd(nullB, 3), brier_skill_pct: rnd(100 * (1 - brier / nullB), 1) };
}

/** Select 5 closest live-token peer comps from snapshot by category, sector and log-TVL proximity. */
function selectLivePeerComps(p, liveValued) {
  const sec = sectorOf(p.category), lt = Math.log(p.tvl_usd);
  return liveValued
    .map((c) => ({ c, s: (c.category === p.category ? 0 : 4) + (sectorOf(c.category) === sec ? 0 : 2) + Math.abs(Math.log(c.tvl_usd) - lt) }))
    .sort((a, b) => a.s - b.s || cmp(a.c.slug, b.c.slug)).slice(0, 5)
    .map(({ c }) => ({ slug: c.slug, name: c.name, symbol: c.symbol || '-', category: c.category || 'Other', tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd, ratio: rnd(c.mcap_usd / c.tvl_usd, 3) }));
}

function pickOptimalChain(chains) {
  let best = chains[0] || 'Ethereum', bestSum = Infinity;
  for (const ch of chains) {
    const c = chainFeeProfile(ch), tot = c[0] + c[1] * 12 + c[2] + c[3];
    if (tot < bestSum || (tot === bestSum && cmp(ch, best) < 0)) { bestSum = tot; best = ch; }
  }
  const c = chainFeeProfile(best);
  return { chain: best, setupGas: c[0], weeklyGas: c[1], bridge: c[2], exitGas: c[3] };
}

function categoryPlaybook(cat) {
  const c = cat || '';
  if (/Dex/i.test(c)) return ['seed a tight-range LP (70%) and run weekly spot swaps (30%) across 2+ pools', 18, 8, 'withdraw LP if 7d TVL drops >20% or fee APR falls <2%'];
  if (/Derivatives|Options|Interest Rate/i.test(c)) return ['post maker limits and hold <=2x delta-neutral OI with weekly fills', 25, 15, 'close OI if funding flips >15 bps/8h adverse or TVL falls >25%'];
  if (/Prediction/i.test(c)) return ['quote two-sided midpoint limits across 4+ liquid markets for maker volume', 20, 15, 'pull resting quotes 24h pre-resolution or if 7d TVL drops >20%'];
  if (/Lending|CDP|Collateral/i.test(c)) return ['supply 60/40 stable/major collateral and hold 35% LTV borrow for dual points', 16, 6, 'repay borrow and exit if health factor nears 1.4 or TVL drops >20%'];
  if (/Risk Curators|Allocator|Yield|Farm|Liquidity Manager/i.test(c)) return ['deposit in the core liquid vault (<=14d lock) and stake receipt tokens', 14, 5, 'redeem shares if utilization exceeds 95% or 7d TVL drops >18%'];
  if (/Basis Trading|Stablecoin|Dual-Token/i.test(c)) return ['mint the synthetic dollar and stake the savings tranche without leverage', 15, 5, 'exit via DEX or queue if peg slips >40 bps or 7d TVL drops >20%'];
  if (/RWA|CeDeFi|Payments|Card|Insurance/i.test(c)) return ['verify wallet and deposit USDC into the shortest-lag T-bill or credit pool', 22, 5, 'redeem if liquidity buffer drops <10% or 7d TVL falls >15%'];
  if (/Restaking|Staking|BTC|Chain/i.test(c)) return ['delegate across two <5%-fee operators and hold through epoch snapshots', 20, 6, 'unbond if operator uptime drops <99% or 7d TVL falls >20%'];
  return ['split principal 70/30 between core passive deposit and weekly on-chain actions', 16, 7, 'unwind if 7d TVL drops >20% or audit status degrades'];
}

/** Concrete, costed, time-budgeted farm plan + opportunity-aware FARM / WATCH / SKIP verdict. */
function buildFarmPlan(p, impliedUsd, pToken, ageDays, sisterNote, cfg) {
  const opt = pickOptimalChain(p.chains), [action, setupMin, wkMin, exitRule] = categoryPlaybook(p.category);
  const w = cfg.horizonWeeks, cap = cfg.refCapitalUsd, capS = fmtUsdShort(cap);
  const totalCost = rnd(opt.bridge + opt.setupGas + opt.weeklyGas * w + opt.exitGas, 2);
  const totalHours = rnd((setupMin + wkMin * w + 10) / 60, 2);
  const share = cap / (p.tvl_usd + cap), shareBps = share * 1e4;
  const grossPayout = impliedUsd * cfg.airdropPct * share, evPayout = grossPayout * pToken;
  const netEv = rnd(evPayout - totalCost, 2), roiX = totalCost > 0 ? rnd(evPayout / totalCost, 2) : 0;
  const usdPerHr = totalHours > 0 ? rnd(netEv / totalHours, 1) : 0;

  let verdict = 'SKIP';
  if (netEv >= 35 && roiX >= 3.5 && pToken >= .4 && usdPerHr >= 15) verdict = 'FARM';
  else if ((netEv >= 5 && pToken >= .25) || (netEv >= 15 && pToken >= .2)) verdict = 'WATCH';

  const routeTag = p.chains.length > 1 ? `${opt.chain} · cheapest of ${p.chains.length} chains` : opt.chain;
  const ch7 = p.change_7d === null ? 'unreported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`;
  const ageStr = ageDays === null ? 'unreported age (median imputed)' : `${Math.round(ageDays)}d tracked`;
  let sig = p.change_7d !== null && p.change_7d <= -10
    ? `7d TVL fell ${ch7} (${ageStr}); stage entry in two 50% tranches over 2w until outflows stabilize.`
    : p.change_7d !== null && p.change_7d >= 15
      ? `7d TVL surged ${ch7} (${ageStr}); cap initial size at 50% against mercenary dilution.`
      : `7d TVL is ${ch7} (${ageStr}); steady liquidity supports single-tranche deployment.`;
  if (sisterNote) sig += ` Note: DefiLlama records a token on related slug ${sisterNote}; verify distinct tokenomics.`;

  const bpsS = shareBps < .1 ? shareBps.toFixed(3) : shareBps.toFixed(2);
  const farm_steps = [
    `1. Route & Gas [${routeTag}]: Bridge ${capS} to ${opt.chain} ($${opt.bridge.toFixed(2)} bridge + $${opt.setupGas.toFixed(2)} setup gas; ${setupMin} min).`,
    `2. Core ${p.category || 'DeFi'} Position: On ${p.name}, ${action} with ${capS} principal.`,
    `3. Weekly Cadence (${w}w): Spend ${wkMin} min/wk claiming points at ~$${opt.weeklyGas.toFixed(2)}/wk gas ($${(opt.weeklyGas * w).toFixed(2)}; ${totalHours.toFixed(1)}h total).`,
    `4. Dilution & EV: ${capS} is ${bpsS} bps of ${fmtUsdShort(p.tvl_usd)} TVL; ${(cfg.airdropPct * 100).toFixed(1)}% pool on ${fmtUsdShort(impliedUsd)} x ${Math.round(pToken * 100)}% odds = $${evPayout.toFixed(2)} EV vs $${totalCost.toFixed(2)} fees (Net ${netEv >= 0 ? '+' : '-'}$${Math.abs(netEv).toFixed(2)}, $${usdPerHr.toFixed(0)}/hr).`,
    `5. Signal Check: ${sig}`,
    `6. Exit & Verdict [${verdict}]: ${exitRule}; reserve $${opt.exitGas.toFixed(2)} exit gas and 10 min unwind.`,
  ];
  return { verdict, optimal_chain: opt.chain, total_cost_usd: totalCost, total_hours: totalHours, usd_per_hr: usdPerHr, share_bps: rnd(shareBps, 4), gross_payout_usd: rnd(grossPayout, 2), ev_payout_usd: rnd(evPayout, 2), net_ev_usd: netEv, roi_x: roiX, farm_steps };
}

function computeBoardChecksum(rows) {
  let acc = 'veripulse-v1';
  for (let i = 0; i < rows.length; i++) acc += '|' + rows[i].rank + ':' + rows[i].slug + ':' + rows[i].implied_value_usd;
  return fnv1a(acc).toString(16).padStart(8, '0');
}

/** Execute complete end-to-end deterministic radar pipeline on a sealed snapshot. */
function runPipeline(snapshot, overrides) {
  const cfg = Object.assign({}, DEFAULT_CFG, overrides || {}), asOfMs = Date.parse(snapshot.as_of + 'T00:00:00Z');
  const part = partitionUniverse(snapshot);
  const valModel = fitValuationModel(part.liveValued, asOfMs, cfg), cvMetrics = crossValidateValuation(part.liveValued, asOfMs, cfg);
  const wfMetrics = walkForwardValuation(part.liveValued, asOfMs, cfg);
  const oddsModel = fitLaunchOddsModel(part.oddsUniverse, asOfMs, cfg), oddsMetrics = crossValidateLaunchOdds(part.oddsUniverse, asOfMs, cfg);
  const tvlMult = cfg.stressMode === 'tvl_drawdown_50' ? .5 : 1, valMult = cfg.stressMode === 'bear_multiple_60' ? .6 : 1;

  const scored = part.ranked.map((it) => {
    const p = it.protocol, age = ageDaysOf(p, asOfMs), ex = valModel.explain(p, tvlMult);
    const raw = Math.exp(ex.totalLog) * valMult, imp = Math.max(1000, Math.round(raw));
    const base = cfg.stressMode === 'base' ? Math.exp(ex.totalLog) : Math.exp(valModel.predictLog(p, 1));
    const pTok = rnd(oddsModel.predict(p), 4);
    return Object.assign({
      slug: p.slug, name: p.name, category: p.category || 'Other', sector: sectorOf(p.category), chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, age_days: age === null ? null : Math.round(age),
      tier: it.tier, in_watchlist: it.in_watchlist, sister_note: it.sister_note, implied_value_usd: imp,
      low_usd: Math.max(1000, Math.round(raw * Math.exp(-cvMetrics.q80_log))), high_usd: Math.round(raw * Math.exp(cvMetrics.q80_log)),
      implied_multiple: rnd(imp / p.tvl_usd, 3), p_token: pTok, ev_usd: Math.max(1, Math.round(imp * pTok)),
      stress_tvl50_usd: Math.max(1000, Math.round(Math.exp(valModel.predictLog(p, .5)))), stress_bear60_usd: Math.max(1000, Math.round(base * .6)),
      waterfall: ex.parts, peer_comps: selectLivePeerComps(p, part.liveValued),
    }, buildFarmPlan(p, imp, pTok, age, it.sister_note, cfg));
  });
  scored.sort((a, b) => (b.implied_value_usd - a.implied_value_usd) || (b.tvl_usd - a.tvl_usd) || cmp(a.slug, b.slug));
  scored.forEach((r, i) => { r.rank = i + 1; });

  const live_comps = part.liveValued.map((p) => ({
    slug: p.slug, name: p.name, symbol: p.symbol || '-', category: p.category || 'Other', sector: sectorOf(p.category),
    tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, mcap_tvl: rnd(p.mcap_usd / p.tvl_usd, 3), model_pred_usd: Math.round(Math.exp(valModel.predictLog(p, 1))),
  })).sort((a, b) => (b.mcap_usd - a.mcap_usd) || cmp(a.slug, b.slug));
  const verdict_counts = { FARM: 0, WATCH: 0, SKIP: 0 };
  scored.forEach((r) => { verdict_counts[r.verdict]++; });
  return {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, config: cfg, checksum: computeBoardChecksum(scored), ledger: part.ledger, verdict_counts,
    metrics: { valuation: cvMetrics, walk_forward: wfMetrics, launch_odds: oddsMetrics, beta: valModel.beta, odds_beta: oddsModel.beta, odds_base_rate: oddsModel.baseRate, sector_effects: Object.fromEntries(Object.entries(valModel.secEff).map(([k, v]) => [k, rnd(v, 3)])) },
    rows: scored, live_comps, excluded_sample: part.excluded.sort((a, b) => b.tvl_usd - a.tvl_usd || cmp(a.slug, b.slug)).slice(0, 24),
  };
}

root.VeriPulseModel = {
  DEFAULT_CFG, partitionUniverse, fitValuationModel, crossValidateValuation, walkForwardValuation,
  fitLaunchOddsModel, crossValidateLaunchOdds, selectLivePeerComps, buildFarmPlan,
  computeBoardChecksum, runPipeline, fmtUsdShort, sectorOf,
};
})(typeof globalThis !== 'undefined' ? globalThis : window);
