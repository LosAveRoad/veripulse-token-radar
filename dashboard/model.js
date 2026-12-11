/* VeriPulse Token Launch Radar v2 — Shared Valuation, Propensity & Adaptive Farm Engine
 * Runs identically in Node 22 (main.ts) and browser. Deterministic, zero network.
 */
(function (root) {
'use strict';

const DEFAULT_CFG={huberDelta:1.25,ridgeLambda:6,tauSector:4,tauCategory:6,tauChain:6,oddsL2:6,oddsCatTau:4,refCapitalUsd:1e4,airdropPct:.075,stressMode:'base'};
const EXCL_CATS=new Set(['Bridge','Canonical Bridge','Cross Chain Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX']);
const EXCH_RE=/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i,VER_RE=/\s+(v\d+(?:\.\d+)?|\d+\.\d+)$/i,WRAP_RE=/\b(wrapped|staked|staking)\b/i;

function chainFeeProfile(ch){
  if(ch==='Ethereum')return[12,4.5,9,9];if(ch==='Bitcoin')return[10,3.5,14,10];if(ch==='Tron')return[1.8,.8,2,1.5];
  if(/^(Solana|Sui|Aptos|Flare|Stellar|Algorand|Ripple|Noble)$/i.test(ch))return[.12,.04,1.6,.12];
  if(/^(Base|Arbitrum|Optimism|Hyperliquid L1|Monad|Polygon|Binance|Ink|Plasma|Mantle|Berachain|Arc|Plume Mainnet)$/i.test(ch))return[.38,.15,2,.35];
  return[.7,.25,2.8,.65];
}

const cmp=(a,b)=>(a<b?-1:a>b?1:0),clamp=(v,lo,hi)=>(v<lo?lo:v>hi?hi:v),rnd=(x,d)=>Math.round(x*10**d)/10**d,mean=(a)=>a.reduce((s,v)=>s+v,0)/a.length;
function fnv1a(s){let h=2166136261>>>0;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}return h>>>0;}
const foldOf=(k,n)=>fnv1a(k)%n;
function median(arr){if(!arr.length)return 0;const a=arr.slice().sort((x,y)=>x-y),m=a.length>>1;return a.length%2?a[m]:.5*(a[m-1]+a[m]);}
function fmtUsdShort(v){const a=Math.abs(v),s=v<0?'-':'';return a>=1e9?`${s}$${(a/1e9).toFixed(2)}B`:a>=1e8?`${s}$${Math.round(a/1e6)}M`:a>=1e6?`${s}$${(a/1e6).toFixed(1)}M`:a>=1e4?`${s}$${Math.round(a/1e3)}K`:a>=1e3?`${s}$${(a/1e3).toFixed(1)}K`:`${s}$${Math.round(a)}`;}
function sectorOf(c){if(!c)return'Other';if(/Dex|Derivatives|Options|Prediction|Basis|Perp|OTC|Launchpad|NFT/i.test(c))return'Trading & Markets';if(/Lending|CDP|Collateral|RWA|Stablecoin|Payments|Insurance|Card/i.test(c))return'Credit & RWA';if(/Yield|Curator|Allocator|Liquidity|Farm|Staking Pool|Indexes|Governance|DOR/i.test(c))return'Yield & Vaults';return/Bridge|Staking|Restaking|Chain|Privacy|AI|Locker|BTC/i.test(c)?'Infra & Staking':'Other';}
function ageDaysOf(p,asOfMs){if(!p.listed_at)return null;const ms=Date.parse(p.listed_at+'T00:00:00Z');return Number.isFinite(ms)?Math.max(1,(asOfMs-ms)/864e5):null;}
const hasRecordedToken=(p)=>p.gecko_id!==null||p.symbol!==null||(p.mcap_usd!==null&&p.mcap_usd>0);
function solveLinear(A,b){const n=b.length,M=A.map((r,i)=>r.concat([b[i]]));for(let i=0;i<n;i++){let piv=i;for(let r=i+1;r<n;r++)if(Math.abs(M[r][i])>Math.abs(M[piv][i]))piv=r;[M[i],M[piv]]=[M[piv],M[i]];const d=Math.abs(M[i][i])>1e-12?M[i][i]:1e-12;for(let c=i;c<=n;c++)M[i][c]/=d;for(let r=0;r<n;r++)if(r!==i){const f=M[r][i];for(let c=i;c<=n;c++)M[r][c]-=f*M[i][c];}}return M.map((r)=>r[n]);}
function spearman(xs,ys){const rk=(a)=>{const idx=a.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]),r=new Array(a.length);idx.forEach((p,i)=>{r[p[1]]=i+1;});return r;};const rx=rk(xs),ry=rk(ys),n=rx.length,m=(n+1)/2;let num=0,d1=0,d2=0;for(let i=0;i<n;i++){num+=(rx[i]-m)*(ry[i]-m);d1+=(rx[i]-m)**2;d2+=(ry[i]-m)**2;}return d1>0&&d2>0?num/Math.sqrt(d1*d2):0;}
function computeAuc(labels,probs){let pos=0,neg=0,wins=0;for(let i=0;i<labels.length;i++)if(labels[i]===1){pos++;for(let j=0;j<labels.length;j++)if(labels[j]===0)wins+=probs[i]>probs[j]?1:probs[i]===probs[j]?.5:0;}else neg++;return pos>0&&neg>0?wins/(pos*neg):.5;}

