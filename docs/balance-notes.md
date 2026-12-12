# Rift Bastion campaign balance

## Starting values

The default 16 × 10 map has a 27-cell route. Each run starts with 300 gold and 20 core HP. Distance is in cells, speed in cells per game second and cooldown in game seconds.

| Tower | Cost | Damage L1 / L2 / L3 | Range | Cooldown | Shot speed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pulse Cannon | 100 | 18 / 27 / 40 | 2.5 | 0.65 | 11 |
| Railgun | 160 | 70 / 105 / 154 | 3.5 | 1.8 | 18 |
| Cryo Emitter | 120 | 8 / 12 / 18 | 2.3 | 0.8 | 10 |
| Plasma Mortar | 180 | 36 / 54 / 79 | 3 | 1.6 | 8.5 |

Upgrades cost 75% and 120% of base cost. Damage scales to 150% and 220% of base damage. Both use nearest-integer rounding. Sales return 60% of purchase and upgrade spending rounded down. Cryo refreshes 1.5 seconds of 70% movement speed. Mortars hit each enemy within 0.8 cells once and retain the last tracked impact point if the target dies.

| Enemy | Base HP | Speed | Gold | Core damage | Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| Drone | 55 | 1.1 | 12 | 1 | 20 |
| Runner | 32 | 1.8 | 10 | 1 | 25 |
| Juggernaut | 180 | 0.65 | 25 | 1 | 50 |
| Elite | 300 | 0.85 | 45 | 1 | 120 |
| Rift Colossus | 2200 | 0.45 | 150 | 5 | 500 |

## Spawn schedule

Each group lists enemy count and type followed by **first spawn / interval / HP multiplier**. Times are seconds from wave start and seconds between spawns. A dash means a single spawn. Gold assumes every enemy dies.

| Wave | Groups | Gold |
| ---: | --- | ---: |
| 1 | 10 Drone (0.3 / 1.1 / 1×) | 120 |
| 2 | 11 Drone (0.3 / 0.95 / 1.1×) | 132 |
| 3 | 12 Runner (0.3 / 0.85 / 1.1×) | 120 |
| 4 | 4 Juggernaut (0.3 / 2.3 / 1×)<br>4 Drone (1 / 1.3 / 1.2×) | 148 |
| 5 | 1 Elite (2 / – / 1×)<br>6 Drone (0.3 / 1 / 1.3×)<br>4 Runner (4 / 0.65 / 1.25×) | 157 |
| 6 | 7 Drone (0.3 / 0.6 / 1.5×)<br>7 Runner (3 / 0.65 / 1.5×) | 154 |
| 7 | 4 Juggernaut (0.3 / 2 / 1.3×)<br>7 Runner (2 / 0.75 / 1.6×) | 170 |
| 8 | 8 Drone (1 / 0.5 / 2×)<br>4 Juggernaut (0.3 / 1.9 / 1.7×) | 196 |
| 9 | 3 Juggernaut (0.3 / 2 / 1.9×)<br>5 Drone (2 / 0.7 / 2.25×)<br>6 Runner (4 / 0.6 / 2.25×) | 195 |
| 10 | 2 Elite (0.3 / 4 / 1.8×)<br>6 Drone (1 / 0.6 / 2.25×)<br>5 Runner (4 / 0.55 / 2.25×) | 212 |
| 11 | 5 Juggernaut (0.3 / 1.6 / 2.15×)<br>8 Runner (3 / 0.55 / 2.7×) | 205 |
| 12 | 9 Drone (1 / 0.45 / 2.9×)<br>5 Juggernaut (0.3 / 1.5 / 2.35×) | 233 |
| 13 | 5 Juggernaut (0.3 / 1.4 / 2.65×)<br>5 Drone (2 / 0.55 / 3.1×)<br>6 Runner (4 / 0.5 / 3.1×) | 245 |
| 14 | 6 Juggernaut (0.3 / 1.3 / 2.8×)<br>6 Drone (2 / 0.5 / 3.2×)<br>6 Runner (5 / 0.45 / 3.2×) | 282 |
| 15 | 1 Rift Colossus (0.3 / – / 1.85×)<br>4 Juggernaut (2 / 1.8 / 2.6×)<br>8 Runner (6 / 0.5 / 3.2×) | 330 |

