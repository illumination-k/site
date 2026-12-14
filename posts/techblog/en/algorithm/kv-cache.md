---
uuid: 0c210e72-ae96-42ab-a2fb-0acfad4ab316
title: "What Is KV Cache? Why Only Keys and Values Are Cached"
description: "KV cache explained: what is KV cache in LLM inference, why past keys and values are reused, why queries are not cached, and the memory cost."
category: algorithm
lang: en
tags:
  - ai-generated
  - llm
  - transformer
  - attention
created_at: 2026-12-10
updated_at: 2026-12-10
---

## TL;DR

- With causally masked self-attention, the representation at position $i$ is determined only by $x_1, \dots, x_i$. Adding more tokens later does not change past Keys and Values, so they can be saved and reused. That is the KV cache
- Queries are used only for the output of their own row, so they are not saved. This is why it is not called a "QKV cache"
- Despite the name, K and V are not a single bundled unit of data. They are stored as separate matrices. When writing, they are appended together at the same position; when reading, they are used separately, K to compute the weights and V to compute the weighted sum of the output
- With bidirectional attention, a new token changes the outputs at all past positions, and that change propagates to the K and V of the second layer onward. The cache therefore does not work
- In return, it consumes memory: the capacity is $2 L H_{kv} d_h T B b$ bytes. With long contexts or large batches, it becomes a bottleneck for inference

## Autoregressive Generation and the KV Cache

Large language models (LLMs) generate text one token at a time. They append each generated token to the end of the input and run the model again to predict the next token, in an autoregressive loop. Implemented naively, this reruns the model over all previous tokens at every step, repeating the same computation for past tokens over and over.

The **KV cache** avoids this duplication by saving the Keys and Values computed by the attention mechanism and reusing them at the next step. It is a basic optimization used by almost every LLM inference engine, and it affects both generation speed and memory usage.

The animation below shows a small model with 1 layer, 1 head, and $d = 4$ generating 8 tokens. All the values shown are actually computed values. Watch how the $q$ of each new row disappears once it has been used, while $k$ and $v$ grow to the right as saved columns. If you switch to "no cache", you can see that recomputing past $q, k, v$ every time only ever produces the same values.

The rows and columns of the table are arranged to match the orientation of $\operatorname{softmax}(QK^\top)V$. Each row has $q_i$ and the output $h_i$, the top of each column has the saved $k_j$ and $v_j$, and each intersection is the weight $a_{ij}$ computed from $q_i \cdot k_j$. Adding up the $v$ values above, weighted row by row, gives $h_i$ at the right end. The "q · k" and "softmax" steps that create the weights frame only the columns of $K$, while the "weighted sum" step frames only the columns of $V$.

When a new token arrives, one row is added at the bottom and one column is added on the right. The × marks in the upper right are the causal mask, blocking the cells where the $q$ of an upper row would refer to the new column's $k_t, v_t$. Because of this, once the output $h_i$ of an upper row is decided, it never changes. If you switch to "bidirectional", the × marks disappear, the $q$ of the upper rows also reads the new column, and the outputs $h_i$ change as well. The $k, v$ of this layer are determined only by the inputs $x_j$, so they do not change even with bidirectional attention. However, the $k, v$ of the next layer, which takes $h_i$ as its input, have to be recomputed.

<KvCacheAnimator />

## A Quick Review of Attention

Let the representations of the input token sequence be $x_1, \dots, x_n \in \mathbb{R}^{d}$. Each token is projected with three weight matrices to create a Query, a Key, and a Value.

$$
q_i = x_i W_Q,\qquad k_i = x_i W_K,\qquad v_i = x_i W_V
$$

Arranging these as rows gives the matrices $Q, K, V$, and the self-attention of a decoder can be written as follows.

$$
\operatorname{Attention}(Q, K, V) = \operatorname{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}} + M\right) V
$$

$M$ is the causal mask, defined as follows.

$$
M_{ij} = \begin{cases} 0 & (j \le i) \\ -\infty & (j > i) \end{cases}
$$

Thanks to this mask, the token at position $i$ never refers to tokens after it. The upper triangle of the matrix becomes $-\infty$, and the weights after softmax become 0.

## What One Generation Step Needs

At step $t$ of autoregressive generation, only the output $o_t$ of the last token $x_t$ is needed to predict the next token. Writing out only row $t$ of the attention matrix gives the following.