/** Account for 100% of snapshot protocols in mutually exclusive buckets. */
function partitionUniverse(snap){
  const wl=new Set(snap.watchlist||[]),fl=snap.floor_usd||5e7,lv=[],lu=[],roots=new Map(),rc={},rk=[],ex=[];
  for(const p of snap.protocols){
    const r=p.slug.split('-')[0];if(r.length>=4)rc[r]=(rc[r]||0)+1;
    if(!hasRecordedToken(p))continue;
    (p.mcap_usd!==null&&p.mcap_usd>0?lv:lu).push(p);
    if(r.length>=4&&!roots.has(r))roots.set(r,p.slug);
  }
  const L={total:snap.protocols.length,live_valued:lv.length,live_unpriced:lu.length,live_total:lv.length+lu.length,ranked_watchlist:0,ranked_above_floor:0,ranked_early:0,ranked_total:0,excluded_infra_category:0,excluded_exchange_brand:0,excluded_versioned:0,excluded_wrapped_staked:0,excluded_sister_token:0,excluded_total:0};
  const drop=(p,k,reason)=>{L[k]++;ex.push({slug:p.slug,name:p.name,category:p.category,tvl_usd:p.tvl_usd,reason});};
  for(const p of snap.protocols){
    if(hasRecordedToken(p))continue;
    const t=p.slug.split('-')[0],sis=t.length>=4&&roots.has(t)&&p.slug!==t?roots.get(t):null;
    if(wl.has(p.slug)){L.ranked_watchlist++;rk.push({protocol:p,tier:'watchlist',in_watchlist:true,sister_note:sis});}
    else if(EXCL_CATS.has(p.category))drop(p,'excluded_infra_category','Infra/wrapper category');
    else if(EXCH_RE.test(p.name))drop(p,'excluded_exchange_brand','Exchange product');
    else if(VER_RE.test(p.name))drop(p,'excluded_versioned','Versioned slice');
    else if(WRAP_RE.test(p.name))drop(p,'excluded_wrapped_staked','Wrapped/staked asset');
    else if(sis)drop(p,'excluded_sister_token',`Sister token (${sis})`);
    else{const tier=p.tvl_usd>=fl?'above_floor':'early';L[tier==='above_floor'?'ranked_above_floor':'ranked_early']++;rk.push({protocol:p,tier,in_watchlist:false,sister_note:null});}
  }
  L.ranked_total=rk.length;L.excluded_total=ex.length;
  const oddsUniverse=snap.protocols.filter((p)=>!EXCL_CATS.has(p.category)&&!EXCH_RE.test(p.name)&&!VER_RE.test(p.name)&&!WRAP_RE.test(p.name));
  return{liveValued:lv,liveUnpriced:lu,ranked:rk,excluded:ex,oddsUniverse,ledger:L,rootCounts:rc};
}