Wave 1 keeps the prototype timing and pays 120 gold, enough for Cryo or a Pulse upgrade. Waves 2–4 tighten spacing and introduce fast runners and high-HP juggernauts. Waves 5 and 10 pair elites with delayed runners that can overtake the lead group. Waves 6–9 and 11–14 increase HP without increasing kill rewards. Wave 12 spaces drones about 0.50 cells apart on straight paths, bringing adjacent drones within mortar range. M7 raises group HP by about 10–13% on waves 8–13 and 7–8% on wave 14. Wave 15 raises the Colossus from 1.6× (3,520 HP) to 1.85× (4,070 HP), Juggernauts from 2.4× to 2.6× and Runners from 3× to 3.2×. Cryo keeps targets in range longer for upgraded Railguns and Mortars. Spawn timing, rewards and waves 1–7 are unchanged.

## Reproducing the runs

Run `npm.cmd run test -- tests/balance.test.ts --silent=false --reporter=verbose`. The test uses the default simulation at 60 frames per second. Before each wave's first tick it buys the next affordable towers in the listed order. Once all seven are built, it upgrades the line to level 2 and then level 3 in order. Purchases stop at the first unaffordable step. No sales, pauses or mid-wave spending occur.

Coordinates are zero-based (column, row).

- **Balanced** builds Pulse (3,3), Railgun (8,6), Cryo (5,6), Mortar (5,5), Pulse (10,4), Railgun (11,5), Mortar (8,5).
- **Sniper** builds Railgun (5,5), Pulse (8,6), Cryo (5,6), Railgun (8,5), Railgun (11,5), Pulse (10,4), Railgun (3,3).
- **Splash** builds Mortar (5,5), Pulse (8,6), Cryo (5,6), Pulse (3,3), Mortar (8,5), Pulse (10,4), Mortar (11,5).
- **Neglect** buys one Pulse (3,3) and never upgrades it.

- **Obsidian** builds Pulse (4,7), Railgun (7,4), Cryo (6,3), Mortar (6,2), Pulse (9,2), Railgun (8,3), Mortar (9,5).
- **Crimson** builds Pulse (2,2), Railgun (5,5), Cryo (4,6), Mortar (5,7), Pulse (8,3), Railgun (9,5), Mortar (6,5).

## M7 measurements

Each timing pair gives combat seconds at 1× / 2×. Both runs used the same placement and upgrade plan. For the new Crimson Nexus route, the baseline uses the original wave schedule on the new geometry. Outcome, core HP and remaining gold were unchanged across schedules and speeds.

| Map | Plan | Outcome | HP | Gold left | Before (s) | M7 (s) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 알파 섹터 | Balanced | Victory W15 | 20 | 465 | 334.78 / 167.43 | 347.88 / 174.02 |
| 알파 섹터 | Sniper | Victory W15 | 20 | 367 | 333.13 / 166.62 | 339.28 / 169.70 |
| 알파 섹터 | Splash | Victory W15 | 20 | 367 | 344.55 / 172.32 | 353.85 / 176.97 |
| 알파 섹터 | Neglect | Defeat W4 | 0 | 386 | 122.28 / 61.15 | 122.28 / 61.15 |
| 옵시디언 회랑 | Obsidian | Victory W15 | 20 | 465 | 321.38 / 160.75 | 330.20 / 165.15 |
| 크림슨 넥서스 | Crimson | Victory W15 | 20 | 465 | 326.45 / 163.28 | 346.13 / 173.13 |

Each victory earned 2,899 gold and 6,125 points from 190 kills. Balanced, Obsidian and Crimson finished with the last Mortar at level 2. All other winning towers reached level 3. Neglect earned 186 gold from 17 kills. The 2× runs round each wave up to a whole display frame.

M7 added 6.15–19.68 seconds at 1×. Combat took 5.50–5.90 minutes excluding player planning. All five plans cleared without leaks, so these runs establish clearability but leave the difficulty of less efficient builds and the 15–25 minute human session target unmeasured.
