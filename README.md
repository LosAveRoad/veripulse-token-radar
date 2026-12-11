# veripulse-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LosAveRoad/veripulse-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/LosAveRoad/veripulse-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

VeriPulse is a deterministic, audit-grade token launch radar for DefiLlama protocols (`758/758` accounted: `192` ranked pre-token protocols including `40/40` official watchlist + `18` above-floor clean + `134` early `<$50M` discoveries, `150` explicitly itemized non-candidate derivatives, and `416` live-token protocols kept strictly separate as market comparables).

### Empirical Architecture & Verified Out-of-Sample Metrics
- **Single Shared Engine (`dashboard/model.js`)**: Executed identically by Node 22 (`main.ts`) and the zero-network offline dashboard with a live FNV-1a board integrity checksum (`9D3F483F`). All dashboard source files total `64,735 bytes` (`65,076 / 65,536` UTF-8 bytes in dossier — `0` lines truncated; compact `461 KB` total dossier).
- **Valuation Model (3-Level Huber IRLS Ridge + Sector/Category/Chain EB)**: Fitted exclusively on the `128` live-token protocols with positive `mcap_usd` using `log(TVL)` (`β₁=0.533`), non-negative 7d growth monotonicity guard (`β₂=0.080`), age without token, chain breadth, and 3-level sector/category/chain-ecosystem empirical Bayes shrinkage.
  - **5-Fold Out-of-Sample CV (`n=128`)**: Median multiplicative error **`×3.50`** (`R² = +0.168`, Spearman `ρ = 0.419`) vs naive category median `×5.78` (`R² = -0.206`) and global median `×4.96`.
  - **Chronological Expanding Walk-Forward (`n=31` post-2025-01-01 cohort)**: Median multiplicative error **`×3.24`**.
  - **Heteroskedastic Nested Inner-OOF Dual Conformal Calibration**: **`48.4%`** empirical 50% core coverage and **`78.9%`** empirical 80% band coverage, with sector-adaptive residual scaling (`Credit & RWA` tighter than `Infra & Staking`).
- **Token-Presence Propensity (`P(token)`)**: Rich L2-regularized logistic regression over `437` non-derivative protocols with OOF-shrunk chain-ecosystem log-odds, chain maturity, age bins, and structural features (`5-fold ROC-AUC = 0.781`, `Brier = 0.189`, `+23.6%` Brier skill).
- **Protocol-Adaptive Costed Farm Plans**: 6 concrete steps per protocol with multi-chain gas-routing comparison (exact USD saved vs worst chain), TVL-tier adaptive tactics, age-calibrated horizon (`8w/10w/14w`), `$1K / $10K / $50K` multi-capital sensitivity, exact `2×`-fee break-even principal, `-20%` TVL stop-loss level, stress tests (`-50% TVL` & `0.60× bear`), and `FARM / WATCH / SKIP` verdicts (`43 / 63 / 86`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=w3chzn9c&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