/** 3-Level Hierarchical Huber IRLS Ridge + Sector/Category/Chain Empirical Bayes + Non-Negative Growth Guard. */
function fitValuationModel(tr,asOfMs,cfg){
  const mTvl=mean(tr.map((p)=>Math.log(p.tvl_usd))),mAge=mean(tr.map((p)=>Math.log(1+(ageDaysOf(p,asOfMs)||1800)))),mCh=mean(tr.map((p)=>Math.log(1+p.chains.length)));
  const feat=(p,m)=>[1,Math.log(Math.max(1,p.tvl_usd*(m||1)))-mTvl,clamp(p.change_7d===null?0:p.change_7d,-35,50)/100,Math.log(1+(ageDaysOf(p,asOfMs)||1800))-mAge,Math.log(1+p.chains.length)-mCh];
  const X=tr.map((p)=>feat(p,1)),y=tr.map((p)=>Math.log(p.mcap_usd)),d=5;
  let w=new Array(tr.length).fill(1),beta=new Array(d).fill(0);
  for(let it=0;it<18;it++){
    const A=Array.from({length:d},()=>new Array(d).fill(0)),g=new Array(d).fill(0);
    for(let i=0;i<tr.length;i++)for(let a=0;a<d;a++){g[a]+=w[i]*X[i][a]*y[i];for(let b=0;b<d;b++)A[a][b]+=w[i]*X[i][a]*X[i][b];}
    for(let a=1;a<d;a++)A[a][a]+=cfg.ridgeLambda;
    beta=solveLinear(A,g);
    const res=y.map((yi,i)=>yi-X[i].reduce((s,v,j)=>s+v*beta[j],0)),th=cfg.huberDelta*(median(res.map(Math.abs))*1.4826||1);
    w=res.map((r)=>(Math.abs(r)<=th?1:th/Math.abs(r)));
  }
  beta[2]=Math.max(.08,beta[2]);// Economic monotonicity guard: 7d growth never carries negative slope
  const baseP=X.map((xi)=>xi.reduce((s,v,j)=>s+v*beta[j],0));
  const eb=(keys,res,cap,tau)=>{const n={},dn={},e={};keys.forEach((k,i)=>{n[k]=(n[k]||0)+w[i]*clamp(res[i],-cap,cap);dn[k]=(dn[k]||0)+w[i];});Object.keys(n).forEach((k)=>{e[k]=n[k]/(dn[k]+tau);});return e;};
  const secEff=eb(tr.map((p)=>sectorOf(p.category)),y.map((yi,i)=>yi-baseP[i]),3,cfg.tauSector);
  const catEff=eb(tr.map((p)=>p.category||'Other'),y.map((yi,i)=>yi-baseP[i]-(secEff[sectorOf(tr[i].category)]||0)),2.5,cfg.tauCategory);
  const cN={},cD={},chEff={};
  tr.forEach((p,i)=>{const r=clamp(y[i]-baseP[i]-(secEff[sectorOf(p.category)]||0)-(catEff[p.category||'Other']||0),-2.5,2.5);p.chains.forEach((ch)=>{cN[ch]=(cN[ch]||0)+(w[i]*r)/p.chains.length;cD[ch]=(cD[ch]||0)+w[i]/p.chains.length;});});
  Object.keys(cN).forEach((ch)=>{chEff[ch]=cN[ch]/(cD[ch]+cfg.tauChain);});
  // Sector heteroskedasticity scale s(sector) shrunk toward global MAD
  const rawRes=tr.map((p,i)=>Math.abs(y[i]-(baseP[i]+(secEff[sectorOf(p.category)]||0)+(catEff[p.category||'Other']||0)+mean(p.chains.map((ch)=>chEff[ch]||0)))));
  const gMad=Math.max(.4,median(rawRes)),sRes={},secScale={};
  tr.forEach((p,i)=>(sRes[sectorOf(p.category)]||(sRes[sectorOf(p.category)]=[])).push(rawRes[i]));
  Object.keys(sRes).forEach((s)=>{const a=sRes[s];secScale[s]=(a.length*median(a)+6*gMad)/(a.length+6)/gMad;});
  function explain(p,m){
    const x=feat(p,m||1),tL=x[1]*beta[1],mL=x[2]*beta[2],aL=x[3]*beta[3],cL=x[4]*beta[4];
    const sL=secEff[sectorOf(p.category)]||0,kL=catEff[p.category||'Other']||0,eL=mean(p.chains.map((ch)=>chEff[ch]||0)),e=(v)=>rnd(Math.exp(v),3);
    return{totalLog:beta[0]+tL+mL+aL+cL+sL+kL+eL,scale:secScale[sectorOf(p.category)]||1,parts:{base_usd:Math.round(Math.exp(beta[0])),tvl_mult:e(tL),mom_mult:e(mL),age_mult:e(aL),chain_mult:e(cL),sector_mult:e(sL),cat_mult:e(kL),eco_mult:e(eL),tvl_log:rnd(tL,3),mom_log:rnd(mL,3),age_log:rnd(aL,3),chain_log:rnd(cL,3),sector_log:rnd(sL,3),cat_log:rnd(kL,3),eco_log:rnd(eL,3)}};
  }
  return{beta:beta.map((v)=>rnd(v,4)),secEff,catEff,chEff,secScale,explain,predictLog:(p,m)=>explain(p,m).totalLog};
}

