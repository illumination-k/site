---
uuid: ea7cfff1-676a-4f54-8cf0-2e66fd27ae2c
title: "Búsqueda con Pagefind en un blog Astro tras migrar desde Next.js"
description: "Cómo añadir la búsqueda de texto completo de Pagefind a un blog Astro en Cloudflare Pages: isla de React, filtro por idioma y búsqueda en japonés desde la 1.5."
category: "techblog"
lang: es
tags: ["astro", "frontend"]
created_at: 2024-09-23
updated_at: 2026-12-31
---

Este artículo se publicó en 2024 partiendo de la exportación estática de Next.js, y lo he reescrito por completo para adaptarlo al stack actual y a la situación más reciente de Pagefind.
Desde entonces, este blog (illumination-k.dev) ha migrado de Next.js a Astro (PR #186), pero la búsqueda de texto completo sigue funcionando en producción con Pagefind sobre Cloudflare Pages.

## ¿Qué es Pagefind?

Pagefind es una biblioteca de búsqueda de texto completo creada para sitios estáticos que se ejecuta en el navegador.
La documentación oficial la describe así:

> Pagefind es una biblioteca de búsqueda completamente estática que busca funcionar bien en sitios grandes, utilizando el menor ancho de banda posible de tus usuarios y sin necesidad de alojar ninguna infraestructura. Pagefind se ejecuta después de Hugo, Eleventy, Jekyll, Next, Astro, SvelteKit o cualquier otro framework web. El proceso de instalación es siempre el mismo: Pagefind solo requiere una carpeta que contenga los archivos estáticos ya generados de tu sitio web, por lo que en la mayoría de los casos no se necesita ninguna configuración para empezar.

:gh-meta[Pagefind/pagefind] está implementado sobre WebAssembly: crea un índice a partir del HTML una vez terminado el build de frameworks como Hugo, Next.js o Astro, y ejecuta la búsqueda en el navegador.
Su diseño no depende del framework, ya que «indexa a posteriori el directorio con el HTML generado». Su punto fuerte es que, aunque migres el sitio a otro framework, resulta fácil reutilizar la misma base de búsqueda.

## Qué ha cambiado desde la versión de 2024

Desde que se publicó el artículo en 2024 ha habido grandes cambios tanto en este sitio como en el propio Pagefind.
A finales de diciembre de 2026, la última versión en npm es la 1.6.0, la misma que utiliza este sitio.

En particular, Pagefind 1.5.0 incorporó varios cambios útiles en la práctica:

- Segmentación de consultas CJK en el navegador (división en palabras del chino, el japonés y el coreano mediante `Intl.Segmenter`)
- Incorporación de «Component UI», una nueva interfaz prediseñada basada en Web Components
- Búsqueda en metadatos, como el título, activada de forma predeterminada
- Búsqueda ejecutada en un Web Worker y fragmentos del índice alrededor de un 45 % más pequeños

De todos ellos, el más importante es la segmentación de consultas CJK.
Con ella desapareció la mayor limitación de la versión de 2024: la necesidad de separar las palabras con espacios al buscar en japonés.
Por otra parte, la interfaz prediseñada recomendada pasó a ser la nueva Component UI, aunque las anteriores, Default UI y Modular UI, seguirán teniendo soporte por ahora.
Este sitio no usa ninguna interfaz prediseñada y mantiene un componente de React propio que llama directamente a la API de JavaScript.

Además, en la 1.6.0 la segmentación durante la indexación del extended build pasó a basarse en ICU4X, lo que reduce la diferencia con el resultado de la segmentación en el navegador.
También se añadieron opciones como `--max-fragments`.

En cuanto al sitio, al migrar de Next.js a Astro mantuve `out/` como directorio de salida estática, igual que antes, de modo que el proceso de build de Pagefind se pudo trasladar casi sin tocar nada.

## Implementación en Astro

### Mantener el mismo directorio de salida que con Next.js

En la configuración de build de Astro (`web/astro.config.mjs`), `outDir` es `./out` y `build.format` es `"file"`.

```js title=web/astro.config.mjs
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
	site: "https://illumination-k.dev",
	// Mantiene la misma estructura de salida que la exportación estática de Next.js
	outDir: "./out",
	trailingSlash: "never",
	build: {
		format: "file",
	},
	integrations: [react()],
});
```

Gracias a esta configuración se mantuvo igual que en la época de Next.js no solo la estructura de URL en Cloudflare Pages, sino también el directorio que Pagefind indexa (`out/`).

### Instalación del paquete y scripts de npm

Añade `pagefind` a las dependencias de desarrollo.
Como ejecutor de tareas para lanzar en orden los scripts de build se usa [npm-run-all](https://www.npmjs.com/package/npm-run-all) (en este sitio está en las dependencias de desarrollo de la raíz del repositorio).

```bash
pnpm add -D pagefind npm-run-all
```

Los scripts del `web/package.json` actual del sitio son los siguientes:

```json title=web/package.json
{
  "scripts": {
    "build": "run-s build:astro build:pagefind",
    "build:astro": "astro build",
    "build:pagefind": "pagefind --site out",
    "dev": "astro dev",
    "dev-pagefind": "pagefind --site out --output-path ./public/pagefind"
  }
}
```

La estructura es exactamente la misma que en la versión de 2024 con Next.js; lo único que cambia es que `build:next` ahora es `build:astro`.

Al ejecutar `pagefind --site out` sin `--output-path`, `pagefind.js` y todos los archivos del índice se generan en `out/pagefind/`.
Como en Cloudflare Pages se despliega `out/` tal cual, en producción se sirven desde `/pagefind/pagefind.js`.

Para poder cargar `/pagefind/pagefind.js` también en el desarrollo local (`astro dev`), hago primero un build y después ejecuto `dev-pagefind`, que genera los archivos en `./public/pagefind`.
No hace falta incluir en el repositorio estos archivos generados para desarrollo, así que, igual que en la versión de 2024, conviene añadirlos a `.gitignore`.

```txt title=web/.gitignore
# pagefind
public/pagefind
```

## Implementación del componente de búsqueda

### Renderizar una isla de React desde una página de Astro

La página de búsqueda (`web/src/pages/[locale]/search.astro`) renderiza el componente de búsqueda de React, `Search`, con `client:only="react"`.

```astro title=web/src/pages/[locale]/search.astro
---
import Loading from "@/components/Loading";
import BaseLayout from "@/layouts/BaseLayout.astro";
import { type Locale, getDictionary } from "@/lib/i18n";
import type { PageMetadata } from "@/lib/seo";
import { localeStaticPaths } from "@/lib/staticPaths";
import Search from "@/views/search/Search";

export const getStaticPaths = localeStaticPaths;

const locale = Astro.params.locale as Locale;
const dict = await getDictionary(locale);

const metadata: PageMetadata = {
  title: dict.meta.search,
  description: dict.meta.searchDescription,
  robots: { index: false, follow: true },
};
---

<BaseLayout locale={locale} metadata={metadata}>
  <Search client:only="react" locale={locale}>
    <Loading slot="fallback" />
  </Search>
</BaseLayout>
```

Como mostrar los resultados depende de Pagefind en el lado del cliente, se usa `client:only="react"` sin SSR y, durante la carga, se muestra el indicador de `slot="fallback"`.
Además, no tiene sentido que los buscadores externos indexen la propia página de resultados, por lo que se especifica `noindex` con `robots: { index: false, follow: true }`.

### Puntos clave del componente de búsqueda

El siguiente código extrae de la implementación de `web/src/views/search/Search.tsx` lo esencial de la integración con Pagefind (se omiten los estilos).

```tsx title=web/src/views/search/Search.tsx
import React, { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import Loading from "@/components/Loading";
import { type Locale, isLocale } from "@/lib/i18n";

const searchParamsSchema = z.object({
	q: z.string().nullable(),
	category: z
		.string()
		.nullable()
		.transform((category) => category?.toLowerCase()),
});

const pagefindResultSchema = z.object({
	url: z.string().transform((url) => url.replace(".html", "").toLowerCase()),
	excerpt: z.string(),
	meta: z.object({
		title: z.string().optional(),
		image: z.string().optional(),
	}),
});

type PagefindResult = z.infer<typeof pagefindResultSchema>;

declare global {
	interface Window {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		pagefind: any;
	}
}

export default function Search({ locale }: { locale: string }) {
	const [loading, setLoading] = useState(false);
	const [rawSearchParams] = useState(
		() => new URLSearchParams(window.location.search),
	);
	const [results, setResults] = useState<PagefindResult[]>([]);

	const validLocale: Locale = isLocale(locale) ? locale : "ja";

	const { q, category } = searchParamsSchema.parse({
		q: rawSearchParams.get("q"),
		category: rawSearchParams.get("category"),
	});

	const [query, setQuery] = useState(q ?? "");

	const handleSearch = useCallback(
		async ({ q, category }: { q: string; category?: string }) => {
			if (!window.pagefind) {
				return;
			}

			const search = await window.pagefind.search(q);
			const data = await Promise.all(
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				search.results.map((r: any) => r.data()),
			);

			setResults(
				z
					.array(pagefindResultSchema)
					.parse(data)
					.filter((r) => {
						if (!r.url.startsWith(`/${validLocale}/`)) {
							return false;
						}
						if (category) {
							return r.url.includes(category);
						}
						return true;
					}),
			);
		},
		[validLocale],
	);

	useEffect(() => {
		async function loadPagefind() {
			if (typeof window.pagefind === "undefined") {
				try {
					const pagefindUrl = "/pagefind/pagefind.js";
					window.pagefind = await import(/* @vite-ignore */ pagefindUrl);
				} catch (e) {
					console.error(e);
					window.pagefind = { search: () => ({ results: [] }) };
				}
			}
		}

		setLoading(true);
		loadPagefind()
			.then(async () => {
				if (q) {
					await handleSearch({ q, category });
				}
			})
			.catch((e) => {
				console.error(e);
			})
			.finally(() => setLoading(false));
	}, [handleSearch, q, category]);

	return (
		<div>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					setLoading(true);
					handleSearch({ q: query, category })
						.catch((e) => console.error(e))
						.finally(() => setLoading(false));
				}}
			>
				<input
					type="text"
					value={query}
					placeholder="Buscar artículos..."
					onChange={(e) => setQuery(e.target.value)}
				/>
				<button type="submit">Buscar</button>
			</form>

			{loading && <Loading />}
			{results.map((result) => (
				<div key={result.url}>
					<h2>
						<a href={result.url}>{result.meta.title ?? "Untitled"}</a>
					</h2>
					<div dangerouslySetInnerHTML={{ __html: result.excerpt }} />
				</div>
			))}
		</div>
	);
}
```

Hay tres puntos importantes en la implementación.

#### Import dinámico con `/* @vite-ignore */`

`/pagefind/pagefind.js` se genera después del build de Astro, así que falla si el bundler intenta resolverlo durante el build.
Por eso cambié el `/* webpackIgnore: true */` de la época de Next.js por `/* @vite-ignore */` y hago el import dinámico con una URL guardada en una variable.
Por si todavía no se ha generado el índice, por ejemplo en el entorno de desarrollo, cuando la carga falla se recurre a un mock que devuelve un array vacío.

#### Validación y normalización de los resultados con Zod

El valor que devuelve `r.data()` se valida con `pagefindResultSchema`.
A `url` se le quita `.html` y se convierte a minúsculas, y se maneja con tipado seguro junto con `excerpt`, `meta.title` y `meta.image`.
Como Astro es una MPA, para los enlaces de los resultados basta con una etiqueta `<a>` normal en lugar del `<Link>` de Next.js.

#### Filtrado por idioma, propio de un sitio multilingüe

Pagefind separa los índices por idioma a partir del atributo `lang`, y en el navegador también carga el índice correspondiente al `lang` de la página de búsqueda, por lo que normalmente no se mezclan páginas de otros idiomas.
Aun así, este sitio filtra los resultados para quedarse solo con las URL que empiezan por el prefijo del idioma actual (`/${validLocale}/`), lo que garantiza que solo se muestren páginas en ese idioma.
Además, si la URL de búsqueda incluye el parámetro `category`, también se filtra según si la URL del resultado contiene esa cadena.

## Especificar qué se indexa

Pagefind permite controlar qué se indexa mediante los atributos HTML `data-pagefind-*`.

En el componente de artículo actual del sitio (`web/src/features/articles/components/Post/index.tsx`), `data-pagefind-body` está en el elemento `<article>` que envuelve toda la página del artículo.

```tsx title=web/src/features/articles/components/Post/index.tsx
export default function Post({ meta, compiledMarkdown, dict }: PostProps) {
	return (
		<article data-pagefind-body>
			<h1>{meta.title}</h1>
			{/* Parte principal de la página del artículo, con barras laterales y artículos relacionados */}
			<article id="post-content">
				<PostHeader meta={meta} dict={dict} />
				<MdView compiledMarkdown={compiledMarkdown} />
				<PostFooter meta={meta} dict={dict} />
			</article>
		</article>
	);
}
```

`data-pagefind-body` es un atributo que marca de forma explícita el contenido de un elemento como objeto de indexación.
En este sitio, ese contenedor incluye el título, las barras laterales (como la del índice de contenidos), el cuerpo del artículo y los artículos relacionados, así que lo que se indexa en realidad no es solo el cuerpo, sino toda la parte principal de la página.

A la inversa, si quieres excluir solo una parte de la zona indexada, añade `data-pagefind-ignore` al elemento (por ahora este sitio no lo usa).

```html
<main data-pagefind-body>
  <h1>Título del artículo</h1>
  <p>Este texto se incluirá en la búsqueda.</p>
  <aside data-pagefind-ignore>
    Esta sección se excluirá del índice de búsqueda.
  </aside>
</main>
```

Para más detalles sobre los atributos, consulta la documentación oficial.

- [Indexing - Configure the index](https://pagefind.app/docs/indexing/)

## Estado actual del soporte para japonés

Lo que más ha mejorado respecto al artículo de 2024 es el tratamiento de la búsqueda en japonés.
Lo resumo a partir de las especificaciones de la documentación oficial actual ([Multilingual search](https://pagefind.app/docs/multilingual/)).

Pagefind detecta automáticamente el idioma a partir del atributo `lang` del HTML y genera un índice separado para cada idioma.
Para el japonés (`ja`) hay traducciones de la interfaz y, aunque no se le aplica stemming, se le aplica segmentación en palabras como «specialized language», al igual que al chino y al tailandés.

Esta segmentación para los specialized languages solo está disponible en la extended release de Pagefind.
Si lo ejecutas con `npx pagefind` o lo instalas como paquete de npm, se usa la extended release de forma predeterminada.

Cuando escribí la versión de 2024, Pagefind ya segmentaba las palabras al crear el índice, pero todavía no segmentaba las consultas de búsqueda en el navegador.
Eso suponía una gran limitación práctica: si escribías en japonés sin separar las palabras con espacios, obtenías cero resultados.

En la versión actual, esa limitación ha desaparecido.
La 1.5.0 incorporó en el navegador la segmentación de consultas CJK con `Intl.Segmenter`, y ahora se puede buscar directamente con consultas naturales en japonés, sin espacios.
Además, en la 1.6.0 la segmentación durante la indexación del extended build también pasó a basarse en ICU4X, con lo que los resultados de la segmentación al indexar y al buscar se parecen aún más.

- [Multilingual search](https://pagefind.app/docs/multilingual/)

## Conclusión

Al migrar este blog de Next.js a Astro, haber mantenido `out/` como directorio de salida permitió que todo lo relacionado con Pagefind siguiera funcionando con solo cambiar el nombre del script de build y la indicación `/* @vite-ignore */`.
La migración me ha hecho apreciar de nuevo la ligereza de una arquitectura que solo toma como entrada archivos estáticos.

Además, la segmentación de consultas en japonés, disponible desde la serie 1.5, eliminó la limitación que en 2024 lastraba la experiencia de búsqueda.
Para mantener un blog técnico en japonés en un alojamiento estático como Cloudflare Pages, es una opción práctica que se puede incorporar sin añadir infraestructura externa.
