---
uuid: 0c210e72-ae96-42ab-a2fb-0acfad4ab316
title: "¿Qué es la caché KV? Por qué solo se guardan Key y Value"
description: "La caché KV explicada: cómo funciona en la inferencia de LLM, por qué se reutilizan Key y Value, por qué no se guarda Query y cuánta memoria consume."
category: algorithm
lang: es
tags:
  - ai-generated
  - llm
  - transformer
  - attention
created_at: 2026-12-10
updated_at: 2026-12-10
---

## TL;DR

- En la autoatención con máscara causal, la representación de la posición $i$ queda determinada solo por $x_1, \dots, x_i$. Aunque después se añadan más tokens, los Key y Value del pasado no cambian, así que se pueden guardar y reutilizar. Eso es la caché KV
- Query solo se usa para la salida de su propia fila, por lo que no se guarda. Por eso no se habla de una "caché QKV"
- Contra lo que sugiere el nombre, K y V no forman un único bloque de datos, sino que se guardan como matrices separadas. Al escribir, se añaden juntos en la misma posición; al leer, se usan por separado: K para calcular los pesos y V para la suma ponderada de la salida
- En la atención bidireccional, un token nuevo cambia las salidas de todas las posiciones anteriores, y ese cambio se propaga a los K y V a partir de la segunda capa. Por tanto, la caché no funciona
- A cambio, consume memoria: su capacidad es de $2 L H_{kv} d_h T B b$ bytes. Con contextos largos o lotes grandes, se convierte en un cuello de botella para la inferencia

## Generación autorregresiva y caché KV

Los grandes modelos de lenguaje (LLM) generan el texto token a token. El bucle autorregresivo (autoregressive) consiste en añadir el token generado al final de la entrada y pasar de nuevo el modelo para predecir el token siguiente. Con una implementación ingenua, en cada paso habría que volver a pasar por el modelo todos los tokens anteriores, repitiendo una y otra vez el mismo cálculo para los tokens del pasado.

La **caché KV** evita esa duplicación guardando los Key y Value calculados por el mecanismo de atención (attention) y reutilizándolos en el paso siguiente. Es una optimización básica que usan casi todos los motores de inferencia de LLM y que condiciona tanto la velocidad de generación como el consumo de memoria.

La siguiente animación muestra el proceso de generación de 8 tokens con un modelo pequeño de 1 capa, 1 cabezal y $d = 4$. Todos los valores que se muestran son valores calculados de verdad. Fíjate en cómo el $q$ de cada fila nueva desaparece cuando termina de usarse, mientras que $k$ y $v$ crecen hacia la derecha como columnas guardadas. Si cambias a "sin caché", verás que, aunque los $q, k, v$ del pasado se recalculen cada vez, solo pueden dar los mismos valores.

Las filas y columnas de la tabla están dispuestas siguiendo la orientación de $\operatorname{softmax}(QK^\top)V$. Cada fila contiene $q_i$ y la salida $h_i$; en la parte superior de cada columna están los $k_j$ y $v_j$ ya guardados, y cada intersección es el peso $a_{ij}$ calculado a partir de $q_i \cdot k_j$. Si en cada fila se suman los $v$ de arriba con sus pesos, se obtiene el $h_i$ del extremo derecho. Los pasos "q · k" y "softmax", que crean los pesos, enmarcan solo las columnas de $K$, mientras que el paso de la "suma ponderada" enmarca solo las columnas de $V$.

Cuando llega un token nuevo, se añade una fila abajo y una columna a la derecha. Las × de la esquina superior derecha son la máscara causal, que bloquea las celdas en las que el $q$ de una fila superior haría referencia a los $k_t, v_t$ de la columna nueva. Por eso, una vez fijada, la salida $h_i$ de una fila superior ya no cambia. Si cambias a "bidireccional", las × desaparecen, el $q$ de las filas superiores también lee la columna nueva y las salidas $h_i$ cambian. Los $k, v$ de esta capa dependen solo de las entradas $x_j$, así que no cambian ni siquiera con atención bidireccional. Sin embargo, los $k, v$ de la capa siguiente, que recibe $h_i$ como entrada, sí hay que recalcularlos.