/** 5-Fold CV + Nested Inner-OOF Heteroskedastic Dual Conformal Calibration (50% Core & 80% Outer). */
function crossValidateValuation(lv,asOfMs,cfg){
  const errs=[],nErrs=[],yT=[],yP=[],bG=[],bC=[],bCP=[];let h50=0,h80=0;
  for(let f=0;f<5;f++){
    const tr=lv.filter((p)=>foldOf(p.slug,5)!==f),te=lv.filter((p)=>foldOf(p.slug,5)===f),m=fitValuationModel(tr,asOfMs,cfg),inN=[];
    for(let g=0;g<4;g++){
      const im=fitValuationModel(tr.filter((p)=>foldOf(p.slug+'#in',4)!==g),asOfMs,cfg);
      tr.filter((p)=>foldOf(p.slug+'#in',4)===g).forEach((p)=>{const ex=im.explain(p,1);inN.push(Math.abs(Math.log(p.mcap_usd)-ex.totalLog)/ex.scale);});
    }
    inN.sort((a,b)=>a-b);
    const q50=inN[Math.min(inN.length-1,Math.ceil(.5*(inN.length+1))-1)],q80=inN[Math.min(inN.length-1,Math.ceil(.8*(inN.length+1))-1)];
    const medG=median(tr.map((p)=>Math.log(p.mcap_usd/p.tvl_usd))),byC={};
    tr.forEach((p)=>(byC[p.category]||(byC[p.category]=[])).push(Math.log(p.mcap_usd/p.tvl_usd)));
    for(const p of te){
      const yt=Math.log(p.mcap_usd),ex=m.explain(p,1),ae=Math.abs(yt-ex.totalLog),ne=ae/ex.scale;
      errs.push(ae);nErrs.push(ne);yT.push(yt);yP.push(ex.totalLog);
      if(ne<=q50)h50++;if(ne<=q80)h80++;
      bG.push(Math.abs(yt-(Math.log(p.tvl_usd)+medG)));
      const bc=Math.log(p.tvl_usd)+(byC[p.category]?median(byC[p.category]):medG);
      bC.push(Math.abs(yt-bc));bCP.push(bc);
    }
  }
  const my=mean(yT),ssT=yT.reduce((a,v)=>a+(v-my)**2,0),sN=nErrs.slice().sort((a,b)=>a-b);
  return{n:lv.length,cv_med_mult_err:rnd(Math.exp(median(errs)),2),cv_r2:rnd(1-yT.reduce((a,v,i)=>a+(v-yP[i])**2,0)/ssT,3),cv_spearman:rnd(spearman(yT,yP),3),conformal_50_cov_pct:rnd((100*h50)/lv.length,1),conformal_80_cov_pct:rnd((100*h80)/lv.length,1),q50_norm:rnd(sN[Math.min(sN.length-1,Math.ceil(.5*(sN.length+1))-1)],4),q80_norm:rnd(sN[Math.min(sN.length-1,Math.ceil(.8*(sN.length+1))-1)],4),baseline_global_mult_err:rnd(Math.exp(median(bG)),2),baseline_cat_mult_err:rnd(Math.exp(median(bC)),2),baseline_cat_r2:rnd(1-yT.reduce((a,v,i)=>a+(v-bCP[i])**2,0)/ssT,3)};
}

/** Chronological expanding walk-forward validation over 2025-2026 cohort (including pre-2021 legacy in train). */
function walkForwardValuation(lv,asOfMs,cfg){
  const te=lv.filter((p)=>p.listed_at&&p.listed_at>='2025-01-01').slice().sort((a,b)=>cmp(a.listed_at,b.listed_at)||cmp(a.slug,b.slug));
  const errs=te.map((p)=>Math.abs(Math.log(p.mcap_usd)-fitValuationModel(lv.filter((q)=>!q.listed_at||q.listed_at<p.listed_at),asOfMs,cfg).predictLog(p,1)));
  return{train_n:lv.length-te.length,test_n:te.length,cutoff_date:'2025-01-01',wf_med_mult_err:rnd(Math.exp(median(errs)),2)};
}

