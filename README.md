# LevelLoop

[Try the survey planner](https://loaff123.github.io/levelloop/) · [在线体验](https://loaff123.github.io/levelloop/)

Change a rise by 25 mm in a historical Kentucky survey and twelve station heights can move by 25 mm while **every residual stays the same**. LevelLoop finds readings that have no independent check and plans a single extra run to close as many of those gaps as a distance budget permits.

[简体中文](#简体中文) · [Methods and results](REPORT.md) · [Acceptance criteria](ACCEPTANCE.md)

## Run the example

With Node.js 24, run `node cli.mjs demo`. The samples, adjustment, planner and tests work offline without a package install.

| Kentucky example | Result |
|---|---|
| Original network | 54 stations, 73 observations, 32 without an alternate path |
| One-way allowance | 6,000 m, 246 reachable endpoint pairs |
| Suggested additional measurement | 0044 → 0053, 5,760 m |
| Sections gaining a check | R027 to R031, leaving 27 blind spots |
| Predicted rise and standard error of the new minus predicted rise | 13,770.600 mm and 3.394 mm |

Repeating the largest residual gains no new checks in this case. Choosing the farthest reachable pair gains four. The recommended pair gains five. All five become part of the same new loop. A discrepancy would still leave multiple possible sources.

### Reproduce or bring your own network

```sh
node cli.mjs demo kentucky
node cli.mjs check examples/river.csv 6000 kentucky
node cli.mjs plan examples/keys.csv 1000 florida
node cli.mjs check examples/keys.csv 1000 florida
node --test verify.mjs
node benchmark.mjs
node benchmark.mjs --stress
```

Each output directory must be new. The command format is `node cli.mjs plan INPUT.csv BUDGET_METRES [NEW_DIRECTORY]`. Budget is an integer from 0 through 20,000,000. A missing candidate means no currently blind row can gain a check within budget.

```csv
id,from,to,mm,m
A1,A,B,420.1,800
A2,B,C,-110.5,900
A3,C,B,111.1,880
```

Use a connected network, with one signed rise per row. **mm** is height at `to` minus height at `from`, in millimetres, up to three decimals and ±1,000,000 mm. **m** is positive whole metres walked, at most 100,000. Use UTF-8, the exact header, and plain unquoted fields. Up to 120,000 bytes, 600 observations and 200 stations. Observation IDs must be unique. IDs have 1–20 ASCII letters, digits, hyphens or underscores and must start with a letter or digit. Preserve leading zeros by treating ID columns as text. Use the same station ID across visits. Self-links are rejected, parallel and reverse runs are supported.

* **audit.csv** gives fitted residuals, redundancy, omitted gaps, standardized discrepancies and row groups. A blank gap means removal disconnects the network. An alias group lists rows that could generate the same single-error signal, up to sign.
* **stations.csv** gives heights relative to the first station in ASCII order and modelled standard errors before and, when applicable, after the proposed extra observation.
* **route.csv** lists the shortest walk in order. The route is a model of distance along recorded sections. The new measurement is one independent difference between endpoints. If there is no gain this file contains only a header.
* **plan.json** preserves numeric results, affected stations and the route. The CLI check recomputes all four files against the supplied input and budget. Use the same Node version for byte comparison. This detects changes, without authenticating the source data.

### Explore in a browser

```sh
python3 release.py --site public/levelloop
python3 -m http.server 8765 --bind 127.0.0.1 --directory public
```

Open [the local project path](http://127.0.0.1:8765/levelloop/). Select **R027**, simulate +25 mm, then inspect the affected stations. Compare **R003** where three readings share a signal. Use the up and down arrows on observations and Tab to reach the simulation. Change the budget to 12 km. Nine readings would gain checks. Imports stay in the browser, and simulations never edit exported data.

### Scope and rights

This is a screening tool for a local, linear model. It assumes independent errors with standard deviation 1 mm times the square root of kilometres, a fixed reference and traversable sections in both directions. It cannot certify heights, diagnose multiple faults, guarantee site access or replace field procedures. The data contain real historical measurements. The faults, extra runs and resulting changes are simulations.

The example measurements come from the [NOAA National Geodetic Survey archive](https://ngs.noaa.gov/datasheets/leveling-projects/index.html). The extracts retain only station IDs, rises and lengths, converted to mm and m with new row IDs. The [report](REPORT.md) identifies survey agencies, original files and verification commands. Results are independent and carry no agency endorsement. No rights are claimed in the measurement facts. No separate software licence is granted. No external code, fonts, logos or maps are bundled.

## 简体中文

在肯塔基历史水准网中，把 R027 的高差人为增加 25 毫米，12 个站点会一起偏移 25 毫米，所有观测残差却都不变。LevelLoop 能找出这些缺少独立复核路径的测段，并在里程预算内规划一次补测。

在项目目录运行 `node cli.mjs demo` 即可离线复算，无需安装第三方包。默认案例有 54 站、73 条观测，其中 32 条为盲段。单程预算 6 公里时，从 0044 到 0053 的 5.76 公里路线可让 5 条观测获得交叉检查，仍余 27 条盲段。补测只产生一个新的闭合条件，无法单凭它定位具体错误。

* 在网页右上角切换简体中文。选择 R027 并模拟增加 25 毫米，展开受影响站点。再查看 R003，比较有闭合差但无法唯一定位的情形。方向键切换记录，Tab 进入模拟。文件在浏览器内处理，模拟不影响导出。
* 自有数据按 [示例](examples/river.csv) 准备。表头为 `id,from,to,mm,m`，高差为终点减起点，单位毫米，最后一列为整数米。使用连通测量网，最多 200 站、600 条观测、120 kB。请将编号按文本导入，保留前导零。
* 用 `node cli.mjs plan examples/keys.csv 1000 florida` 生成观测、站点、路线和完整计划，再用 `node cli.mjs check examples/keys.csv 1000 florida` 核对。输出目录须为新目录。上方代码块列出本地网页、回归与基准命令。
* 数据取自 NOAA 国家大地测量局公开档案。观测是真实历史记录，偏差和补测是模拟。模型假定观测独立，标准差为 1 毫米乘以公里数的平方根。未计系统误差、现场通行条件和返程，不能作为正式高程成果或作业指令。测量事实不主张权利，软件未另行授予许可。

[技术报告与独立验证](REPORT.md) · [验收标准](ACCEPTANCE.md)