$$
o_t = \sum_{i=1}^{t} a_{ti} v_i
\qquad
a_{ti} = \frac{\exp\!\left(q_t \cdot k_i / \sqrt{d_k}\right)}{\sum_{j=1}^{t} \exp\!\left(q_t \cdot k_j / \sqrt{d_k}\right)}
$$

This formula shows what the computation at step $t$ needs.

- For Queries, only the current token's $q_t$. Past $q_1, \dots, q_{t-1}$ are never used again
- For Keys and Values, everything from position 1 to $t$ is needed
- However, $k_i, v_i \ (i < t)$ were already computed in previous steps, and their values do not change

So we save $k_i, v_i$ and append only the new token's pair at the end. That is the KV cache.

$$
K^{(t)} = \begin{bmatrix} K^{(t-1)} \\ k_t \end{bmatrix},\qquad V^{(t)} = \begin{bmatrix} V^{(t-1)} \\ v_t \end{bmatrix}
$$

$$
o_t = \operatorname{softmax}\!\left(\frac{q_t K^{(t)\top}}{\sqrt{d_k}}\right) V^{(t)}
$$

Queries are not cached because no computation anywhere uses a past Query. This is why it is called a "KV cache" and not a "QKV cache".

### K and V Are Stored Separately

The name "KV cache" makes it look as if K and V are stored as a single pair. In fact, as the formulas above show, $K^{(t)}$ and $V^{(t)}$ are separate matrices, and each layer and each head keeps an independent cache for K and a cache for V. The 2 at the start of the memory formula given later accounts for these two caches.

- Writing is done together. The same input $h_t$ is multiplied by $W_K$ and $W_V$ to create $k_t, v_t$, and each is appended to the end of its own cache (at position $t$)
- Reading is done separately. K is used only when creating the scores $q_t K^{(t)\top}$, and V is used only when multiplying by the weights and summing. This is why the framed region moves between "q · k" and "weighted sum" in the opening animation
- The only thing connecting $k_i$ and $v_i$ is the subscript, the position $i$. The weight $a_{ti}$ determined by $k_i$ is applied to the $v_i$ at the same position

That their contents are independent also shows up in differences in dimensions and handling. In the original Transformer, the Key dimension $d_k$ and the Value dimension $d_v$ are separate parameters. The RoPE rotation is likewise applied only to Queries and Keys, not to Values.

### Why Past k and v Do Not Change

For a single layer this is obvious, since $k_i = x_i W_K$ is determined by $x_i$ alone. With multiple layers, the causal mask means that the hidden state $h_i^{(\ell)}$ at position $i$ in layer $\ell$ depends only on $x_1, \dots, x_i$. Even as more tokens are added after it, $h_i^{(\ell)}$ does not change, and neither does $k_i^{(\ell)} = h_i^{(\ell-1)} W_K^{(\ell)}$ built from it. Positional embeddings such as RoPE are also determined by position $i$, so a Key can be saved as is after the rotation has been applied.

## Why It Does Not Work with Bidirectional Attention

Encoders such as BERT do not use a causal mask, and each position refers to all tokens before and after it (bidirectional attention). In this case the KV cache does not work. However, the reason is not that "the projections that create k, v change".

### The k, v of the First Layer Do Not Change Even with Bidirectional Attention

The Keys of the first layer are just the embeddings multiplied by a weight matrix. Even with bidirectional attention, $k_i^{(1)} = x_i W_K^{(1)}$ is determined by $x_i$ alone and does not change when tokens are added. What does differ is the attention output computed using those k, v.

### What Changes Is the Attention Output

With bidirectional attention, the output at position $i$ is a sum over all positions. With $n$ tokens, it can be written as follows.

$$
h_i^{[n]} = \frac{1}{Z_i^{[n]}} \sum_{j=1}^{n} e^{s_{ij}}v_j
$$

$$
Z_i^{[n]} = \sum_{j=1}^{n} e^{s_{ij}},\qquad s_{ij} = \frac{q_i \cdot k_j}{\sqrt{d_k}}
$$

When the $(n+1)$-th token is added here, a new term enters the denominator of the softmax for row $i$, and $v_{n+1}$ is added to the sum as well.

$$
h_i^{[n+1]} = \frac{Z_i^{[n]}h_i^{[n]} + e^{s_{i,n+1}}v_{n+1}}{Z_i^{[n]} + e^{s_{i,n+1}}}
$$