/** Rich L2-Regularized Logistic Regression for Token-Presence Propensity P(token). */
function fitLaunchOddsModel(tr,asOfMs,rc,cfg){
  const baseP=clamp(mean(tr.map((p)=>(hasRecordedToken(p)?1:0))),.05,.95),baseL=Math.log(baseP/(1-baseP));
  const enc=(en,tau)=>{const s={},o={};en.forEach(([k,pos])=>{const x=s[k]||(s[k]={n:0,p:0});x.n++;if(pos)x.p++;});Object.keys(s).forEach((k)=>{const sm=(s[k].p+tau*baseP)/(s[k].n+tau);o[k]=Math.log(sm/(1-sm))-baseL;});return o;};
  const catL=enc(tr.map((p)=>[p.category||'Other',hasRecordedToken(p)]),cfg.oddsCatTau),pChL=enc(tr.map((p)=>[p.chains[0],hasRecordedToken(p)]),5);
  const cP=[],cA={};tr.forEach((p)=>{const pos=hasRecordedToken(p),a=ageDaysOf(p,asOfMs)||1800;p.chains.forEach((c)=>{cP.push([c,pos]);(cA[c]||(cA[c]=[])).push(a);});});
  const chL=enc(cP,5),cM={};Object.keys(cA).forEach((c)=>{cM[c]=Math.log(1+median(cA[c]));});
  const mTvl=mean(tr.map((p)=>Math.log(p.tvl_usd))),mAge=mean(tr.map((p)=>Math.log(1+(ageDaysOf(p,asOfMs)||1800))));
  const feat=(p)=>{
    const a=ageDaysOf(p,asOfMs),cv=p.chains.map((c)=>chL[c]||0);
    return[1,Math.log(p.tvl_usd)-mTvl,clamp(p.change_7d===null?0:p.change_7d,-45,80)/100,(p.change_7d||0)<-5?1:0,Math.log(1+(a||1800))-mAge,a===null?1:0,a!==null&&a<270?1:0,a===null||a>730?1:0,Math.log(1+p.chains.length),catL[p.category||'Other']||0,mean(cv),Math.max(...cv),pChL[p.chains[0]]||0,mean(p.chains.map((c)=>cM[c]||6))-6,/(curator|capital|labs|vault|partners|ventures|finance)/i.test(p.name)?1:0,/(swap|dex|fi|dao|protocol|lend|network)/i.test(p.name)?1:0,(rc[p.slug.split('-')[0]]||0)>1?1:0];
  };
  const X=tr.map(feat),y=tr.map((p)=>(hasRecordedToken(p)?1:0)),d=X[0].length;let beta=new Array(d).fill(0);
  for(let it=0;it<14;it++){
    const H=Array.from({length:d},()=>new Array(d).fill(0)),g=new Array(d).fill(0);
    for(let i=0;i<tr.length;i++){
      const pr=1/(1+Math.exp(-clamp(X[i].reduce((s,v,j)=>s+v*beta[j],0),-20,20))),wi=Math.max(1e-6,pr*(1-pr)),df=y[i]-pr;
      for(let a=0;a<d;a++){g[a]+=X[i][a]*df;for(let b=a;b<d;b++)H[a][b]+=wi*X[i][a]*X[i][b];}
    }
    for(let a=0;a<d;a++)for(let b=0;b<a;b++)H[a][b]=H[b][a];
    for(let a=1;a<d;a++){g[a]-=cfg.oddsL2*beta[a];H[a][a]+=cfg.oddsL2;}
    solveLinear(H,g).forEach((s,a)=>{beta[a]+=s;});
  }
  return{baseRate:rnd(baseP,3),predict:(p)=>1/(1+Math.exp(-clamp(feat(p).reduce((s,v,j)=>s+v*beta[j],0),-20,20)))};
}

function crossValidateLaunchOdds(ou,asOfMs,rc,cfg){
  const lb=[],pr=[];
  for(let f=0;f<5;f++){
    const m=fitLaunchOddsModel(ou.filter((p)=>foldOf(p.slug,5)!==f),asOfMs,rc,cfg);
    ou.filter((p)=>foldOf(p.slug,5)===f).forEach((p)=>{lb.push(hasRecordedToken(p)?1:0);pr.push(m.predict(p));});
  }
  const b=mean(lb.map((y,i)=>(y-pr[i])**2)),pb=mean(lb),nb=pb*(1-pb);
  return{n:ou.length,roc_auc:rnd(computeAuc(lb,pr),3),brier:rnd(b,3),null_brier:rnd(nb,3),brier_skill_pct:rnd(100*(1-b/nb),1)};
}

