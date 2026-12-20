# BoardPilot · 硬件 Agent 工作台

在同一个工程里安排任务、对照嘉立创原理图和 PCB、复核引脚和备料，把经过确认的变更交给下一步。

**v0.8.27 公开参考版**。独立项目。内置公开设计和教学数据，适合本机评审，不可直接投产。

![真实运行截图。左侧选中 Qwiic 工程，中间核对 J2 与 BUS2 的位移和 C8 缺料，右侧为 PCB](docs/img/workbench.png)

本版更新　[**从专业版选中器件，接续本机结果**](docs/v0.8.27.md)　可引用已核实的 PCB 选区，按版查看线路与固件。换人时先预览再勾选核算或对照。双助手真实交接仍受限。

上一版　[**改版后核对上批装配**](docs/v0.8.26.md)　从一个位号查旧表、坐标差异和工艺待办。按需扩大到整板，下载变化清单，补资料后逐项复核。

## 快速启动

安装 Node.js 24，建议使用已验证的 24.19.0。首次安装依赖需要联网。

~~~powershell
git clone https://github.com/tianhao8687/BoardPilot-Reference.git
Set-Location BoardPilot-Reference
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm run start:offline
~~~

打开 [本机工作台](http://127.0.0.1:7426/)。保留终端，按 Ctrl+C 关闭。离线入口不会连接 Codex、WorkBuddy 或嘉立创客户端。Windows 也可双击“启动工作台.cmd”使用普通模式。首次安装或依赖变化时应按锁文件安装。之后可从本地工作区检查更新或使用带签名清单的本地 ZIP。

## 先试一个问题

首次打开可以直接写问题，或点“试用示例”核对教学板的库存。已有工程可按 Ctrl+K 搜“试算”“第43脚”“备份”或“历史”。使用本机查资料时不会发送给模型。新对话和自主查询处于预览阶段，外发默认关闭。

从 v0.8.13 更新时，如果旧启动器提示“工程索引不能安全恢复”，保留旧目录和丝印记录，正常关闭旧程序，直接启动解压后的新版一次。程序自动接续资料，无需选库或重新导入。详见[升级和兼容说明](docs/v0.8.14.md)。

## 用一条委托试运行

新建项目时选“真实工程 · Qwiic 温湿度节点与固件”。把下面的内容粘贴到草稿，按回车，先看范围，再点 **生成分工清单**。

> 请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。请 Codex 核对 I2C1 固件引脚。本地算 360 块板的 C8 缺料。只给我看方案。不要改固件。

可分别点 **补固件配置** 和 **补报价表**。要一起核对时点 **同时补两项**。选择 BP_I2C1 并导入 [C8 练习报价](fixtures/refactor/Qwiic-C8-exercise.csv)。预览里能看到固件第 4、5 行和 SCL1、SDA1。选错 I2C2 会被拦截。保存后新旧两轮都在，点 **核算采购**，只对采购点 **本机复算**。教学库存 200 颗，360 块缺 160 颗。改成 480 块后缺 280 颗。

这一步没有发给模型，也没有写板。右侧可查看原理图、PCB 和变更。要核对实际工程，请先看[工程与接入说明](docs/使用说明.md)。

## 能做什么

| 工作 | 可以继续用的结果 | 需要停下核对的情况 |
|---|---|---|
| 项目和委托 | 多工程对话、版本记录、任务来源、按输入变化重算、交接和接续 | 不同工程、过期版本和已失效批准会被拦截 |
| 原理图与 PCB | 打开专业版工程副本，定位原生图元，检查网络、引脚和局部净距 | 丝印位移限预览。其他受支持的改动需重新预览、明确批准、保存到新副本并重开核对 |
| 物料与固件 | 导出采购对照表、固件差异和诊断资料 | 未知库存不补零。练习配置故意留了错脚，不直接烧录 |
| 样机、验证和交付 | 按样机和版本整理记录，生成装配评审 ZIP 并重新核验 | 历史导出和教学记录不提供实物、订单或量产结论 |
| 外部 Agent | 可核实 Codex 身份、预览拟发送内容、查任务状态和历史。可转交人工 | WorkBuddy 和跨宿主联动未经本项目完整实测。外发需独立授权 |

默认回到工程。按 **F8** 打开 **待处理**，可找回中断、转交或归档的任务。跨项目审批与会审可从同一处进入。

## 本机核验

以下命令均在完成安装与构建后运行。每次使用独立数据库。表中数量用于核对输出，不能用来证明真人效率或硬件可生产。

| 命令 | 观察结果 |
|---|---|
| npm run selfcheck | 三个场景共 23 条，保存教学缺料明细、两处错脚、净距和 28 件装配包 |
| npm run verify:inputs | Q10-bus、R06-inputs、Q07-independent 共 50 条。含错板、错分支、重复点击、旧窗口和批量变更 |
| npm run verify | 18 组公开集成检查，含 GH04 启动与只读工程导入。可追加 P27 P27b P22 等编号 |
| npm test | 36 个离线回放。单个场景通过只说明相应软件行为 |
| npm run examples | K3 至 K6 的固件差异、报价、复测和交接输出 |
| npm run check:names | 校验前后端文件中的语法、未声明变量和部分参数错误 |
| npm run verify:upgrade | [更新与资料继承 A1–A8](docs/v0.7.6.md)。需要 Chrome 和完整 Git 历史 |
| npm run ui:findings | 核算、待处理、报价原行及三种视图 |
| npm run ui:pads | 焊盘位置、代码行、缩放返回及异常回退 |
| npm run verify:recovery | [升级后自动接续 D1–D5](docs/v0.8.1.md)。需要 Chrome 和完整 Git 历史 |
| npm run verify:storage | [统一数据访问 G1–G4](docs/v0.8.2.md)。需完整 Git 历史 |
| npm run verify:postgres | [可选 PostgreSQL 与归档恢复 P1–P5](docs/v0.8.3.md)。Windows 和 PostgreSQL 16 工具 |
| npm run verify:followups | [连续追问 E1–E4](docs/v0.8.4.md)。Windows、Chrome、PostgreSQL 16 工具和签名历史 |
| npm run verify:quantities | [批量试算、采用与历史错单拦截](docs/v0.8.5.md) |
| npm run verify:continuity | [断线保稿、首次打开、旧工程与只读备份](docs/v0.8.6.md) |
| npm run verify:context | [按需看图、精确引用与专业操作](docs/v0.8.7.md) |
| npm run verify:review | [按焊盘授权、停止与找回记录](docs/v0.8.8.md) |
| npm run verify:dialog | [普通对话与明确批量](docs/v0.8.9.md) |
| npm run verify:attachments | [按所选资料提问与返回原消息](docs/v0.8.10.md) |
| npm run verify:tools | [独立工具进程与只读查询](docs/v0.8.11.md) |
| npm run verify:live | [运行中追加、排队和停止](docs/v0.8.12.md) |
| npm run verify:changes | [对话丝印预览、授权和独立副本离线对照](docs/v0.8.13.md) |
| npm run verify:journey | [首问、搜索、历史兼容和六版连升](docs/v0.8.14.md) |
| npm run verify:first | [当前对象引用、首问、协议回放与双库恢复](docs/v0.8.15.md) |
| npm run verify:sessions | 会话身份、领取并发、进程强退、能力和旧格式还原 |
| npm run verify:claude | Claude Code 模拟协议、两种工具通道、失联和估算限额 |
| npm run verify:handoff | 0.8.18 交接、回程差异、隐私、断线恢复与副本回读 |
| npm run verify:collaboration | 单问、双端协议回放、同一引脚两侧对照、局部控制与五项排队 |
| npm run verify:evidence | 私聊隔离、两份原件、换版复核与回到原位置 |
| npm run verify:collab-e2e | 0.8.21 丝印对照、副本互斥、断电恢复及七版升级核验 |
| npm run verify:transfer | 0.8.22 交接内容、协作原件、长回答、断开与升级恢复 |
| npm run verify:continuation | [0.8.27 窗口身份、查询和交接范围、草稿与双库升级](docs/v0.8.27.md) |
| npm run verify:batches | 0.8.26 历史装配、改版差异、复查、权限、原件与双库升级 |
| npm run verify:routes | 0.8.25 · 线路与固件、分工接续和原件定位 |
| npm run verify:lots | 0.8.24 同料备料、装配条件、库存池、替代复核及改版复算 |
| npm run verify:anchors | 0.8.23 选区绑定、分步取证、拒权、三档屏幕和两库继承 |
| npm run verify:claude-probe | 启动协议反例。仅在指定固定指纹程序时附加官方客户端无账号检查 |
| npm run ui:feel | [返回、视野、窄屏和乱序响应](docs/v0.7.5.md)。需要 Chrome，追加 -- desktop 可单独检查桌面 |
| npm run ui:workbench | GH07。需安装 Chrome，在新工作区执行上述委托、重启和截图 |
| npm run ui:inputs | 桌面补资料。追加 -- --phone 可用 390 像素视窗复核 |
| npm run ui:queue 和 npm run ui:launch | 分别运行，复核委托找回和端口识别 |

[详细使用说明](docs/使用说明.md) · [公开工程来源与改动](fixtures/refactor/qwiic/README.md) · [固件参考](fixtures/pico/NOTES.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [v0.4 历史版本](https://github.com/tianhao8687/BoardPilot-Reference/tree/b0004dfaf825de367e128547e0bd8dc5f087d101)

GitHub 只发布参考源码、可分发的工程样例和复现程序。不附工作数据库、账号、原始会话、模型、外部客户端、客户图纸或开发机器的测试档案。
