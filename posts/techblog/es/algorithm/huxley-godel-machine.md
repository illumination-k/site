---
uuid: 394cb7ac-a95e-481b-9ece-c1410f5582df
title: "Agentes que se mejoran a sí mismos: la Huxley-Gödel Machine"
description: "Lectura de la Huxley-Gödel Machine: los agentes que se mejoran a sí mismos como problema de bandido multibrazo y la métrica CMP, con visualización."
category: algorithm
lang: es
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

- La [Huxley-Gödel Machine (HGM)](https://arxiv.org/abs/2510.21614) es un estudio sobre un "agente de programación que se mejora a sí mismo", que se vuelve más capaz reescribiendo su propio código.
- Su predecesora, la Darwin Gödel Machine (DGM), sigue la estrategia de "modificar preferentemente los agentes con las puntuaciones más altas en los benchmarks", pero esto pasa por alto el **Metaproductivity-Performance Mismatch** (la brecha entre el rendimiento a corto plazo y la capacidad de auto-mejora a largo plazo).
- HGM formula la auto-mejora como **búsqueda en árbol, es decir, un problema de bandido de infinitos brazos**, y selecciona los nodos no por las puntuaciones individuales, sino por la **CMP (Clade-Metaproductivity, el alcance de un linaje incluidos sus descendientes)**.
- Para la selección de nodos combina **Thompson Sampling** y **UCB-Air**, y alcanzó un rendimiento de programación de nivel humano en SWE-bench Verified y Polyglot.
- Este artículo ofrece una visualización interactiva que permite experimentar la "trampa del rendimiento", el núcleo del artículo científico.

## Contexto: los agentes que se mejoran a sí mismos y la "trampa del rendimiento"

Existe una línea de investigación sobre la auto-mejora en la que un agente basado en un LLM reescribe su propio código para volverse más inteligente. Para entender HGM conviene empezar por los supuestos y los límites de esa línea.

### La Gödel Machine: teóricamente óptima, pero no implementable

La [Gödel Machine](https://en.wikipedia.org/wiki/G%C3%B6del_machine) original (Schmidhuber, 2003) es una máquina que se mejora a sí misma y que se rige por el principio de reescribirse **solo cuando puede demostrar** que la reescritura aumentará con seguridad su utilidad esperada a largo plazo. Como cuenta con la garantía de una demostración, es teóricamente óptima, pero demostrar formalmente el efecto de una modificación en un problema real es difícil, así que no puede implementarse tal cual.

### Darwin Gödel Machine y SICA: una aproximación sesgada hacia las puntuaciones altas

Por eso, trabajos recientes como DGM y SICA se apoyan en **puntuaciones empíricas de benchmark** en lugar de demostraciones. En concreto, mantienen un archivo de agentes y realizan una búsqueda evolutiva que "intenta la automodificación preferentemente a partir de los agentes con las puntuaciones más altas en los benchmarks". No requiere demostraciones y es práctico, pero esconde una trampa.

### ¿Qué es el Metaproductivity-Performance Mismatch?

El problema es que **tener hoy una puntuación alta y la fuerza de los descendientes que un agente podrá producir en el futuro son cosas distintas**. El artículo científico lo denomina **Metaproductivity-Performance Mismatch**.

- Un agente con una puntuación alta puede producir solo descendientes de baja productividad, que apenas mejoran cuando se los modifica.
- A la inversa, un agente con una puntuación baja hoy puede convertirse en el punto de partida de un linaje prometedor que despega a medida que se acumulan las modificaciones.

Si, como DGM, solo se persigue a los "individuos actualmente mejores", se escapan linajes prometedores pero discretos como los del segundo caso. Esa es la "trampa del rendimiento". La aportación de HGM es haber **cuantificado** esta trampa y haber proporcionado un criterio de selección que la evita.

## Formular la auto-mejora como un bandido multibrazo

HGM organiza primero el proceso de auto-mejora como una búsqueda en árbol.

### Archivo, espacio de acciones y política

Sea $\mathcal{T}_t$ el archivo de agentes (el árbol de búsqueda) en la iteración $t$. En cada iteración, la política $\pi$ elige una de las dos acciones siguientes.

$$
\mathcal{A}_t = \mathcal{M}_t \cup \mathcal{V}_t
$$

- $\mathcal{M}_t = \{ m_a : a \in \mathcal{T}_t \}$: **modificar (expand)** un agente existente $a$ para crear un nuevo nodo hijo.
- $\mathcal{V}_t = \{ v_a \}$: **evaluar adicionalmente (evaluate)** un agente existente $a$ para refinar la estimación de su puntuación.

En otras palabras, en cada paso la estructura elige entre "hacer crecer una rama nueva" y "determinar la calidad de las ramas existentes".

### ¿Por qué un "bandido de infinitos brazos"?

Esta elección es exactamente un bandido multibrazo. Cada agente es un "brazo", y modificarlo o evaluarlo corresponde a "tirar de un brazo". Sin embargo, como la modificación puede crear agentes nuevos (brazos nuevos) sin límite, el número de brazos no es fijo, lo que lo convierte en un **bandido de infinitos brazos (infinite-armed bandit)**.

El compromiso en juego es el conflicto clásico de los bandidos entre exploración y explotación.

- Explotación (evaluate): evaluar los agentes que actualmente parecen prometedores, en la dirección de reforzar la confianza.
- Exploración (expand): ir a crear descendientes todavía no vistos.

### Repaso de las políticas clásicas de bandidos

Antes de leer las reglas de selección de HGM, repasemos brevemente las políticas clásicas de bandidos sobre las que se apoya. Sea $\hat{\mu}_a$ la recompensa estimada del brazo $a$, $n_a$ el número de veces que ha sido seleccionado y $t$ el número total de pasos.

- $\varepsilon$-greedy: con probabilidad $1-\varepsilon$ selecciona $\arg\max_a \hat{\mu}_a$, y con probabilidad $\varepsilon$ explora al azar. Es sencilla, pero su exploración tiende a carecer de dirección.
- UCB1: selecciona el brazo con la mayor cota superior $\hat{\mu}_a + \sqrt{\frac{2 \ln t}{n_a}}$, que añade una bonificación por incertidumbre. Cuanto menos se ha tirado de un brazo, mayor es su bonificación, de modo que la exploración sigue un principio.
- Thompson Sampling: mantiene la distribución de recompensa de cada brazo como una distribución a posteriori, extrae una muestra de ella y selecciona el brazo con la muestra mayor. Para recompensas de Bernoulli, la distribución a posteriori es $\mathrm{Beta}(1 + \text{éxitos}, 1 + \text{fracasos})$.

Como se describe más abajo, HGM emplea Thompson Sampling y las ideas de la familia UCB con fines distintos.

## CMP: medir la capacidad de auto-mejora por linaje (clade)

Llegamos al tema central. HGM evalúa los agentes no por las "puntuaciones individuales", sino por "el alcance de un linaje".

### Definiciones de GMP y CMP

Primero, como referencia de comparación, definamos la **Global Metaproductivity (GMP)**, que mide la utilidad del agente que finalmente se selecciona. $\mathcal{T}_B$ es el árbol de búsqueda final una vez agotado el presupuesto $B$, y $U(\cdot)$ es la utilidad (el rendimiento final en el benchmark).

$$
\mathrm{GMP}_\pi(\mathcal{T}, a) = \mathbb{E}_{\mathcal{T}_B \sim p_\pi(\cdot \mid \mathcal{T}, a)}\Big[\, U\big(\arg\max_{a' \in \mathcal{T}_B} \mathrm{Score}_\pi(a')\big) \Big]
$$

Lo que HGM utiliza en realidad es la **CMP (Clade-Metaproductivity)**. $C(\mathcal{T}_B, a)$ designa "el agente $a$ y todos sus descendientes", es decir, el **clade (linaje)**.

$$
\mathrm{CMP}_\pi(\mathcal{T}, a) = \mathbb{E}_{\mathcal{T}_B \sim p_\pi(\cdot \mid \mathcal{T}, a)}\Big[\, \max_{a' \in C(\mathcal{T}_B, a)} U(a') \Big]
$$

La clave está en la parte $\max_{a' \in C(\mathcal{T}_B, a)}$. No evalúa la puntuación del propio agente $a$, sino **el rendimiento del mejor agente que puede obtenerse finalmente de todo el linaje si se sigue invirtiendo en $a$**. El objeto que observa es fundamentalmente distinto de la "puntuación individual actual" de DGM.

### El estimador

Por supuesto, el rendimiento de los descendientes futuros no se conoce de antemano. Por eso HGM estima la CMP a partir del número de ensayos con éxito y con fracaso acumulados dentro del clade.

$$
\widehat{\mathrm{CMP}}(a) = \frac{n^{C}_{\mathrm{success}}(a)}{n^{C}_{\mathrm{success}}(a) + n^{C}_{\mathrm{failure}}(a)}
$$

Aquí los conteos de éxitos y fracasos se **suman en todo el clade**, como en $n^{C}_{\mathrm{success}}(a) = \sum_{a' \in C(a)} n_{\mathrm{success}}(a')$. La intuición es que, cuando un descendiente resuelve una tarea del benchmark, el mérito se suma también, retroactivamente, a sus ancestros. De este modo se valora correctamente a un ancestro que "ahora es débil, pero ha producido descendientes prometedores".

En la Tabla 1 del artículo científico, los estimadores que usan DGM y SICA correlacionan solo débilmente con la CMP empírica, entre 0,28 y 0,44, mientras que el estimador de HGM alcanza entre 0,51 y 0,78, lo que muestra que realmente mitiga el Mismatch.

### Experimentarlo de forma interactiva: CMP frente a puntuaciones individuales

Como esto puede resultar difícil de captar solo con palabras, preparé una figura que se puede manipular. Sobre un árbol de auto-mejora, contrasta la **puntuación individual $U$** de cada agente (el valor que observa DGM) con el **mejor alcance de su clade, la CMP** (el valor que estima HGM).

- Anillo de puntos azul: el estilo DGM (selecciona el nodo con la **puntuación individual máxima**)
- Anillo continuo naranja: el estilo HGM (selecciona el nodo con la **CMP máxima**)
- Nodos tenues: descendientes que aparecen solo cuando se invierte (un alcance potencial invisible en el momento de decidir)

Al hacer clic en un nodo se puede editar su puntuación. Compruebe cómo el estilo DGM y el estilo HGM eligen nodos distintos, y cómo surge una diferencia (arrepentimiento, regret) en el alcance final.

<CmpTree />

En el "escenario de Mismatch", el estilo DGM, que invierte en $B$, de puntuación alta ($U=0.80$), llega a un techo, mientras que el estilo HGM, que invierte en el aparentemente débil $C$ ($U=0.25$), obtiene el descendiente ganador $C2$ ($U=0.95$). Si solo se mira el rendimiento, se escapa el linaje más prometedor. Si se mueven las puntuaciones y se compara con el "escenario alineado", también se aprecia que el Mismatch no se produce siempre, y que la CMP resulta eficaz precisamente cuando existe una estructura en la que ambos criterios divergen.

## El diseño de políticas de HGM

Una vez fijada la métrica CMP, solo queda usarla para hacer crecer el árbol de búsqueda de forma eficiente. HGM combina tres políticas. $\tau$ es un coeficiente de escala.

### Política de expansión: Thompson Sampling con la distribución Beta del clade

Qué agente **modificar (expand)** se decide mediante Thompson Sampling a partir de una distribución Beta basada en los conteos del clade. Como utiliza los éxitos y fracasos del clade, los linajes con una CMP alta tienen más probabilidades de ser seleccionados.

$$
a^{*} \sim \mathrm{TS}\Big\{ \big( \tau(1 + n^{C}_{\mathrm{success}}(a)),\; \tau(1 + n^{C}_{\mathrm{failure}}(a)) \big) \;\big|\; a \in \mathcal{T}_t \Big\}
$$

### Política de evaluación: Thompson Sampling con la distribución Beta del individuo

Qué agente **evaluar adicionalmente (evaluate)** utiliza los éxitos y fracasos del **individuo**, no los del clade. Como el objetivo es refinar la estimación de la puntuación de cada agente individual, aquí lo adecuado son las estadísticas individuales.

$$
a^{*} \sim \mathrm{TS}\Big\{ \big( \tau(1 + n_{\mathrm{success}}(a)),\; \tau(1 + n_{\mathrm{failure}}(a)) \big) \;\big|\; a \in \mathcal{T}_t \Big\}
$$

### Política de selección: ¿expandir o evaluar?

Si hacer crecer una rama nueva (expand) o evaluar una rama existente (evaluate) se decide según **UCB-Air**, el enfoque habitual para los bandidos de infinitos brazos. En concreto, se expande cuando el número de expansiones realizadas hasta el momento, $N_t^{\alpha}$, alcanza o supera el tamaño del archivo, $|\mathcal{T}_t|$ (con $\alpha = 0.6$).

$$
N_t^{\alpha} \ge |\mathcal{T}_t| \;\Rightarrow\; \text{expand}
$$

Así se logra un equilibrio: a medida que el archivo crece, se frena el ritmo de la nueva exploración y se dedican recursos a evaluar los brazos ya disponibles.

### Selección del agente final

Una vez agotado el presupuesto, ¿qué agente debe devolverse como resultado final? En esta fase lo que importa no son las estadísticas del clade, sino la fiabilidad del individuo. Utilizando la función beta incompleta regularizada $I_\epsilon$, se selecciona el agente con la mayor confianza, en el percentil superior $\epsilon$, sobre su puntuación.

$$
\arg\max_{a \in \mathcal{T}_B} I_\epsilon\big( 1 + n_{\mathrm{success}}(a),\; 1 + n_{\mathrm{failure}}(a) \big)
$$

La división de funciones es la siguiente: durante la búsqueda se ataca con la CMP sobre los "linajes que podrían transformarse", y en la entrega final se elige de forma conservadora un "individuo fiablemente fuerte".

## Respaldo teórico: el oráculo de CMP y la Gödel Machine

HGM no es una simple heurística; cuenta con respaldo teórico. El Teorema 1 del artículo científico muestra que, bajo ciertos supuestos (Assumption 1), **"si se tiene acceso a un oráculo de CMP, eso basta para implementar una Gödel Machine"**.

Intuitivamente, la CMP es "el mejor rendimiento alcanzable si se sigue invirtiendo en este linaje", así que, si se sigue seleccionando el nodo con la CMP máxima, en principio se puede recorrer la ruta óptima de auto-mejora. HGM aproxima este oráculo con estadísticas a nivel de clade y, con ello, se acerca de una forma realista a la Gödel Machine, que no era implementable. Aquí reside también el origen de su nombre (frente a Darwin, que subraya la evolución, HGM lleva el nombre de [Huxley](https://en.wikipedia.org/wiki/Julian_Huxley)).

## Resultados e impresiones

HGM superó a los métodos anteriores tanto en SWE-bench Verified como en Polyglot, y alcanzó un rendimiento de programación de nivel humano. También se informó de que los agentes obtenidos se transfirieron bien a otros conjuntos de datos de programación.

Lo que personalmente me pareció interesante es la observación de que la estrategia aparentemente sensata de "maximizar la puntuación que se tiene delante" cae en un óptimo local en el contexto de varias etapas de la auto-mejora. Es exactamente el mismo patrón que el fracaso de las políticas codiciosas miopes en el aprendizaje por refuerzo, y se resuelve con elegancia mediante la idea de "hacer del clade, y no del individuo, la unidad de asignación de crédito". El estimador de la CMP, que suma los éxitos de los descendientes retroactivamente a sus ancestros, también puede leerse como una generalización a un árbol filogenético de la propagación de valores (value backup) de la búsqueda en árbol de Monte Carlo (MCTS).

Por otro lado, como la estimación de la CMP depende por completo de los conteos de ensayos acumulados, es probable que en la práctica pesen la inestabilidad de la estimación en las fases iniciales de la búsqueda, cuando las muestras son escasas, y el coste computacional (hay que seguir evaluando muchos agentes candidatos). En estos aspectos convendría revisar la configuración experimental del artículo original.

## Conclusión

HGM fue, en esencia, una reformulación del problema: "formular la búsqueda de un agente que se mejora a sí mismo como un problema de asignación de crédito por clades sobre un bandido de infinitos brazos". Cuanto más familiarizado se esté con los bandidos multibrazo y con MCTS, más natural resultará la idea de la CMP.

La visualización de este artículo la implementé con un SVG propio, para que se pueda comprobar manualmente la "trampa del rendimiento" que la Figura 1 del artículo científico quiere transmitir. Espero que mueva las puntuaciones y experimente la estructura en la que las elecciones del estilo DGM y del estilo HGM se separan.

- Artículo científico: [Huxley-Gödel Machine: Human-Level Coding Agent Development by an Approximation of the Optimal Self-Improving Machine (arXiv:2510.21614)](https://arxiv.org/abs/2510.21614)