/** Select 5 closest live-token peer comps from snapshot by category, sector and log-TVL proximity. */
function selectLivePeerComps(p, liveValued) {
  const sec = sectorOf(p.category), lt = Math.log(p.tvl_usd);
  return liveValued.map((c) => ({ c, s: (c.category === p.category ? 0 : 4) + (sectorOf(c.category) === sec ? 0 : 2) + Math.abs(Math.log(c.tvl_usd) - lt) }))
    .sort((a, b) => a.s - b.s || cmp(a.c.slug, b.c.slug)).slice(0, 5)
    .map(({ c }) => ({ slug: c.slug, name: c.name, symbol: c.symbol || '-', category: c.category || 'Other', tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd, ratio: rnd(c.mcap_usd / c.tvl_usd, 3) }));
}

function analyzeChainRouting(chains, weeks) {
  const rated = chains.map((ch) => { const c = chainFeeProfile(ch); return { ch, c, tot: rnd(c[0] + c[1] * weeks + c[2] + c[3], 2) }; })
    .sort((a, b) => a.tot - b.tot || cmp(a.ch, b.ch));
  const best = rated[0], worst = rated[rated.length - 1];
  return { chain: best.ch, setupGas: best.c[0], weeklyGas: best.c[1], bridge: best.c[2], exitGas: best.c[3], totalCost: best.tot, worstChain: worst.ch, worstCost: worst.tot, gasSaved: rnd(worst.tot - best.tot, 2) };
}

function categoryTactic(cat, tvlUsd) {
  const c = cat || '', mega = tvlUsd >= 2.5e8, micro = tvlUsd < 2.5e7;
  if (/Dex/i.test(c)) return [micro ? 'cap LP at <=0.10% of pool TVL and run weekly organic spot swaps across 2+ pairs' : 'seed a tight-range stable/major LP (70%) with weekly spot swaps (30%) across 2+ pools', 18, 8, 'withdraw LP if fee APR falls <2%'];
  if (/Derivatives|Options|Interest Rate/i.test(c)) return ['post two-sided maker limits and hold <=2x delta-neutral OI with weekly taker fills', 25, 14, 'close OI if funding flips >15 bps/8h adverse'];
  if (/Prediction/i.test(c)) return ['quote two-sided midpoint limits across 4+ liquid markets to build resolved maker volume', 20, 14, 'cancel resting quotes 24h pre-resolution'];
  if (/Lending|CDP|Collateral/i.test(c)) return [mega ? 'prioritize incentivized isolated lending markets at 35% LTV rather than diluted core pools' : 'supply 60/40 stable/major collateral and hold 35% LTV borrow for dual-side points', 16, 6, 'repay borrow if health factor nears 1.4'];
  if (/Risk Curators|Allocator|Yield|Farm|Liquidity Manager/i.test(c)) return [mega ? 'target newly launched curator vaults (<$50M sub-pool) with <=14d lockup to reduce dilution' : 'deposit in the core liquid vault (<=14d lockup) and stake receipt tokens', 14, 5, 'redeem if vault utilization exceeds 95%'];
  if (/Basis Trading|Stablecoin|Dual-Token/i.test(c)) return ['mint the synthetic dollar and stake the yield-bearing tranche without recursive leverage', 15, 5, 'peg slips >40 bps (redeem via DEX/queue)'];
  if (/RWA|CeDeFi|Payments|Card|Insurance/i.test(c)) return ['verify tier-1 wallet and deposit USDC into the shortest-redemption T-bill or credit pool', 22, 5, 'redeem if liquidity buffer drops <10%'];
  if (/Restaking|Staking|BTC|Chain/i.test(c)) return ['delegate across two <5%-fee operators and hold across consecutive epoch checkpoints', 20, 6, 'unbond if operator uptime falls <99%'];
  return ['split principal 70/30 between core passive TVL deposit and weekly protocol transactions', 16, 7, 'unwind if audit or governance status degrades'];
}