All the existing weights shrink by the same proportion, and $h_i$ is pulled toward $v_{n+1}$ by the freed amount. In other words, a new token gradually changes the representations of all past positions. With a causal mask, the sum only runs up to $j \le i$, so the term with $j = n+1 > i$ never enters, and $h_i$ does not change.

### The Change Propagates to Higher Layers

The Keys and Values of the second layer are created from the outputs of the first layer.

$$
k_i^{(2)} = h_i^{(1)} W_K^{(2)},\qquad v_i^{(2)} = h_i^{(1)} W_V^{(2)}
$$

If $h_i^{(1)}$ changes, then $k_i^{(2)}, v_i^{(2)}$ change too. Any k, v saved for the second layer onward become stale values the moment a new token arrives.

For the first layer alone, the update formula above would suffice. By keeping $q_i, Z_i, h_i$ for each position, the update costs $O(d)$ per position (the same idea as online softmax). In the second layer, however, the $k_j^{(2)}$ used to create the scores $s_{ij}$ have all changed, so this update method cannot be used either. In the end, every time a new token arrives, all positions in all layers have to be recomputed.

### Checking with a Small Model

We extend the small model used in the opening animation to 2 layers and compare the causal mask against bidirectional attention. For simplicity, the FFN and normalization are omitted and only residual connections are included, and the second layer uses the same weights as the first layer. We computed the second-layer Key $k_1^{(2)}$ at position 1 ("The"), once with input up to the 4th token and once after adding the 5th token.

| Attention     | Point in time | $k_1^{(2)}$                   |
| ------------- | ------------- | ----------------------------- |
| Causal        | 4 tokens      | `(-0.81, -0.96, 0.08, -0.49)` |
| Causal        | 5 tokens      | `(-0.81, -0.96, 0.08, -0.49)` |
| Bidirectional | 4 tokens      | `(0.43, -0.30, 0.58, -0.58)`  |
| Bidirectional | 5 tokens      | `(0.64, -0.19, 0.55, -0.52)`  |

With the causal mask, the value stays the same even after the 5th token is added, while with bidirectional attention it changes. The first-layer $k_1^{(1)}$ is `(0.27, -0.49, 0.27, -0.35)` and does not change in either case. Even so, with bidirectional attention the value changes in the second layer.

### Why Encoders Get Away with It

- Encoders such as BERT only process the entire input at once; they do not run inference repeatedly while extending the input one token at a time. There is simply no situation where reuse would apply
- In encoder-decoder models such as T5, the encoder outputs are fixed once the input is decided. The K, V used by the decoder's cross-attention only need to be created once from them. The decoder's own self-attention is causally masked, so the ordinary KV cache can be used there
- In diffusion language models such as LLaDA, which generate text with bidirectional attention, this problem applies exactly as described. Because an exact cache cannot be used, methods such as Fast-dLLM have been proposed that reuse K, V approximately, exploiting the fact that they change little between steps

## Computational Complexity

In the small model from the opening animation, with a cache the k, v computation is one pair per step, so the cumulative total is proportional to the number of generated tokens. Without a cache, step $t$ computes $t$ pairs, so the cumulative total up to generating $n$ tokens is $n(n+1)/2$ pairs. In both modes, the output $o_t$ has the same value.

Let the model dimension be $d$, and compare the computation per layer at step $t$. Without a cache, the entire prefix of length $t$ is forwarded again. That requires $t$ copies of the per-token matrix multiplications, such as the projections and the FFN, and $O(t^2)$ attention score computations.

|               | Computation at step $t$ | Total for generating $n$ tokens |
| ------------- | ----------------------- | ------------------------------- |
| No cache      | $O(t d^2 + t^2 d)$      | $O(n^2 d^2 + n^3 d)$            |
| With KV cache | $O(d^2 + t d)$          | $O(n d^2 + n^2 d)$              |

The cache eliminates the matrix multiplications for past tokens entirely. The $O(td)$ of attention, on the other hand, remains. A new token has to refer to all past tokens, so the longer the context, the slower generation becomes per token.

## Memory Usage

In exchange for reducing computation, the KV cache uses memory. The symbols are as follows.

- $L$: number of layers
- $H_{kv}$: number of KV heads
- $d_h$: head dimension
- $T$: sequence length
- $B$: batch size
- $b$: bytes per element

The capacity can be expressed by the following formula. The leading 2 accounts for the two caches, K and V.

