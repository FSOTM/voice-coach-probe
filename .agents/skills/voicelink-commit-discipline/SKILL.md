---
name: voicelink-commit-discipline
description: VoiceLink 专用。暂存、提交、分支审查、推送、Draft PR、合并和发布时使用。以累计分支为审查单位，保留逐笔历史。
---

# 提交与审查

本地保存、外部推送、PR 评论、合并与部署分别按用户实际授权执行。此技能不授予权限，不沿用其他项目的账号、凭据、CI 暂停期或分支保护配置。

## 开发和提交

1. 在 VoiceLink 产品仓库确认远端、分支和工作树。取最新 origin/main，在宿主指定位置用 `git worktree add --no-track -b io/<task> <path> origin/main` 建立任务分支，并按宿主要求绑定会话。共享工作区不直接开发。只读核验可在共享主线执行。
2. 围绕一个可独立回溯的主题完成修改，测试与对应修复一起提交。可独立交付的工具、流程、文档或运行时改动分开。用户要求在编辑器验收时，先保存已确认基线，保留待审差异直到用户审完。
3. 明确列出要暂存的路径。核对 git status --short 和 git diff --cached 的 --stat、--name-only、--check 及实际内容。先检查隐私与意外生成物，再按 [测试入口](../../../checks/AGENTS.md) 运行最窄检查。
4. 用 `type(scope): 中文摘要`，正文说明理由、兼容性及当次验证。type 用 feat、fix、refactor、tools、ci、build、test、docs 或 chore，scope 采用实际子系统。AI 写代码时在末尾逐组写相邻的 AI-Agent 和 AI-Model 尾注，未知写 unknown。仅审查者不署名。多行用带引号的 heredoc 和 git commit -F -，提交后 `git show -s --format=%B HEAD` 回读。不要改写已发布历史。
5. 允许按阶段在本地保存。进入发布阶段时做整批独立审查，中途每一笔无需各发起一轮。

## 推送前

- 在干净的任务树中运行 `node checks/review-scope.cjs origin/main`，记录目标 SHA、merge-base、HEAD。它只检查范围和敏感路径。另看 git log --reverse origin/main..HEAD、逐笔 git show 及 merge-base 到 HEAD 的累计 diff。合并提交对照父提交。核对中途加过又删除的私有信息、旧版本兼容与测试退化。新增提交不能替代全范围检查。
- 纯说明或确定性的机械改动可记录免审理由。运行时行为、音频与账户边界、存储、网络、异步状态、生成器、可执行流程、CI、测试基础设施和覆盖缩减须独立审查。风险按整个批次判断，构建成功不能替代审查。
- 用新上下文和 high 或以上强度，优先经授权的异厂商。Codex 主写时优先 Claude Code 或 Antigravity。只提供已排除个人内容的审查材料。若不可用且用户允许，使用独立的 `codex -c 'model_reasoning_effort="high"' review --base origin/main` 等效分支审查，注明同厂商限制。不得把自查、超时或空响应写成独立通过。
- 逐条核实发现。真实问题先复现、修复、回归，误报写明反证。追加普通提交，补审受影响的差异。最终范围仍需对齐目标与最新 HEAD。

## PR 与交付

1. 先核对远端、已有 PR、实际身份和用户授权。推任务分支，创建或更新同一 Draft PR，正文按 [模板](../../../.github/pull_request_template.md) 写清楚范围、风险和证据。不得把脚本中的旧推送路径当成直推 main 的授权。
2. 需普通审查时，在对应 HEAD 请求一次 `@codex review`，注明整批范围和关键风险。核对评论作者、响应、审查提交和未解决讨论。无响应不代表通过，不能切换陌生账号或扩大私库权限。只有用户明确允许时，才可用新的高强度独立审查替代缺失的云端结果，并在 PR 中写明实际来源。
3. 确认有效发现已处理、受影响测试和适用 CI 通过、当前 HEAD 可合并。若基线或 HEAD 变更，重算范围并补查受影响部分。保留普通修复提交，按用户授权转 Ready 并用 merge commit 合并，核对父提交。不得强推、重写历史、改变保护或自行删除远端分支。
4. 共享主线只有在干净且能快进时才同步。先核对 merge commit 与远端分支状态。留存工作树目录，只有授权和宿主都允许时才清理已合入的本地分支。
5. 按实际影响在正确提交上触发 Actions。核对构建 SHA、产物摘要、版本与隔离启动，再更新本机，核对原音、配对与快捷方式。回报区分自动化、独立审查、部署和仍需真机验证的内容。