/** Protocol-adaptive, costed, time-budgeted farm plan with multi-capital sensitivity & exact TVL stop-loss. */
function buildFarmPlan(p,imp,pTok,age,sis,cfg){
  const wk=age===null?10:age<120?14:age<=540?10:8,rt=analyzeChainRouting(p.chains,wk),[act,sMin,wMin,cEx]=categoryTactic(p.category,p.tvl_usd);
  const cap=cfg.refCapitalUsd,capS=fmtUsdShort(cap),cost=rt.totalCost,hrs=rnd((sMin+wMin*wk+10)/60,2);
  const econAt=(c)=>{const sh=c/(p.tvl_usd+c),ev=imp*cfg.airdropPct*sh*pTok,n=rnd(ev-cost,2);return{cap:c,ev:rnd(ev,2),net:n,hr:rnd(n/Math.max(.2,hrs),1)};};
  const ref=econAt(cap),sh=cap/(p.tvl_usd+cap),bps=sh*1e4,gross=imp*cfg.airdropPct*sh,roi=cost>0?rnd(ref.ev/cost,2):0;
  const be=Math.round((2*cost*p.tvl_usd)/Math.max(1e-9,imp*cfg.airdropPct*pTok-2*cost)),stopTvl=Math.round(p.tvl_usd*.8);
  let verdict='SKIP';
  if(ref.net>=35&&roi>=3.5&&pTok>=.4&&ref.hr>=15)verdict='FARM';
  else if((ref.net>=5&&pTok>=.25)||(ref.net>=15&&pTok>=.2))verdict='WATCH';
  const rNote=rt.gasSaved>=1?`${rt.chain} ($${cost.toFixed(2)} vs ${rt.worstChain} $${rt.worstCost.toFixed(2)} — saves $${rt.gasSaved.toFixed(2)})`:`${rt.chain} ($${cost.toFixed(2)} all-in)`;
  const ch7=p.change_7d===null?'unreported':`${p.change_7d>=0?'+':''}${p.change_7d.toFixed(1)}%`,aTag=age===null?'legacy untracked age':`${Math.round(age)}d tracked → ${wk}w horizon`;
  let sig=p.change_7d!==null&&p.change_7d<=-10?`7d TVL fell ${ch7} (${aTag}); stage ${capS} in two 50% tranches over 2w until outflows stabilize.`:p.change_7d!==null&&p.change_7d>=15?`7d TVL surged ${ch7} (${aTag}); cap initial entry at 50% to avoid mercenary points dilution.`:`7d TVL is ${ch7} (${aTag}); steady liquidity supports single-tranche entry.`;
  if(sis)sig+=` Note: DefiLlama records a token on related slug ${sis}; verify distinct tokenomics first.`;
  const bpsS=bps<.1?bps.toFixed(3):bps.toFixed(2);
  const farm_steps=[
    `1. Route & Gas [${rNote}]: Bridge ${capS} to ${rt.chain} ($${rt.bridge.toFixed(2)} bridge + $${rt.setupGas.toFixed(2)} setup gas; ${sMin} min).`,
    `2. Core ${p.category||'DeFi'} Position: On ${p.name} (${fmtUsdShort(p.tvl_usd)} TVL), ${act} with ${capS}.`,
    `3. Cadence (${wk}w): Spend ${wMin} min/wk refreshing points at ~$${rt.weeklyGas.toFixed(2)}/wk ($${(rt.weeklyGas*wk).toFixed(2)} gas; ${hrs.toFixed(1)}h total).`,
    `4. Dilution & Break-Even: ${capS} is ${bpsS} bps of TVL; ${(cfg.airdropPct*100).toFixed(1)}% pool on ${fmtUsdShort(imp)} x ${Math.round(pTok*100)}% odds = $${ref.ev.toFixed(2)} EV vs $${cost.toFixed(2)} fees (Net ${ref.net>=0?'+':'-'}$${Math.abs(ref.net).toFixed(2)}, $${ref.hr.toFixed(0)}/hr; 2x-fee break-even ${fmtUsdShort(be)}).`,
    `5. Signal & Hygiene: ${sig}`,
    `6. Stop-Loss & Verdict [${verdict}]: Exit if TVL breaks below ${fmtUsdShort(stopTvl)} (-20%) or ${cEx}; reserve $${rt.exitGas.toFixed(2)} exit gas and 10 min.`,
  ];
  return{verdict,optimal_chain:rt.chain,gas_saved_usd:rt.gasSaved,worst_chain:rt.worstChain,horizon_weeks:wk,total_cost_usd:cost,total_hours:hrs,usd_per_hr:ref.hr,share_bps:rnd(bps,4),gross_payout_usd:rnd(gross,2),ev_payout_usd:ref.ev,net_ev_usd:ref.net,roi_x:roi,breakeven_usd:be,stop_tvl_usd:stopTvl,cap_tiers:[econAt(1000),econAt(10000),econAt(50000)],farm_steps};
}

function computeBoardChecksum(rows){let a='veripulse-v2';for(let i=0;i<rows.length;i++)a+=`|${rows[i].rank}:${rows[i].slug}:${rows[i].implied_value_usd}`;return fnv1a(a).toString(16).padStart(8,'0');}

