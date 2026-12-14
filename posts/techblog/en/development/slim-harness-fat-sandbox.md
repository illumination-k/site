---
uuid: 01263c78-60fe-422c-974f-2c34b95db42e
title: "Slim Harness, Fat Sandbox: AI Agent Sandbox Safety"
description: "As agent harnesses shed decisions, agent sandboxing takes over safety. How responsibility shifts to isolation, brokers, immutable logs, and rollback."
category: development
lang: en
tags:
  - ai-generated
  - llm
  - agent
created_at: 2026-12-09
updated_at: 2026-12-09
---

When a harness gives up decisions it used to make in advance, those decisions move to the environment.

The safety and control of coding agents have so far been embedded mainly inside the harness, the layer of prompts, tools, and execution loops that surrounds the model. Typical examples include prohibitions and work procedures written into the system prompt, dedicated tools for reading and writing files and for search, together with argument validation, approval prompts inserted just before dangerous operations, and automatic compression of history that triggers when the context length reaches a fixed threshold. The common design was for the harness to specify in detail what the model may do and what steps it should follow, thereby ensuring both task completion rates and safety.

In recent years, however, a series of reports has suggested that, for CLI and coding tasks aimed at frontier models, removing these prior decisions from the harness and moving toward a minimal setup close to a single shell execution is advantageous in both accuracy and cost. The scope of this article is limited to that domain: frontier models combined with CLI and coding tasks. For weaker models, as discussed below, results have also been reported in which scaffolding on the harness side is instead more important, so this is not an argument that generalizes to every model or use case.

