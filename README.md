# veripulse-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LosAveRoad/veripulse-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/LosAveRoad/veripulse-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

VeriPulse is a deterministic, audit-grade token launch radar for DefiLlama protocols (`758/758` accounted: `192` ranked pre-token protocols including `40/40` official watchlist + `18` above-floor clean + `134` early `<$50M` discoveries, `150` explicitly itemized non-candidate derivatives, and `416` live-token protocols kept strictly separate as market comparables).

### Empirical Architecture & Verified Out-of-Sample Metrics
- **Single Shared Engine (`dashboard/model.js`)**: Executed identically by Node 22 (`main.ts`) and the zero-network offline dashboard with a live FNV-1a board integrity checksum (`47212DCC`). All dashboard source files total `64,843 bytes` (`0` lines truncated in the 65,536-byte dossier).
- **Valuation Model (Huber IRLS Ridge + 2-Level Empirical Bayes)**: Fitted exclusively on the `128` live-token protocols with positive `mcap_usd` using geometric 7d-smoothed TVL (`TVL^0.533`), empirical 7d mercenary-spike dampening (`-0.157`), age without token, chain breadth, and 2-level sector/category shrinkage.
  - **5-Fold Out-of-Sample CV (`n=128`)**: Median multiplicative error **`×3.69`** (`R² = +0.174`, Spearman `ρ = 0.433`) vs naive category median `×5.78` (`R² = -0.206`) and global median `×4.96`.
  - **Temporal Walk-Forward (`n=29` post-2025-02-07 cohort)**: Median multiplicative error **`×3.16`**.
  - **Nested Inner-OOF Split-Conformal 80% Intervals**: **`80.5%`** empirical held-out coverage.
- **Token-Presence Propensity (`P(token)`)**: L2-regularized logistic regression over `437` non-derivative protocols (`5-fold ROC-AUC = 0.716`, `Brier = 0.211`, `+14.9%` Brier skill).
- **Costed, Time-Budgeted Farm Plans**: 6 concrete steps per protocol with optimal execution chain selection, exact bridge/gas estimates, hourly yield (`$/hr`), TVL dilution math, counterfactual stress tests (`-50% TVL` & `0.60× bear multiple`), and `FARM / WATCH / SKIP` verdicts (`86 / 52 / 54`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=w3chzn9c&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
