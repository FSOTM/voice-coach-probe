# VoiceLink 测试入口

先复用已有夹具，按改动改变的行为选取验证。纯转换构造输入，集成验证覆盖真实边界。状态和数据隔离，每个用例从独立初态开始。替换夹具时保留原断言。

| 涉及范围 | 在发布仓库根执行的检查 |
| --- | --- |
| 提交范围与私有路径 | `node --test checks/review-scope.test.cjs` |
| 课堂音频传递、异常回包与清理 | `node --test desktop/checks/coach.test.cjs`，在 Linux 或 WSL 用模拟进程验证，不使用登录账户 |
| 课堂、授权预览、交互、音轨 | `node desktop/checks/interaction.cjs`，需要 Playwright 和 Chromium。使用内存 WAV 和模拟接口，不需要私人目录 |
| SQLite、音频边界、课堂封包 | `cargo test --locked --manifest-path desktop/Cargo.toml --lib`。涉及迁移时设置 VOICELINK_MIGRATION_SOURCE，另跑 --test migration，核对实际导入数，不能把未设置变量时的提前返回当作实测 |
| DSP 或接收器 | 分别用项目虚拟环境的 Python 加 -B 运行 desktop/acoustics.test.py、receiver.test.py。CI 用工作流隔离环境 |
| Windows 打包与真机 | desktop/checks/verify.ps1 使用临时资料库。-Coach 另行调用真实模型，只可用获准的合成材料。版本、回放、缓存及课堂逐项核对 |
| Android 录制和传输 | 根目录 README.md、checks/emulator.py 与 checks/release.py，按实际变更选择。模拟器不能替代手机实传 |

跨层改动要验证上游事件到下游结果。例如接收时切换课堂、预览时来新录音、旧版资料库加载。测试失败先检查环境和夹具，再按可复现结果处理。桌面交互测试中模拟模型返回，不能证明在线听音质量。
