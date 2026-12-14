---
uuid: 394cb7ac-a95e-481b-9ece-c1410f5582df
title: "Self-Improving Agents as a Bandit Problem: Huxley-Gödel Machine"
description: "Reading the Huxley-Gödel Machine: self-improving agents framed as a multi-armed bandit problem, and the CMP metric that links scores to self-improvement."
category: algorithm
lang: en
tags:
  - ai-generated
  - algorithm
  - reinforcement-learning
  - llm
  - paper-reading
created_at: 2026-06-06
updated_at: 2026-06-06
---

## TL;DR

- The [Huxley-Gödel Machine (HGM)](https://arxiv.org/abs/2510.21614) is a study of a "self-improving coding agent" that grows stronger by rewriting its own code.
- Its predecessor, the Darwin Gödel Machine (DGM), follows the strategy of "preferentially modifying the agents with the highest benchmark scores," but this overlooks the **Metaproductivity-Performance Mismatch** (the gap between short-term performance and long-term self-improvement ability).
- HGM formulates self-improvement as **tree search, that is, an infinite-armed bandit problem**, and selects nodes not by individual scores but by **CMP (Clade-Metaproductivity, the reach of a lineage including its descendants)**.
- For node selection it combines **Thompson Sampling** and **UCB-Air**, and it achieved human-level coding performance on SWE-bench Verified and Polyglot.
- This article provides an interactive visualization that lets you experience the "performance trap," the heart of the paper.

## Background: self-improving agents and the "performance trap"

There is a lineage of self-improvement research in which an LLM agent rewrites its own code to become smarter. To understand HGM, it helps to first grasp the assumptions and limits of that lineage.

### The Gödel Machine: theoretically optimal but not implementable

The original [Gödel Machine](https://en.wikipedia.org/wiki/G%C3%B6del_machine) (Schmidhuber, 2003) is a self-improving machine based on the principle that it rewrites itself **only when it can prove** that the rewrite will certainly increase its expected long-term utility. Because it carries the guarantee of a proof, it is theoretically optimal, but formally proving the effect of a modification on a real problem is difficult, so it cannot be implemented as is.

### Darwin Gödel Machine and SICA: an approximation biased toward high scores

Recent work such as DGM and SICA therefore relies on **empirical benchmark scores** instead of proofs. Concretely, they keep an archive of agents and perform evolutionary search that "tries self-modification preferentially starting from the agents with the highest benchmark scores." This needs no proofs and is practical, but it hides a pitfall.

### What is the Metaproductivity-Performance Mismatch?

The problem is that **a high score today and how strong the descendants that an agent can produce in the future are two different things**. The paper calls this the **Metaproductivity-Performance Mismatch**.

- A high-scoring agent may produce only descendants with low productivity, descendants that barely improve when modified.
- Conversely, an agent with a low score today may become the starting point of a promising lineage that takes off once modifications accumulate.

If, like DGM, you chase only the "currently best individuals," you miss promising but unremarkable lineages of the second kind. This is the "performance trap." HGM's contribution is that it **quantified** this trap and provided a selection criterion that avoids it.

## Formulating self-improvement as a multi-armed bandit

HGM first organizes the self-improvement process as tree search.

### Archive, action space, and policy

Let $\mathcal{T}_t$ be the agent archive (search tree) at iteration $t$. At each iteration, the policy $\pi$ chooses one of the following two actions.

$$
\mathcal{A}_t = \mathcal{M}_t \cup \mathcal{V}_t
$$

- $\mathcal{M}_t = \{ m_a : a \in \mathcal{T}_t \}$: **modify (expand)** an existing agent $a$ to create a new child node.
- $\mathcal{V}_t = \{ v_a \}$: **additionally evaluate (evaluate)** an existing agent $a$ to refine the estimate of its score.

In other words, at every step the structure chooses between "growing a new branch" and "determining how good the existing branches are."

### Why an "infinite-armed bandit"?

This choice is exactly a multi-armed bandit. Each agent is an "arm," and modifying or evaluating it corresponds to "pulling an arm." However, because modification can create new agents (new arms) without limit, the number of arms is not fixed, which makes it an **infinite-armed bandit**.

The trade-off here is the classic bandit conflict between exploration and exploitation.

- Exploitation (evaluate): evaluate the agents that currently look promising, in the direction of deepening your confidence.
- Exploration (expand): go and create descendants you have not seen yet.

### A review of classic bandit policies

Before reading HGM's selection rules, let us briefly review the classic bandit policies they build on. Let $\hat{\mu}_a$ be the estimated reward of arm $a$, $n_a$ the number of times it has been selected, and $t$ the total number of steps.

- $\varepsilon$-greedy: with probability $1-\varepsilon$ it selects $\arg\max_a \hat{\mu}_a$, and with probability $\varepsilon$ it explores at random. It is simple, but its exploration tends to be directionless.
- UCB1: it selects the arm with the largest upper bound $\hat{\mu}_a + \sqrt{\frac{2 \ln t}{n_a}}$, which adds an uncertainty bonus. The less an arm has been pulled, the larger its bonus, so exploration follows a principle.
- Thompson Sampling: it holds each arm's reward distribution as a posterior distribution, draws one sample from it, and selects the arm with the largest sample. For Bernoulli rewards, the posterior is $\mathrm{Beta}(1 + \text{successes}, 1 + \text{failures})$.

As described below, HGM uses Thompson Sampling and the UCB family of ideas for different purposes.

## CMP: measuring self-improvement ability by lineage (clade)

Now to the main topic. HGM evaluates agents not by "individual scores" but by "the reach of a lineage."

### Definitions of GMP and CMP

First, as a point of comparison, define **Global Metaproductivity (GMP)**, which measures the utility of the agent that is ultimately selected. $\mathcal{T}_B$ is the final search tree once the budget $B$ has been spent, and $U(\cdot)$ is the utility (the final benchmark performance).

$$
\mathrm{GMP}_\pi(\mathcal{T}, a) = \mathbb{E}_{\mathcal{T}_B \sim p_\pi(\cdot \mid \mathcal{T}, a)}\Big[\, U\big(\arg\max_{a' \in \mathcal{T}_B} \mathrm{Score}_\pi(a')\big) \Big]
$$

What HGM actually uses is **CMP (Clade-Metaproductivity)**. $C(\mathcal{T}_B, a)$ refers to "agent $a$ and all of its descendants," that is, the **clade (lineage)**.

$$
\mathrm{CMP}_\pi(\mathcal{T}, a) = \mathbb{E}_{\mathcal{T}_B \sim p_\pi(\cdot \mid \mathcal{T}, a)}\Big[\, \max_{a' \in C(\mathcal{T}_B, a)} U(a') \Big]
$$

The key is the $\max_{a' \in C(\mathcal{T}_B, a)}$ part. It evaluates not the score of agent $a$ itself, but **the performance of the best agent that can ultimately be obtained from the whole lineage if you keep investing in $a$**. The object it looks at is fundamentally different from DGM's "current individual score."

### The estimator

Of course, the performance of future descendants is not known in advance. HGM therefore estimates CMP from the numbers of successful and failed trials accumulated within the clade.

$$
\widehat{\mathrm{CMP}}(a) = \frac{n^{C}_{\mathrm{success}}(a)}{n^{C}_{\mathrm{success}}(a) + n^{C}_{\mathrm{failure}}(a)}
$$

Here the success and failure counts are **summed over the whole clade**, as in $n^{C}_{\mathrm{success}}(a) = \sum_{a' \in C(a)} n_{\mathrm{success}}(a')$. The intuition is that when a descendant solves a benchmark task, the credit propagates back up to its ancestors as well. This correctly rates highly an ancestor that is "weak now but has produced promising descendants."

In Table 1 of the paper, the estimators used by DGM and SICA correlate only weakly with empirical CMP, at 0.28 to 0.44, whereas HGM's estimator achieves 0.51 to 0.78, showing that it actually mitigates the Mismatch.

### Experience it interactively: CMP vs. individual scores

This can be hard to grasp from words alone, so I prepared a figure you can actually play with. On a self-improvement tree, it contrasts each agent's **individual score $U$** (the value DGM looks at) with the **best reach of its clade, CMP** (the value HGM estimates).

- Blue dotted ring: the DGM style (select the node with the **maximum individual score**)
- Orange solid ring: the HGM style (select the node with the **maximum CMP**)
- Pale nodes: descendants that appear only once you invest (potential reach that is invisible at decision time)

Clicking a node lets you edit its score. Try confirming how the DGM style and the HGM style choose different nodes, and how a difference (regret) arises in the final reach.

<CmpTree />

In the "Mismatch scenario," the DGM style, which invests in the high-scoring $B$ ($U=0.80$), hits a ceiling, while the HGM style, which invests in the seemingly weak $C$ ($U=0.25$), draws the winning descendant $C2$ ($U=0.95$). Looking only at performance, you miss the most promising lineage. If you move the scores around and compare with the "aligned scenario," you can also see that the Mismatch does not always occur, and that CMP is effective precisely when there is a structure in which the two diverge.

## HGM's policy design

Once the CMP metric is fixed, all that remains is to use it to grow the search tree efficiently. HGM combines three policies. $\tau$ is a scaling coefficient.

### Expansion policy: Thompson Sampling with the clade's Beta distribution

Which agent to **modify (expand)** is decided by Thompson Sampling from a Beta distribution based on the clade's counts. Because it uses the clade's successes and failures, lineages with high CMP become more likely to be selected.

$$
a^{*} \sim \mathrm{TS}\Big\{ \big( \tau(1 + n^{C}_{\mathrm{success}}(a)),\; \tau(1 + n^{C}_{\mathrm{failure}}(a)) \big) \;\big|\; a \in \mathcal{T}_t \Big\}
$$

### Evaluation policy: Thompson Sampling with the individual's Beta distribution

Which agent to **additionally evaluate (evaluate)** uses the successes and failures of the **individual**, not the clade. Since the purpose is to refine the score estimate of each individual agent, individual statistics are the appropriate choice here.

$$
a^{*} \sim \mathrm{TS}\Big\{ \big( \tau(1 + n_{\mathrm{success}}(a)),\; \tau(1 + n_{\mathrm{failure}}(a)) \big) \;\big|\; a \in \mathcal{T}_t \Big\}
$$

### Selection policy: expand or evaluate?

Whether to grow a new branch (expand) or to assess an existing branch (evaluate) is decided according to **UCB-Air**, the standard approach for infinite-armed bandits. Concretely, it expands once the number of expansions so far, $N_t^{\alpha}$, reaches or exceeds the size of the archive, $|\mathcal{T}_t|$ (with $\alpha = 0.6$).

$$
N_t^{\alpha} \ge |\mathcal{T}_t| \;\Rightarrow\; \text{expand}
$$

This strikes a balance: as the archive grows, it slows the pace of new exploration and redirects resources to evaluating the arms already at hand.

### Final agent selection

After the budget is spent, which agent should be returned as the final deliverable? At this stage, what matters is not the clade statistics but the reliability of the individual. Using the regularized incomplete beta function $I_\epsilon$, it selects the agent with the maximum upper $\epsilon$-percentile confidence in its score.

$$
\arg\max_{a \in \mathcal{T}_B} I_\epsilon\big( 1 + n_{\mathrm{success}}(a),\; 1 + n_{\mathrm{failure}}(a) \big)
$$

The division of roles is this: during search, attack with CMP on "lineages that might transform," and at final delivery, conservatively choose an "individual that is reliably strong."

## Theoretical backing: the CMP oracle and the Gödel Machine

HGM is not just a heuristic; it has theoretical backing. Theorem 1 of the paper shows that, under certain assumptions (Assumption 1), **"if you have access to a CMP oracle, that is sufficient to implement a Gödel Machine."**

Intuitively, CMP is "the best performance reachable if you keep investing in this lineage," so if you keep selecting the node with maximum CMP, you can in principle follow the optimal self-improvement path. HGM approximates this oracle with clade-level statistics, and in doing so approaches the unimplementable Gödel Machine in a realistic form. The origin of its name lies here too (in contrast to Darwin, which emphasizes evolution, HGM is named after [Huxley](https://en.wikipedia.org/wiki/Julian_Huxley)).

## Results and impressions

HGM surpassed previous methods on both the SWE-bench Verified and Polyglot benchmarks and achieved human-level coding performance. It was also reported that the resulting agents transferred well to other coding datasets.

What I personally found interesting is the observation that the seemingly sound strategy of "maximizing the score in front of you" falls into a local optimum in the multistage context of self-improvement. This is exactly the same pattern as the failure of myopic greedy policies in reinforcement learning, and it is elegantly solved by the idea of "making the clade, not the individual, the unit of credit assignment." The CMP estimator, which adds descendants' successes back up to their ancestors, can also be read as a generalization of the value backup in Monte Carlo tree search (MCTS) to a phylogenetic tree.

On the other hand, because the CMP estimate depends entirely on the accumulated trial counts, the instability of the estimate in the early stages of search, when samples are scarce, and the computational cost (you have to keep evaluating many agent candidates) are likely to matter in real operation. For those aspects, I would like to go back to the experimental setup of the original paper.

## Conclusion

HGM was, at its core, a reframing of the problem: "formulating the search of a self-improving agent as a credit assignment problem over clades on an infinite-armed bandit." The more familiar you are with multi-armed bandits and MCTS, the more naturally the idea of CMP should land.

For this article's visualization, I implemented my own SVG so that you can run, by hand, the "performance trap" that Figure 1 of the paper wants to convey. I hope you will move the scores around and experience the structure in which the DGM style and the HGM style diverge in their choices.

- Paper: [Huxley-Gödel Machine: Human-Level Coding Agent Development by an Approximation of the Optimal Self-Improving Machine (arXiv:2510.21614)](https://arxiv.org/abs/2510.21614)