<KvCacheAnimator />

## Repaso del mecanismo de atención

Sean $x_1, \dots, x_n \in \mathbb{R}^{d}$ las representaciones de la secuencia de tokens de entrada. Cada token se proyecta con tres matrices de pesos para crear Query, Key y Value.

$$
q_i = x_i W_Q,\qquad k_i = x_i W_K,\qquad v_i = x_i W_V
$$

Si se disponen como filas, se obtienen las matrices $Q, K, V$, y la autoatención de un decodificador se puede expresar con la siguiente fórmula.

$$
\operatorname{Attention}(Q, K, V) = \operatorname{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}} + M\right) V
$$

$M$ es la máscara causal (causal mask), definida así:

$$
M_{ij} = \begin{cases} 0 & (j \le i) \\ -\infty & (j > i) \end{cases}
$$

Gracias a esta máscara, el token de la posición $i$ deja de hacer referencia a los tokens posteriores a él. El triángulo superior de la matriz se convierte en $-\infty$ y los pesos tras la softmax pasan a ser 0.

## Qué se necesita para un paso de generación

En el paso $t$ de la generación autorregresiva basta con la salida $o_t$ del último token, $x_t$, para predecir el token siguiente. Si se escribe solo la fila $t$ de la matriz de atención, se obtiene lo siguiente.

$$
o_t = \sum_{i=1}^{t} a_{ti} v_i
\qquad
a_{ti} = \frac{\exp\!\left(q_t \cdot k_i / \sqrt{d_k}\right)}{\sum_{j=1}^{t} \exp\!\left(q_t \cdot k_j / \sqrt{d_k}\right)}
$$

De esta fórmula se deduce qué necesita el cálculo del paso $t$.

- De Query, solo el $q_t$ del token actual. Los $q_1, \dots, q_{t-1}$ del pasado no se vuelven a usar nunca
- De Key y Value se necesita todo, desde la posición 1 hasta la $t$
- Pero los $k_i, v_i \ (i < t)$ ya se calcularon en los pasos anteriores y su valor no cambia

Por eso se guardan $k_i, v_i$ y se añade al final solo el par correspondiente al token nuevo. Eso es la caché KV.

$$
K^{(t)} = \begin{bmatrix} K^{(t-1)} \\ k_t \end{bmatrix},\qquad V^{(t)} = \begin{bmatrix} V^{(t-1)} \\ v_t \end{bmatrix}
$$

$$
o_t = \operatorname{softmax}\!\left(\frac{q_t K^{(t)\top}}{\sqrt{d_k}}\right) V^{(t)}
$$

Query no se guarda en caché porque no hay ningún cálculo que utilice un Query del pasado. Por eso se habla de "caché KV" y no de "caché QKV".

### K y V se guardan por separado

El nombre "caché KV" hace pensar que K y V se guardan como una sola pareja. En realidad, como muestran las fórmulas anteriores, $K^{(t)}$ y $V^{(t)}$ son matrices separadas, y cada capa y cada cabezal mantienen de forma independiente una caché para K y otra para V. El 2 que aparece al principio de la fórmula de memoria que se verá más adelante corresponde a estas dos cachés.

- Al escribir, se hace a la vez. A la misma entrada $h_t$ se le aplican $W_K$ y $W_V$ para crear $k_t, v_t$, y cada uno se añade al final de su propia caché (en la posición $t$)
- Al leer, se hace por separado. K se usa solo al crear las puntuaciones $q_t K^{(t)\top}$, y V solo al multiplicar por los pesos y sumar. Por eso, en la animación inicial, el recuadro cambia de posición entre "q · k" y "suma ponderada"
- Lo único que conecta $k_i$ y $v_i$ es el subíndice, es decir, la posición $i$. El peso $a_{ti}$ determinado por $k_i$ se aplica al $v_i$ de la misma posición

Que su contenido sea independiente se refleja también en las diferencias de dimensiones y de tratamiento. En el Transformer original, la dimensión de Key, $d_k$, y la de Value, $d_v$, son parámetros distintos. Del mismo modo, la rotación de RoPE se aplica solo a Query y Key, no a Value.