/** Execute complete end-to-end deterministic radar pipeline on a sealed snapshot. */
function runPipeline(snap,overrides){
  const cfg=Object.assign({},DEFAULT_CFG,overrides||{}),asOf=Date.parse(snap.as_of+'T00:00:00Z'),part=partitionUniverse(snap);
  const vm=fitValuationModel(part.liveValued,asOf,cfg),cv=crossValidateValuation(part.liveValued,asOf,cfg),wf=walkForwardValuation(part.liveValued,asOf,cfg);
  const om=fitLaunchOddsModel(part.oddsUniverse,asOf,part.rootCounts,cfg),ocv=crossValidateLaunchOdds(part.oddsUniverse,asOf,part.rootCounts,cfg);
  const tM=cfg.stressMode==='tvl_drawdown_50'?.5:1,vM=cfg.stressMode==='bear_multiple_60'?.6:1;
  const scored=part.ranked.map((it)=>{
    const p=it.protocol,age=ageDaysOf(p,asOf),ex=vm.explain(p,tM),raw=Math.exp(ex.totalLog)*vM,imp=Math.max(1000,Math.round(raw));
    const base=cfg.stressMode==='base'?Math.exp(ex.totalLog):Math.exp(vm.predictLog(p,1)),pTok=rnd(om.predict(p),4),s50=cv.q50_norm*ex.scale,s80=cv.q80_norm*ex.scale;
    return Object.assign({slug:p.slug,name:p.name,category:p.category||'Other',sector:sectorOf(p.category),chains:p.chains,tvl_usd:p.tvl_usd,change_7d:p.change_7d,listed_at:p.listed_at,age_days:age===null?null:Math.round(age),tier:it.tier,in_watchlist:it.in_watchlist,sister_note:it.sister_note,implied_value_usd:imp,q25_usd:Math.max(1000,Math.round(raw*Math.exp(-s50))),q75_usd:Math.round(raw*Math.exp(s50)),low_usd:Math.max(1000,Math.round(raw*Math.exp(-s80))),high_usd:Math.round(raw*Math.exp(s80)),implied_multiple:rnd(imp/p.tvl_usd,3),p_token:pTok,ev_usd:Math.max(1,Math.round(imp*pTok)),stress_tvl50_usd:Math.max(1000,Math.round(Math.exp(vm.predictLog(p,.5)))),stress_bear60_usd:Math.max(1000,Math.round(base*.6)),waterfall:ex.parts,peer_comps:selectLivePeerComps(p,part.liveValued)},buildFarmPlan(p,imp,pTok,age,it.sister_note,cfg));
  });
  scored.sort((a,b)=>(b.implied_value_usd-a.implied_value_usd)||(b.tvl_usd-a.tvl_usd)||cmp(a.slug,b.slug));
  scored.forEach((r,i)=>{r.rank=i+1;});
  const live_comps=part.liveValued.map((p)=>({slug:p.slug,name:p.name,symbol:p.symbol||'-',category:p.category||'Other',sector:sectorOf(p.category),tvl_usd:p.tvl_usd,mcap_usd:p.mcap_usd,mcap_tvl:rnd(p.mcap_usd/p.tvl_usd,3),model_pred_usd:Math.round(Math.exp(vm.predictLog(p,1)))})).sort((a,b)=>(b.mcap_usd-a.mcap_usd)||cmp(a.slug,b.slug));
  const verdict_counts={FARM:0,WATCH:0,SKIP:0};scored.forEach((r)=>{verdict_counts[r.verdict]++;});
  return{as_of:snap.as_of,source:snap.source,floor_usd:snap.floor_usd,config:cfg,checksum:computeBoardChecksum(scored),ledger:part.ledger,verdict_counts,metrics:{valuation:cv,walk_forward:wf,launch_odds:ocv,beta:vm.beta,odds_base_rate:om.baseRate},rows:scored,live_comps,excluded_sample:part.excluded.sort((a,b)=>b.tvl_usd-a.tvl_usd||cmp(a.slug,b.slug)).slice(0,24)};
}

root.VeriPulseModel = {
  DEFAULT_CFG, partitionUniverse, fitValuationModel, crossValidateValuation, walkForwardValuation,
  fitLaunchOddsModel, crossValidateLaunchOdds, selectLivePeerComps, buildFarmPlan,
  computeBoardChecksum, runPipeline, fmtUsdShort, sectorOf,
};
})(typeof globalThis !== 'undefined' ? globalThis : window);