$$
\text{KV cache size} = 2 \cdot L \cdot H_{kv} \cdot d_h \cdot T \cdot B \cdot b \ \ \text{[bytes]}
$$

For example, running Llama 2 7B ($L = 32,\ H_{kv} = 32,\ d_h = 128$) in fp16 gives $2 \cdot 32 \cdot 32 \cdot 128 \cdot 2 = 524{,}288$ bytes (512 KiB) per token. At 4096 tokens that is 2 GiB per sequence, and at batch 8 it is 16 GiB (about 17.2 GB), exceeding the model weights themselves, which are about 13.5 GB.

<KvMemoryCalculator />

Because it grows in proportion to sequence length and batch size, on inference servers that handle long contexts or serve many requests at once, the KV cache occupies most of the GPU memory. In many cases, this memory is what sets the upper limit on the number of requests that can be processed simultaneously.

## Prefill and Decode

LLM inference splits into two phases with different characteristics.

- In Prefill, all the prompt tokens are processed at once, computing the K, V of each and filling the cache. Matrix by matrix products are central, and the GPU's compute performance tends to be the bottleneck (compute-bound)
- In Decode, one token is generated per step. Matrix by vector products are central, and at every step the weights and the entire KV cache have to be read from memory, so memory bandwidth is the bottleneck (memory-bound)

In one Decode step, $2 \cdot L \cdot H_{kv} \cdot d_h \cdot t \cdot b$ bytes of the entire cache are read per sequence ($B$ times that for the whole batch), while very little computation is performed. Making the KV cache smaller both saves memory capacity and speeds up Decode.

## Techniques for Shrinking the KV Cache

- MQA and GQA share the K, V heads across multiple Query heads, reducing $H_{kv}$. MQA sets $H_{kv} = 1$, while GQA uses a value between 1 and the number of Query heads. In Llama 3.1 8B, there are 8 KV heads against 32 Query heads, so the cache needs only 1/4 of the MHA size
- KV cache quantization stores the cache in fp8 or int8, reducing $b$
- PagedAttention allocates the cache in fixed-length blocks, eliminating waste from sequence length estimates and external fragmentation, and confining internal fragmentation to within the final block. It can also share a common prefix across multiple requests. It was introduced in vLLM
- Sliding Window Attention restricts attention to only the most recent $W$ tokens, capping the cache at $W$ tokens' worth
- MLA (Multi-head Latent Attention) compresses K, V into low-dimensional latent vectors, caches those, and reconstructs them when needed. Rather than holding K and V separately, it stores the latent vector that both derive from (plus a small shared Key for RoPE), which is a different idea from the KV caches covered so far. At inference time, the projections used for reconstruction (the up-projections) can be absorbed into the weights on the Query side or the output side, so computation is possible without explicitly reconstructing K, V. It was introduced in DeepSeek-V2

## Summary

- With causally masked self-attention, the Keys and Values of past tokens do not change even as more tokens follow
- Saving and reusing them is the KV cache, and it removes the matrix multiplications for past tokens from the computation of each generation step
- In return, it uses $2 L H_{kv} d_h T B b$ bytes of memory, and with long contexts or large batches this becomes the constraint on inference
- With bidirectional attention, a new token changes the outputs at all past positions, and that effect propagates to the K, V of higher layers, so the cache does not work

## References

- Vaswani et al. (2017). [Attention Is All You Need](https://arxiv.org/abs/1706.03762).
- Shazeer (2019). [Fast Transformer Decoding: One Write-Head is All You Need](https://arxiv.org/abs/1911.02150).
- Pope et al. (2022). [Efficiently Scaling Transformer Inference](https://arxiv.org/abs/2211.05102).
- Ainslie et al. (2023). [GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints](https://arxiv.org/abs/2305.13245).
- Kwon et al. (2023). [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180).
- DeepSeek-AI (2024). [DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model](https://arxiv.org/abs/2405.04434).
- Devlin et al. (2018). [BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding](https://arxiv.org/abs/1810.04805).
- Raffel et al. (2019). [Exploring the Limits of Transfer Learning with a Unified Text-to-Text Transformer](https://arxiv.org/abs/1910.10683).
- Nie et al. (2025). [Large Language Diffusion Models](https://arxiv.org/abs/2502.09992).
- Wu et al. (2025). [Fast-dLLM: Training-free Acceleration of Diffusion LLM by Enabling KV Cache and Parallel Decoding](https://arxiv.org/abs/2505.22618).