### Por qué los k, v del pasado no cambian

Con una sola capa es evidente, porque $k_i = x_i W_K$ depende solo de $x_i$. También al apilar capas, gracias a la máscara causal, el estado oculto $h_i^{(\ell)}$ de la posición $i$ en la capa $\ell$ depende únicamente de $x_1, \dots, x_i$. Aunque se añadan tokens detrás, $h_i^{(\ell)}$ no cambia, y tampoco cambia el $k_i^{(\ell)} = h_i^{(\ell-1)} W_K^{(\ell)}$ que se construye a partir de él. Los embeddings posicionales como RoPE también dependen de la posición $i$, así que el Key se puede guardar tal cual una vez aplicada la rotación.

## Por qué no funciona con la atención bidireccional

Los codificadores como BERT no usan máscara causal, y cada posición hace referencia a todos los tokens, tanto anteriores como posteriores (atención bidireccional). En este caso, la caché KV no funciona. Sin embargo, el motivo no es que "cambien las proyecciones que crean k, v".

### Los k, v de la primera capa no cambian ni con atención bidireccional

Los Key de la primera capa son simplemente los embeddings multiplicados por una matriz de pesos. Incluso con atención bidireccional, $k_i^{(1)} = x_i W_K^{(1)}$ depende solo de $x_i$ y no cambia cuando se añaden tokens. Lo que sí cambia es la salida de la atención que se calcula usando esos k, v.

### Lo que cambia es la salida de la atención

En la atención bidireccional, la salida de la posición $i$ es una suma sobre todas las posiciones. Con $n$ tokens, se puede escribir así:

$$
h_i^{[n]} = \frac{1}{Z_i^{[n]}} \sum_{j=1}^{n} e^{s_{ij}}v_j
$$

$$
Z_i^{[n]} = \sum_{j=1}^{n} e^{s_{ij}},\qquad s_{ij} = \frac{q_i \cdot k_j}{\sqrt{d_k}}
$$

Si aquí se añade el token número $n+1$, entra un término nuevo en el denominador de la softmax de la fila $i$ y también se suma $v_{n+1}$ a la suma.

$$
h_i^{[n+1]} = \frac{Z_i^{[n]}h_i^{[n]} + e^{s_{i,n+1}}v_{n+1}}{Z_i^{[n]} + e^{s_{i,n+1}}}
$$

Todos los pesos existentes se reducen en la misma proporción, y $h_i$ se desplaza hacia $v_{n+1}$ en la medida liberada. Es decir, un token nuevo va cambiando poco a poco las representaciones de todas las posiciones anteriores. Con la máscara causal, la suma llega solo hasta $j \le i$, de modo que el término con $j = n+1 > i$ no entra y $h_i$ no cambia.

### El cambio se propaga a las capas superiores

Los Key y Value de la segunda capa se crean a partir de las salidas de la primera capa.

$$
k_i^{(2)} = h_i^{(1)} W_K^{(2)},\qquad v_i^{(2)} = h_i^{(1)} W_V^{(2)}
$$

Si $h_i^{(1)}$ cambia, también cambian $k_i^{(2)}, v_i^{(2)}$. Los k, v guardados a partir de la segunda capa quedan desactualizados en el momento en que llega un token nuevo.

Solo para la primera capa bastaría con usar la fórmula de actualización anterior. Si se conservan $q_i, Z_i, h_i$ de cada posición, la actualización cuesta $O(d)$ por posición (la misma idea que la softmax en línea, u online softmax). Sin embargo, en la segunda capa, los propios $k_j^{(2)}$ con los que se crean las puntuaciones $s_{ij}$ han cambiado por completo, así que tampoco se puede usar este método de actualización. Al final, cada vez que llega un token nuevo hay que recalcular todas las posiciones de todas las capas.

### Comprobación con un modelo pequeño