This direction itself has also emerged independently for some time. On the academic side, one starting point was [CodeAct](https://arxiv.org/abs/2402.01030) (ICML 2024), which proposed describing all agent operations as executable code. In 2025, similar efforts followed one after another on the industry side as well. Examples include [Manus's context engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus), which uses the file system as context, [Cloudflare's Code Mode](https://blog.cloudflare.com/code-mode/) and [Anthropic's code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp), which fold tools into code execution, and [Vercel's report](https://vercel.com/blog/we-removed-80-percent-of-our-agents-tools) that it removed 80% of the tools from its internal agent.

What I want to focus on here is not a simple causal story in which the harness got slimmer and, in reaction, the sandbox got fatter. What is happening is a shift of responsibility. The more a harness gives up dedicated tools and long rules and delegates general purpose shell execution to the model, the more decisions move to the environment, such as the scope of file writes, where network traffic may reach, and how credentials are handled. The same applies to computation time, state management, preservation of execution history, and the boundaries of approval. Responsibility for these decisions and their enforcement is taken on by the execution environment outside the harness, namely the sandbox and the surrounding infrastructure.

In this article, the first half organizes reports based on primary sources, and my own analysis and proposals are collected in the final chapter. Among the main evidence discussed, [Freehand](https://arxiv.org/abs/2612.02442) is a paper that, although it is a preprint before peer review, includes ablation experiments, and Philipp Schmid's argument comes from a talk (based on its subtitles) and a blog post, in which Code Mode is a conceptual proposal shown in pseudocode. For products and infrastructure, in addition to the product documentation for Claude Code, Codex, and [sandbox-runtime](https://github.com/anthropics/sandbox-runtime), I have checked the primary specifications in the public repositories of [Kubernetes agent-sandbox](https://github.com/kubernetes-sigs/agent-sandbox), [Agent Substrate](https://github.com/agent-substrate/substrate), and NVIDIA [OpenShell](https://github.com/ai-openshell/openshell).

## 1. The Slimming Harness

The movement to thin out the harness is not limited to a single experiment or idea; it has been observed in multiple independent reports. Here, I first review the design and measurements of the Freehand paper, a preprint before peer review that includes ablation experiments, and then look in parallel at the content of a talk and blog posts by Philipp Schmid of Google DeepMind.

### Design and Measurements of the Freehand Paper

The preprint paper Freehand (arXiv:2612.02442) by Zezi Zeng and nine coauthors, submitted on December 1, 2026, is still before peer review, but it provides validation backed by large scale benchmark evaluation and ablation experiments. The paper's central claim is as follows. Prior decisions by the harness (prompts that set strategy, sets of dedicated tools, and automatic compression triggered by fixed timeouts and thresholds) are crutches that support weaker models. For frontier models, however, they become a cage that constrains their abilities.

Freehand's harness design is extremely simple. Its system prompt is about 200 words, and its static prefix is kept to about 0.35K tokens. Compared with Codex at about 15.1K tokens and Claude Code at about 8.5K tokens, cited as points of comparison, the difference in the amount of prior instruction is clear. The only tool provided to the model is `bash(command, timeout_s?)`. The default for `timeout_s` is 120 seconds, but the model itself can specify it in the range from 1 second to 86,400 seconds.

The handling of conversation history is also distinctive. The history is placed as a `transcript.json` file in native format, and the model can edit it itself. Even when it wants to check an image, no dedicated tool is provided: the image is inserted into `transcript.json` in base64 as a native image block, and the model sees the reflected content two turns later. In addition, on every turn a meter is presented that returns, in a single line, the current context size, cumulative tokens, cost, and elapsed time. On the other hand, the boundaries for permissions, the sandbox, and the total budget are left on the host side, not in prompts inside the harness.

:::figure[Comparison of the configuration of mainstream harnesses and Freehand (Figure 2 of the paper. Zeng et al., arXiv:2612.02442)]
![Diagram comparing the architectures of mainstream harnesses and Freehand](https://arxiv.org/html/2612.02442v1/fig2_method.png)
:::

The experiments were conducted across five benchmarks, with a total of 11 settings and 191 rounds. The benchmarks were Terminal-Bench 4 (63 tasks), Terminal-Bench Science (70 tasks), Agents' Last Exam (105 tasks), OSWorld 2.1 (108 tasks), and AutomationBench (600 tasks). The breakdown of the settings was 10 settings with GPT-6-astra and Claude Opus 5.5, plus 1 setting with Gemini 4 Carbon.

As a result, Freehand outperformed the first party harnesses (Codex, Claude Code, and Gemini CLI) in all 11 settings. The score difference is reported as +5.1 points on average, and cost as -49% on average ($3.73 versus $7.34), and the authors also claim statistical significance (p < 0.001). In addition, in reruns under the same conditions, the other harnesses are said to have taken 17 to 62% longer than Freehand.

:::figure[Performance and cost of major harnesses and Freehand (Figure 1 of the paper. Zeng et al., arXiv:2612.02442)]
![Diagram comparing average scores across five benchmarks and cost per task](https://arxiv.org/html/2612.02442v1/fig1_teaser.png)
:::

What is especially suggestive in this paper are the two ablation experiments that separate out which elements affected the results.

The first separated out history management. When model managed memory was replaced with automatic compression triggered at a 90% threshold, accuracy did not change, while cost increased by 19% on Agents' Last Exam and by 7% on Terminal-Bench 4. In other words, the mechanism that lets the model itself manage its history was working mainly as a cost reducing function, rather than as a way to improve accuracy.

Note that this automatic compression was carried out under only one condition, the Codex style fixed threshold of 90%. The paper does not examine how the cost difference would change if the threshold were matched to the level that model self management maintains. This result therefore needs to be read as a comparison with automatic compression at a 90% threshold, not with automatic compression in general.

The second separated out the prompt and the tool set. When Codex's prompt and set of dedicated tools were put back on top of Freehand, accuracy fell by 3.8 points on Agents' Last Exam and by 2.5 points on Terminal-Bench 4, and cost rose by 68% and 53%. This is a measurement showing that, for frontier models, carefully prepared dedicated tools and detailed strategy instructions instead led to lower performance and higher cost.

There is also independent validation that reinforces this result. In [Is Bash All You Need?](https://arxiv.org/abs/2609.11999) by researchers at Microsoft and Carnegie Mellon University, a bash only configuration and a set of typed dedicated tools were compared head to head on enterprise digital worker tasks. On TheAgentCompany, bash alone is reported to have recorded +21.8 to 24.5 points over typed tools, while using 19 to 72% fewer total tokens.

However, this tendency depends strongly on model capability. The paper also validated weaker models, and on Terminal-Bench 4 the results reversed. With GPT-6 Sol, Codex outperformed Freehand by +5.7 points; with Claude Sonnet 5.5, Claude Code outperformed it by +6.7 points; and with DeepSeek V4.1 Flash, DeepSeek Harness outperformed it by +5.1 points. At least on Terminal-Bench 4, the results reversed for weaker models, and the same paper suggests that the effect of reducing the harness depends strongly on model capability.

### Reports in the Same Direction in Schmid's Talk and Blog

Reports in a similar direction have also come from contexts independent of Freehand. Philipp Schmid of Google DeepMind gave a talk on the AI Engineer channel titled I deleted 90% of my harness (And It Got Better). According to its description, it shares the results of comparing four harnesses on about 350 coding, knowledge work, and terminal tasks. Note that the talk content referred to here is based on subtitles, and it should be kept in mind that it is not a rigorous reproduction report on the same level as a peer reviewed paper.

In the talk, Schmid, taking into account the constraint that bash alone cannot read images, calls a configuration that adds just one view media tool, which returns images in a form the model can see, bash media, and uses it as the baseline. According to the talk (from 8:46), this bash media configuration is almost twice as cheap per task compared with a complex multi tool harness, and its cache hit rate also improves. Schmid emphasizes that if you only look at scores, this difference is easy to miss.

The talk (from 11:11) also presents observations about model strength and how the shell is used. Stronger models tend to chain multiple commands in a single bash call, and while the number of commands per call is 1.3 to 1.8 for the model called Flash in the talk, it reaches 2.2 to 3.7 for the model called Carbon. Cases are introduced in which behaviors such as executing all changes at once in a single Python script allow the same task to be completed with up to about three times fewer tokens.

Schmid also proposed, in a blog post published on November 1, 2026, [Why Agents Are Soon Only Going to Have 1 Tool](https://www.philschmid.de/code-mode), a Code Mode that folds the entire tool catalog into a single `exec(code)`. The proposal in the blog post itself is a conceptual proposal explicitly described as pseudocode, and it is not accompanied by his own benchmark measurements. However, the article cites, as a measurement example from another party, the case in which Factory switched Droid 1.0 to Code Mode and accuracy on Terminal-Bench 4 improved by +3.5 points and model spending fell by -15%.

There are also reports in the same direction from the product side. Cursor published [Dynamic context discovery](https://cursor.com/blog/dynamic-context-discovery) in January 2026, describing the observation that, as models get smarter, things work better if you reduce the detail given at the start and let the model itself go and fetch the information it needs. Specifically, it adopts a method in which long tool outputs and chat history are not placed directly into the context but are kept as files, which the model references when needed. There is also a method in which MCP tool definitions are loaded on demand, and this is reported to have reduced total tokens by 46.9% in an A/B test.

In this way, the Freehand paper, Schmid's talk and blog, and product side reports such as Cursor's all show that configurations that greatly reduce prior decisions by the harness and the number of tools are effective. In the next chapter, Chapter 2, we look at the primitives that remain after the harness has been cut down.

## 2. The Primitives That Remain in the Harness

If you remove sets of dedicated tools and detailed procedure manuals from a harness, the execution interface that finally remains converges almost entirely on the shell (or a single code execution). However, when you actually run CLI and coding tasks, two places appear that do not fit a simple pattern of throwing a command and waiting for standard output. One is control of long running execution (task), and the other is a path for returning information other than text to the model (a media return channel).

### Long Running Execution and the task Primitive

Even in a minimal bash only harness, the Freehand paper's comparison case of mini-swe-agent shows that getting the design of time control wrong can cause cost and success rates to fluctuate greatly. mini-swe-agent limits its tool to bash alone, but it has a fixed work procedure pattern and a fixed timeout of 30 seconds.

According to the Freehand paper, this fixed timeout of 30 seconds interrupted tasks in 60% of Terminal-Bench 4 (38 of 63 tasks). A particularly striking case is a task called `ctr-optimization`. In an environment where execution was cut off after 30 seconds, the model put commands into the background on its own and kept polling the output log 334 times. As a result, cost ballooned, reaching on average across five rounds about 12 times that of Freehand. By contrast, Freehand, on the same task, had the model itself set `timeout_s` and waited up to a maximum of 24 minutes in a single call.

:::figure[Trajectory that spontaneously split into 334 polling calls (crop of panel (c) of Figure 7 of the paper. Zeng et al., arXiv:2612.02442)]
![Diagram of the trajectory in which the model split execution into 334 polling calls](./slim-harness-fat-sandbox/fig7-panel-c.png)
:::

On the other hand, Claude Code, a practical product, already implements a background execution mechanism explicitly described in its [official documentation](https://code.claude.com/docs/en/tools-reference). When a command is run in the background in Claude Code, a background task ID is returned immediately. The user or the controlling side can list and stop tasks with `/tasks`, and individual stopping with `TaskStop` is also possible. Command output is written to a file, and the model checks the result by reading that file. In addition, when a foreground execution exceeds its timeout (2 minutes by default, up to 10 minutes), it is automatically moved to the background, except for commands that begin with `sleep`. The limit for background execution in unattended sessions is set at 30 minutes by default, and up to 2 hours at most.

In this way, there are three approaches to handling long running execution: interrupting with a fixed timeout (mini-swe-agent), waiting synchronously for a long time with `timeout_s` (Freehand), and managing execution as a background task (Claude Code).

### Three Implementations of the media Return Channel

Another thing that does not close with pure bash alone is the handling of multimodal data such as images and audio. In his blog post of November 1, 2026, Why Agents Are Soon Only Going to Have 1 Tool, Schmid points out that the shell can only return text on standard output (stdout). Because a command such as `cat screenshot.png` does not work when you want to see an image, bash harnesses have retrofitted separate tools such as `read` or `view_media`, he says. In the same blog, as part of Code Mode, a proposal is shown to call multimodal helpers such as `text()` / `image()` / `audio()` from inside `exec(code)`, but this is a conceptual proposal explicitly described as pseudocode, and it is not accompanied by measurements.

Implementations that incorporate a non text return path into a text oriented execution primitive fall broadly into three approaches.

The first is the **approach of adding one dedicated tool**. Schmid's `bash media` configuration in his talk corresponds to this. It basically consolidates everything into bash, while carving out image viewing alone with a `view media` tool. The increase in tools is kept to a minimum, and the model can receive images while keeping the existing tool calling interface.

The second is the **approach of inserting directly into the state side**. This is the method adopted by Freehand, which maintains only the single bash tool, and the model obtains visual information by encoding an image in base64 and writing it into `transcript.json` as a native image block. The purity of the tools is preserved, but in Freehand's implementation a time lag arises because reflection takes two turns, and, more importantly, it is tied to the strong premise discussed below, namely letting the model directly edit the conversation history file.

The third is the **approach of integrating it as a typed return from exec**. This is the idea, shown by Schmid as pseudocode in his Code Mode blog, of putting typed objects other than text, such as `image()` and `audio()`, directly onto the return channel to the model from a single execution environment. It is still at the conceptual proposal stage, but it is an approach that neither increases the number of tools nor depends on direct editing of the history file.

In this way, even after the harness has been stripped down, two primitives remain as design choices: how to control long running processing, and how to return non text data. And the self editing of `transcript.json` that Freehand assumed as the premise of the second approach is not just an interface device; it raises issues directly connected to agent safety and auditability.

## 3. The Price of Freedom: transcript Self-Editing and History Integrity

In this chapter, I check the paper's provisions and the specifications of current products, and present the issues that arise when bringing this into real operation.

One particularly distinctive part of Freehand's design is that it places the conversation history in the model's workspace as a `transcript.json` file in native format, and makes it possible for the model itself to rewrite it. Because the model can itself organize long logs and trial and error that are no longer needed, the working context can be kept small. And where this was effective was on the cost side, not the accuracy side. In the ablation that removed self management and replaced it with automatic compression at a 90% threshold, accuracy stayed the same while cost increased by 19% on Agents' Last Exam and by 7% on Terminal-Bench 4.

So, how are validation and safeguards in this mechanism specified? Checking the appendix of the Freehand paper, a formal condition is specified: the harness adopts the `transcript.json` changed by the model, but if the format is invalid or it is rejected by the API, it returns an error and sends it back. On the other hand, there is no explicit specification in the main text or the appendix about protection of roles (such as preventing alteration of user utterances or system instructions) or about preservation of an immutable log on the host side.

For the avoidance of doubt, the paper itself does not take safety issues lightly. Freehand's Impact Statement explicitly states that safety boundaries such as permissions and sandboxes should be borne by the execution environment, not by prompt rules, and the experiments were also conducted using isolated containers or VMs and scoped credentials. Its conclusion also raises combination with OS level sandboxes and permission systems as a future direction.

In addition, the fact that history preservation is not an external immutable log is the same in representative current CLI products. Checking primary specifications such as official documentation, Claude Code's transcript is stored locally in JSONL format at `~/.claude/projects/<project>/<session-id>.jsonl`, and its retention period can be changed and it can be deleted. Codex's state is also stored as local files (such as `history.jsonl`) under `CODEX_HOME` (by default `~/.codex`), and storage can be stopped or the files deleted. Both are files that are completed within the user's local environment, and neither is designed as a tamper proof external audit log.

When bringing this self editing into real operation, history integrity becomes an issue. Freehand's `transcript.json` self editing functioned as a cost reduction technique in a benchmark environment, but in real operation it needs to be redesigned to include not only work efficiency but also history preservation.

In a state where the model can edit its own context, it can summarize and delete past outputs for work efficiency, but history integrity is lost. If audit facts such as records of instructions, approvals, and execution, and the memory that the model references for its work, live together in the same file, at least two mechanisms are needed in real operation.

The first is **duplication into working memory (editable) and audit records (immutable)**. Even if the model is allowed to lighten its context, the inputs actually passed to the model, the commands executed, and the outputs returned need to be stored separately, as an append only immutable log on the host side or in external storage that the model cannot rewrite.

The second is **placing approval state outside the transcript**. If the state of which operations were permitted by the user depends only on the context of the conversation history, the boundary between history editing and rewriting on the one hand and approval on the other becomes ambiguous. Approval records and verification need to be separated out as host side state management independent of the history that the model can edit.

This duplication also has an implementation form positioned between the approach of letting the model directly edit the history file and threshold based automatic compression. It is a design that narrows the editing operations the model can call to operations with limited semantics: clear, which replaces old tool results with placeholders; compact, which summarizes history over a specified range; and checkpoint, which moves content to a file outside the context. In this form, the judgment of when to edit remains with the model, but the semantics of the operations and invariants, such as excluding turns that are to be protected from editing, can be enforced on the host side. There are also implementation examples of the duplication idea itself: Anthropic's context editing adopts a mechanism that rewrites only the view visible to the model, while leaving the complete history retained on the client side unmodified. On the other hand, precisely because operations are limited, operations that were not foreseen at design time, such as inserting an image block directly into the history as Freehand does, cannot be realized within this framework.

Attempts to replace threshold based automatic compression with model led management have also been validated one after another on the academic side in 2026. SelfCompact and CTXAgent validated approaches in which the model itself decides the timing and content of compression. NVIDIA's Letting Models Manage Their Own Context also validated model led context management, and also touched on the direction of partially reusing the KV cache for parts that do not change after editing.

However, one important limitation should also be kept in mind here. An immutable log is, after all, a means of post hoc detection for reliably verifying afterwards what happened, and an immutable log alone cannot prevent the model itself from taking its next action based on a mistaken premise as a result of the working history having been altered. In other words, an audit log that compensates for history integrity is important, but it cannot by itself guarantee safety at execution time. To contain the scope of damage from the actions themselves, a design that shifts responsibility to boundaries on the execution environment side (namely sandboxes, brokers, and permission enforcement mechanisms) and combines them is essential.

## 4. Where Responsibility Moves

If you remove dedicated tools, long behavioral rules, and per tool argument validation from a harness, the agent comes to act directly on the environment through a general purpose shell. What is happening at this point, as noted above, is not a passive chain reaction in which the sandbox got fatter because the harness got slimmer, but a shift of responsibility in which the decisions and enforcement of control that the harness side had implicitly taken on move to the execution environment and the surrounding infrastructure.

Here, I divide the decisions that have been given up (or are being forced to be reconsidered) into six areas. I then organize the enforcement mechanisms and where policies reside, together with the current state as seen from the primary specifications of current products and open source software, in a correspondence table.

| Decision that moves to the environment side | Enforcement mechanism | Where the policy resides | Current state |
| :----------------------------------------------- | :----------------------------------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| File system (deciding the scope of reading and writing) | OS isolation functions and kernel or VM mechanisms (Seatbelt, bubblewrap, Landlock LSM, gVisor, microVMs, etc.) | Harness settings and policy definitions by the environment or operator | Write isolation is progressing, centered on the working directory. On the other hand, issues in design remain on the reading side, such as Claude Code's default covering most of the machine, including `~/.ssh` |
| Network (deciding destinations) | Block direct egress, verify allowed domains via a proxy, or restrict communication at the kernel level | Allow lists and policies managed by the user or organization | Claude Code's sandboxed Bash and sandbox-runtime start empty by default or deny everything by default, with domains explicitly allowed. Codex is off by default. Deny by default is becoming established |
| Credentials (whether the model holds them) | A broker or egress gateway placed outside the sandbox injects credentials at communication time | Infrastructure and operator side (management of scope and destinations) | In local CLIs, credentials tend to sit alongside environment variables and local file references, while infrastructure implementations such as Agent Substrate, which do not hold credentials inside, are appearing |
| Time, resources, and state (timeouts, limits, and rollback) | Enforcement of timeouts and total budget limits, control of background execution, snapshots and restoration of the environment | Harness settings and lifecycle settings of the sandbox infrastructure | In local CLIs, functions on the harness side are central (Claude Code's background limits and checkpointing, although Bash side effects are out of scope). On the infrastructure side, agent-sandbox and Agent Substrate are starting to take this on |
| Records (records of what happened) | Host side or external immutable logs separated from working history | Operator or organization (retention period and audit requirements) | Both Claude Code and Codex store local JSONL files that can be deleted or stopped. Design that separates this out as an external immutable log is a future issue |
| Approval (who permitted it) | Approval gates and verification of approval state separated from editable history | User or organization approval policies (for example, `on-request`, etc.) | In current products, this remains in approval policies and permission modes on the harness side. In Codex, sandbox_mode and the approval policy are separated, and they are configured independently of the sandbox settings |

I will now look in detail at the current position for each area of the table, based on the results of checking the primary specifications.

### File System and Network: The Two Wheels of Isolation and Cautions on the Reading Side

File system and network isolation is the area where the shift of responsibility to the sandbox side has become most concrete. In its [official article](https://www.anthropic.com/engineering/claude-code-sandboxing) of October 20, 2025, Anthropic states to the effect that an effective sandbox requires isolation of both the file system and the network. With only one of the two, for example, files could be read but then sent externally, or communication could be stopped but important local files could still be destroyed, so the basic idea is to restrict both as a pair.

Looking at current CLI implementations, configurations that directly use OS isolation mechanisms are becoming standard. In Claude Code's sandboxed Bash ([official documentation](https://code.claude.com/docs/en/sandboxing)), Seatbelt is used on macOS, and bubblewrap and socat are used on Linux and WSL2. The network has no direct egress, and a proxy checks allowed domains, with the allowed domains empty in the initial state. The default for writes is limited to the working directory and a per user temporary area. On the other hand, what needs attention is the specification on the reading side: the official documentation explicitly states that the default for reading is most of the machine (including `~/.ssh` and similar).

Anthropic has also published [sandbox-runtime](https://github.com/anthropics/sandbox-runtime) as a Beta Research Preview. For arbitrary processes, it combines `sandbox-exec` or bubblewrap with a proxy type network filter to restrict the file system and the network. Its network design denies everything by default and explicitly allows the domains that are needed.

A similar configuration can also be confirmed in [Codex's official documentation](https://developers.openai.com/codex/concepts/sandboxing). On macOS it uses Seatbelt, and on Linux, in 0.115 it migrated to bwrap, with bwrap and seccomp as the defaults. `sandbox_mode` can be specified in three levels, `read-only`, `workspace-write`, and `danger-full-access`, and the network is off by default.

Furthermore, at the layer of containers, VMs, and kernel policies, there are also approaches such as NVIDIA OpenShell (transferred to the CNCF, with development proceeding at [ai-openshell/openshell](https://github.com/ai-openshell/openshell)), which applies policies for file access, system calls, and network connections at the kernel level. Landlock LSM and similar mechanisms are used for file system policies, and the execution form depends on the driver and can be chosen from Docker/Podman containers, Kubernetes Pods, and microVMs.

### Credentials: From Inside the Sandbox to an Outside Broker

Agent Substrate, whose public repository README states that it has reached 1.0, presents a clear architecture for the handling of credentials. Agent Substrate limits its isolation infrastructure to gVisor (`runsc`) or Cloud Hypervisor microVMs, and adopts a strict policy of not supporting ordinary Linux containers.

On top of that, it advocates a design that does not hold credentials inside the sandbox, and adopts a mechanism in which an egress gateway injects credentials outside the sandbox. Scoped credentials were also used in the experiments in the Freehand paper. With a configuration in which the credentials themselves are stripped away from the agent's execution space and injected on the gateway side at the network egress, even if arbitrary commands can be executed via the shell, the model or the process cannot read the raw values of secrets.

### Time, Resources, and State: From Per Tool Rollback to Environment Level Snapshots

Time, computational resources, and rollback of file state are an area where responsibility is right now in the process of moving from the harness side to the environment and infrastructure side.

An easy to understand example showing the current state of local CLIs is Claude Code's checkpointing ([official documentation](https://code.claude.com/docs/en/checkpointing)). Claude Code has a function to roll back working state, but what can be rolled back is limited to the conversation and the contents of files tracked by the file editing tools (retention is the most recent 100 items, about 30 days). Side effects from Bash commands are out of scope, and files changed only by Bash are not tracked.

Control of long running execution is also included in this area. The Claude Code background tasks seen in Chapter 2 (when foreground execution exceeds 2 minutes by default, up to 10 minutes, it is automatically moved to the background, and in unattended sessions there is a limit of 30 minutes by default, up to 2 hours) are an example of control of long running execution currently remaining as a function on the harness side. In contrast, on the infrastructure side, implementations that manage the lifecycle of the process and the environment itself are starting to grow.

For example, `agent-sandbox` for Kubernetes positions itself in its official repository README as a sandbox orchestrator, and provides a Sandbox CRD and a controller. It is a configuration in which the orchestrator takes on stable IDs, persistent storage, and lifecycle management such as creation, deletion, and pause/resume, while delegating low level isolation to Sandbox Runtimes such as gVisor and Kata Containers and managing Pods via RuntimeClass.

In addition, the Agent Substrate mentioned above has a function that snapshots the RAM and file system of an idle agent as a whole and restores it on request (that restoration takes less than 500ms is a claim stated in its README). As lifecycle management and snapshots at the environment level become available in this way, preservation and rollback of state, including Bash side effects, start to become realistic for the first time.

### Records and Approval: The Last Two Areas Still Remaining on the Harness Side

Records and approval, which correspond to the bottom two rows of the correspondence table, are areas that, in current local CLI products, still remain on the harness side and the local side.

Regarding records, both Claude Code's transcript and Codex's `history.jsonl` and similar files are managed as local files. Their storage locations are `~/.claude/projects/<project>/<session-id>.jsonl` and under `CODEX_HOME`, respectively. Both can be deleted or have storage stopped. A mechanism to forcibly separate them out as external immutable logs remains a future design issue, also in balance with the convenience of being a local development tool.

Regarding approval as well, it is implemented in current products as a function on the harness side. As in Codex's official documentation, `sandbox_mode` (the level of isolation) and the approval policy (such as `on-request`) are separated so that they can be set independently, and enforcement of isolation and obtaining human permission are organized with divided roles.

## 5. Discussion and Conclusion

Returning to the starting point of this article, the scope I set was the domain of frontier models combined with CLI and coding tasks. As the Freehand paper showed, for weaker models, structured procedures and dedicated tools on the harness side still play a role in supporting accuracy. Limited to frontier models, however, evidence is coming together that accuracy and cost can improve the more the harness gives up rules and dedicated tools decided in advance and moves toward a thin execution interface. That evidence comes from multiple lines: ablation experiments in a preprint before peer review, and talks and blogs.

When frontier models are assumed, the center of gravity of agent harness design is effectively shifting to environment design. What remains after the harness has been stripped down is a minimal interface, such as the task primitive for handling long running execution and the media return channel, and the responsibility for safety that had been embedded in the harness is shifting to the execution environment and the surrounding infrastructure. Based on the facts reported in the chapters in the first half, this redrawing of the boundary can be organized into three main issues.

First, control of long running execution is the point where a primitive that remains on the harness side connects with a boundary on the environment side. The dividing point here is the presence or absence of a formal lever. A formal lever refers to a primitive in which a task ID is returned at launch, execution can be joined with a wait for completion, and output and state can be obtained afterwards through a consistent procedure. The 334 polling calls in the mini-swe-agent case did not happen because the model was irrational; they can be read as an emergency measure to complete a task in an environment with no formal lever. The solution of opening up timeout_s and waiting synchronously for a long time, as in Freehand, and the asynchronous solution, such as Claude Code's background tasks, are different design decisions, but whichever is chosen, long running execution can only be handled safely when it is connected to lifecycle management on the environment side, as seen in Chapter 4 (enforcement of limits and snapshots).

Second, isolation needs to be designed to include not only writing but also the reading side. If the default for reading is broad, as in Claude Code's specification, there remains the possibility that secret keys and configuration files enter the model's context and go outside via a permitted network path. Credentials have the same structure. In a design centered on dedicated tools, it was possible to keep tokens from being shown to the model inside the tools, but the closer you move to general purpose bash, the more environment variables and configuration files come into the model's field of view, so the place where credentials are kept has no choice but to move to a broker or egress gateway outside the sandbox.

Third, responsibility for rollback also moves from the harness to the environment. The fact that Claude Code's checkpointing is limited to changes tracked by the file editing tools is not a defect of the product, but a structural boundary of a harness centered design. As the proportion of changes that occur as Bash side effects increases, rollback can no longer be captured by per tool hooks, and it moves to environment level snapshots.

On the other hand, for records and approval, some parts of the receiving side are not yet in place. Organizing the conditions for a good sandbox that can receive this shift of responsibility, they come together in the following six points.

If you summarize the form of a sandbox that satisfies these six conditions in a single diagram, it looks like the figure below. If you select an area, the corresponding elements are highlighted, and for each area of the correspondence table in Chapter 4, what is to be decided and the enforcement mechanism are displayed. If you select a scenario, you can follow the flow of data and operations in an animation.

<IdealSandboxDiagram />

- **Isolation**: Forcibly isolating both reading and writing of the file system, the network, and system calls, not by prompt rules but by mechanisms of the OS, the kernel, or microVMs.
- **Broker**: Not holding credentials inside the sandbox, and having an outside egress gateway or broker inject them at communication time, thereby cutting off leakage paths via the shell.
- **Resource limits**: Enforcing limits on execution time, computational resources, and total budget on the host side, while connecting to formal levers such as issuing task IDs, joining with wait, and consistently obtaining output and state, so that long jobs can be controlled without relying on forced polling.
- **Immutable logs**: Separately from the working memory that the model references and organizes for cost optimization, leaving the facts that were executed as audit records on the external or host side that cannot be rewritten by the model.
- **Rollback**: Snapshotting and being able to restore the file system and execution state as a whole, including Bash side effects, without depending on hooks of dedicated editing tools.
- **External approval**: Placing the judgment of approval and the retention of its state outside the system prompt and the editable transcript, and controlling operations that cross static isolation boundaries with an independent gate.

The harness becoming slimmer is itself a rational evolution for drawing out the abilities of frontier models. However, the lighter the harness becomes, the greater the weight of the design question of where to receive the model's freedom and from what point onward to have the environment enforce things. In the real operation of CLI and coding agents from now on, more than refining prompts and tool definitions, how to build a sandbox and surrounding infrastructure that satisfy these six conditions will become the central issue that determines safety.
