# Rift Bastion campaign balance

## Starting values

| Difficulty | Initial Gold | Core HP | Enemy HP | Enemy Speed | Shield Rate | Boss Phase 2 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Normal | 300 | 20 | 1.00× | 1.00× | 1.00× | None |
| Hard | 280 | 16 | 1.24× | 1.07× | 1.50× | Shield Surge (+30% shield, 3.5s haste) |
| Extreme | 290 | 12 | 1.44× | 1.10× | 1.80× | Summon 4 Drones + Jam 2 nearest towers |

| Map | Route Length | Enemy HP | Enemy Speed | Tactical Tiles |
| --- | ---: | ---: | ---: | --- |
| 알파 섹터 (`alpha_sector`) | 27 | 1.00× | 1.00× | 4× `range_boost` (+20% range) |
| 옵시디언 회랑 (`obsidian_spiral`) | 33 | 1.15× | 1.04× | 4× `speed_boost` (+20% speed), 2× `blocked` |
| 크림슨 넥서스 (`crimson_nexus`) | 34 | 1.38× | 1.09× | 2× `range_boost`, 2× `speed_boost`, 2× `blocked` + Rift Surge |

## Towers & Skills (M10 Rebalance)

| Tower | Cost | Damage L1 / L2 / L3 | Range L1 / L2 / L3 | Cooldown | Special |
| --- | ---: | ---: | ---: | ---: | --- |
| Pulse Cannon | 100 | 16 / 24 / 35 | 2.5 / 2.8 / 3.13 | 0.70 | Lv3 A: Cooldown ×0.80 / B: +18% AS aura (2.2) |
| Railgun | 160 | 70 / 105 / 154 | 3.5 / 3.92 / 4.38 | 1.80 | 1.5× shield; Lv3 A: 70% pierce (2) / B: +55% boss/elite/shield |
| Cryo Emitter | 120 | 8 / 12 / 18 | 2.3 / 2.58 / 2.88 | 0.80 | 0.68× slow (1.7s); Lv3 A: 1.0 AoE 0.55× / B: +25% vuln (3s) |
| Plasma Mortar | 165 | 38 / 57 / 84 | 3.0 / 3.36 / 3.75 | 1.55 | 1.0 splash; Lv3 A: 38 DPS burn (3.5s) / B: 1.45 splash + 0.6× slow |
| Arc Tesla | 155 | 22 / 33 / 48 | 2.6 / 2.91 / 3.25 | 0.95 | 2-hop chain (0.78^i), 1.7× shield; Lv3 A: 4-hop + 2.2× shield / B: slow+vuln |
| Orbital Beacon | 195 | 58 / 87 / 128 | 4.2 / 4.70 / 5.25 | 1.40 | +15% vuln (2.5s); Lv3 A: +25%/hit up to 2.25× / B: +15% dmg +10% rng aura (2.6) |

- Upgrades cost 75% (Lv.2) and 120% (Lv.3) of base cost. Sales refund 60% of total invested gold.
- **EMP 과부하**: 55G, 20s cooldown. Deals `max(35, 8% maxHp)` (4% vs Bosses) with `3.0×` shield damage and applies `0.55×` slow for `3.0s`.
- **코어 수리**: 80G, 28s cooldown. Restores `+3` Core HP up to `maxCoreHp`.
- **Endless Mode (16+)**: Scale `2.2 × 1.135^depth`; wave-clear bonus `30 + min(60, depth × 6)` gold; multi-boss waves every 5 waves (up to 3 bosses, staggered 5.5s).

| Enemy | Base HP | Speed | Gold | Core Damage | Score | Shield |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Drone | 55 | 1.10 | 12 | 1 | 20 | — |
| Runner | 32 | 1.80 | 10 | 1 | 25 | — |
| Juggernaut | 180 | 0.65 | 25 | 1 | 50 | `20% maxHp × diff.shieldMultiplier` |
| Elite | 300 | 0.85 | 45 | 1 | 120 | `25% maxHp × diff.shieldMultiplier` + 2s AoE heal |
| Rift Colossus | 2200 | 0.45 | 150 | 5 | 500 | Phase 2 shield on Hard/Extreme |

## Spawn schedule (Campaign W1–W15)

| Wave | Groups | Gold |
| ---: | --- | ---: |
| 1 | 10 Drone (0.3 / 1.15 / 0.85×) | 120 |
| 2 | 11 Drone (0.3 / 1.00 / 0.90×) | 132 |
| 3 | 14 Runner (0.3 / 0.78 / 1.15×) | 140 |
| 4 | 4 Juggernaut (0.3 / 2.25 / 1.00×)<br>5 Drone (1.0 / 1.15 / 1.20×) | 160 |
| 5 | 1 Elite (2.0 / – / 1.15×)<br>6 Drone (0.3 / 0.95 / 1.30×)<br>5 Runner (4.0 / 0.65 / 1.30×) | 167 |
| 6 | 8 Drone (0.3 / 0.55 / 1.60×)<br>8 Runner (2.8 / 0.60 / 1.65×) | 176 |
| 7 | 5 Juggernaut (0.3 / 1.85 / 1.45×)<br>8 Runner (2.0 / 0.70 / 1.75×) | 205 |
| 8 | 9 Drone (0.9 / 0.48 / 2.15×)<br>5 Juggernaut (0.3 / 1.75 / 1.85×) | 233 |
| 9 | 4 Juggernaut (0.3 / 1.80 / 2.10×)<br>6 Drone (1.8 / 0.65 / 2.45×)<br>7 Runner (3.8 / 0.55 / 2.45×) | 242 |
| 10 | 2 Elite (0.3 / 3.60 / 2.15×)<br>7 Drone (1.0 / 0.55 / 2.50×)<br>6 Runner (3.8 / 0.50 / 2.50×) | 234 |
| 11 | 6 Juggernaut (0.3 / 1.45 / 2.45×)<br>9 Runner (2.8 / 0.50 / 3.00×) | 240 |
| 12 | 10 Drone (0.9 / 0.42 / 3.25×)<br>6 Juggernaut (0.3 / 1.40 / 2.70×) | 270 |
| 13 | 6 Juggernaut (0.3 / 1.30 / 3.05×)<br>6 Drone (1.8 / 0.50 / 3.50×)<br>7 Runner (3.8 / 0.45 / 3.50×) | 280 |
| 14 | 7 Juggernaut (0.3 / 1.20 / 3.25×)<br>7 Drone (1.8 / 0.48 / 3.70×)<br>8 Runner (4.5 / 0.42 / 3.70×) | 339 |
| 15 | 1 Rift Colossus (0.3 / – / 2.75×)<br>4 Juggernaut (2.0 / 1.70 / 3.00×)<br>10 Runner (5.5 / 0.45 / 3.50×) | 350 |

## Reproducing the runs

- `npm run test -- tests/balance.test.ts --reporter=verbose`
- `npm run test -- tests/m9_balance.test.ts --reporter=verbose`
- `npm run test -- tests/m10_balance_fun.test.ts --reporter=verbose`