Ampliamos a 2 capas el modelo pequeño usado en la animación inicial y comparamos la máscara causal con la atención bidireccional. Para simplificar, se omiten la FFN y la normalización y se incluyen solo las conexiones residuales; además, la segunda capa usa los mismos pesos que la primera. Calculamos el Key de la segunda capa $k_1^{(2)}$ en la posición 1 ("The") en dos momentos: con la entrada hasta el cuarto token y tras añadir el quinto token.

| Atención      | Momento  | $k_1^{(2)}$                   |
| ------------- | -------- | ----------------------------- |
| Causal        | 4 tokens | `(-0.81, -0.96, 0.08, -0.49)` |
| Causal        | 5 tokens | `(-0.81, -0.96, 0.08, -0.49)` |
| Bidireccional | 4 tokens | `(0.43, -0.30, 0.58, -0.58)`  |
| Bidireccional | 5 tokens | `(0.64, -0.19, 0.55, -0.52)`  |

Con la máscara causal, el valor se mantiene igual aunque se añada el quinto token, mientras que con la atención bidireccional cambia. El $k_1^{(1)}$ de la primera capa es `(0.27, -0.49, 0.27, -0.35)` y no cambia en ninguno de los dos casos. Aun así, con la atención bidireccional el valor cambia en la segunda capa.

### Por qué a los codificadores no les supone un problema

- Un codificador como BERT solo procesa la entrada completa de una vez; no ejecuta la inferencia una y otra vez mientras la entrada crece token a token. Sencillamente, no se da la situación en la que se reutilizaría algo
- En los modelos codificador-decodificador como T5, las salidas del codificador quedan fijadas en cuanto se decide la entrada. Los K, V que usa la atención cruzada del decodificador solo hay que crearlos una vez a partir de ellas. La autoatención del lado del decodificador lleva máscara causal, así que allí se puede usar la caché KV habitual
- En los modelos de difusión de lenguaje como LLaDA, que generan texto con atención bidireccional, este problema se aplica tal cual. Como no se puede usar una caché exacta, se han propuesto métodos como Fast-dLLM, que reutilizan K, V de forma aproximada aprovechando que cambian poco entre pasos

## Complejidad computacional

En el modelo pequeño de la animación inicial, con caché el cálculo de k, v es de un par por paso, así que el total acumulado es proporcional al número de tokens generados. Sin caché, en el paso $t$ se calculan $t$ pares, de modo que el total acumulado hasta generar $n$ tokens es de $n(n+1)/2$ pares. En ambos modos, la salida $o_t$ tiene el mismo valor.

Sea $d$ la dimensión del modelo, y comparemos el cálculo por capa en el paso $t$. Sin caché, se vuelve a procesar todo el prefijo de longitud $t$. Para ello hacen falta $t$ copias de los productos de matrices por token, como las proyecciones y la FFN, y un número de cálculos de puntuaciones de atención del orden de $O(t^2)$.

|              | Cálculo en el paso $t$ | Total para generar $n$ tokens |
| ------------ | ---------------------- | ----------------------------- |
| Sin caché    | $O(t d^2 + t^2 d)$     | $O(n^2 d^2 + n^3 d)$          |
| Con caché KV | $O(d^2 + t d)$         | $O(n d^2 + n^2 d)$            |

La caché elimina por completo los productos de matrices correspondientes a los tokens del pasado. En cambio, el término $O(td)$ de la atención permanece. Un token nuevo tiene que hacer referencia a todos los tokens anteriores, así que cuanto más largo sea el contexto, más lenta será la generación por token.

## Uso de memoria

A cambio de reducir el cálculo, la caché KV usa memoria. Los símbolos son los siguientes.

- $L$: número de capas
- $H_{kv}$: número de cabezales KV
- $d_h$: dimensión de cada cabezal
- $T$: longitud de la secuencia
- $B$: tamaño del lote
- $b$: bytes por elemento

La capacidad se puede expresar con la siguiente fórmula. El 2 inicial corresponde a las dos cachés, K y V.

$$
\text{KV cache size} = 2 \cdot L \cdot H_{kv} \cdot d_h \cdot T \cdot B \cdot b \ \ \text{[bytes]}
$$

Por ejemplo, si se ejecuta Llama 2 7B ($L = 32,\ H_{kv} = 32,\ d_h = 128$) en fp16, se obtienen $2 \cdot 32 \cdot 32 \cdot 128 \cdot 2 = 524{,}288$ bytes (512 KiB) por token. Con 4096 tokens son 2 GiB por secuencia, y con un lote de 8 son 16 GiB (unos 17,2 GB), lo que supera los propios pesos del modelo, que ocupan unos 13,5 GB.

<KvMemoryCalculator />

Como crece en proporción a la longitud de la secuencia y al tamaño del lote, en los servidores de inferencia que manejan contextos largos o atienden muchas solicitudes a la vez, la caché KV ocupa la mayor parte de la memoria de la GPU. En muchos casos, es esta memoria la que fija el límite máximo de solicitudes que se pueden procesar simultáneamente.

## Prefill y Decode

La inferencia de un LLM se divide en dos fases de naturaleza distinta.

- En Prefill se procesan todos los tokens del prompt a la vez, se calculan los K, V de cada uno y se llena la caché. Predominan los productos de matriz por matriz, y el cuello de botella suele ser la capacidad de cálculo de la GPU (compute-bound)
- En Decode se genera un token por paso. Predominan los productos de matriz por vector, y en cada paso hay que leer de la memoria los pesos y la caché KV completa, así que el cuello de botella es el ancho de banda de memoria (memory-bound)

En un paso de Decode se leen, por secuencia, $2 \cdot L \cdot H_{kv} \cdot d_h \cdot t \cdot b$ bytes de la caché completa ($B$ veces esa cantidad para el lote entero), mientras que el cálculo que se realiza es muy escaso. Reducir el tamaño de la caché KV supone a la vez un ahorro de memoria y una aceleración de Decode.

## Técnicas para reducir la caché KV

- MQA y GQA comparten los cabezales de K, V entre varios cabezales de Query, lo que reduce $H_{kv}$. En MQA se fija $H_{kv} = 1$, y en GQA se usa un valor intermedio entre 1 y el número de cabezales de Query. En Llama 3.1 8B hay 8 cabezales KV frente a 32 cabezales de Query, así que la caché ocupa solo una cuarta parte que con MHA
- La cuantización de la caché KV la guarda en fp8 o int8, lo que reduce $b$
- PagedAttention divide la caché en bloques de longitud fija al reservarla, con lo que elimina el desperdicio derivado de estimar la longitud de la secuencia y la fragmentación externa, y limita la fragmentación interna al interior del último bloque. Además, permite compartir un prefijo común entre varias solicitudes. Se introdujo en vLLM
- Sliding Window Attention hace que solo se haga referencia a los $W$ tokens más recientes, lo que limita la caché a un máximo equivalente a $W$ tokens
- MLA (Multi-head Latent Attention) comprime K, V en vectores latentes de baja dimensión, los guarda en caché y los reconstruye cuando se necesitan. La idea difiere de la caché KV vista hasta aquí en que no guarda K y V por separado, sino el vector latente del que derivan ambos (junto con un pequeño Key compartido para RoPE). En la inferencia, las proyecciones de reconstrucción (las proyecciones ascendentes o up-projections) se pueden absorber en los pesos del lado de Query o del lado de la salida, de modo que el cálculo se puede hacer sin reconstruir K, V de forma explícita. Se introdujo en DeepSeek-V2

## Resumen

- En la autoatención con máscara causal, los Key y Value de los tokens del pasado no cambian aunque se añadan más tokens después
- Guardarlos y reutilizarlos es la caché KV, y con ella desaparecen del cálculo de cada paso de generación los productos de matrices correspondientes a los tokens del pasado
- A cambio, usa $2 L H_{kv} d_h T B b$ bytes de memoria, y con contextos largos o lotes grandes eso se convierte en la limitación para la inferencia
- En la atención bidireccional, un token nuevo cambia las salidas de todas las posiciones anteriores, y ese efecto se propaga a los K, V de las capas superiores, así que la caché no funciona

## Referencias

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
