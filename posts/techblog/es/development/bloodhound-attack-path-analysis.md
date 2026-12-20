---
uuid: 1ad87ca1-7f9a-49af-92a6-5c4a33901ed6
title: "BloodHound y el análisis de rutas de ataque en grafos"
description: "El análisis de rutas de ataque con BloodHound visualiza cadenas de permisos como grafos: modelo, nube, Kubernetes, agentes de IA y Alloy."
category: techblog
lang: es
tags:
  - ai-generated
  - security
  - bloodhound
  - active-directory
  - attack-path
  - graph
  - alloy
  - ai-agent
created_at: 2026-12-14
updated_at: 2026-12-14
---

Este artículo explica el análisis de rutas de ataque (Attack Path Analysis), un enfoque que trata las cadenas de permisos en Active Directory y en entornos en la nube como un grafo, con BloodHound como ejemplo central.
Aborda el modelo abstracto, una comparación de herramientas representativas y formas prácticas de utilizarlo desde el lado defensivo.
No aborda, en cambio, la explicación de procedimientos concretos de explotación ni de técnicas de intrusión.

## TL;DR

- Una «lista» que enumera vulnerabilidades y errores de configuración uno por uno tiende a pasar por alto la estructura en la que permisos y sesiones que parecen inofensivos por separado se encadenan hasta permitir la toma de privilegios.
- El análisis de rutas de ataque modela el entorno como un grafo dirigido: las cuentas y los equipos son nodos, los permisos aprovechables y las transiciones de estado son aristas, y los activos de Tier 0, como Domain Admins, son los puntos finales.
- Las herramientas representadas por BloodHound se componen de un trío: recopilación, semántica y consulta. La misma idea se ha generalizado a AWS IAM, a Kubernetes y a las funciones Security Graph de los productos comerciales de CNAPP.
- El análisis de grafos no sustituye a los escáneres basados en listas, sino que los complementa. En el lado defensivo funciona como una práctica operativa que corta las rutas empezando por los puntos de estrangulamiento (choke points) y como un marco de pensamiento durante las revisiones de diseño.
- Lo mismo ocurre con los agentes de IA: se forma una ruta de ataque cuando los datos no públicos, la entrada no confiable y la capacidad de actuar hacia el exterior coinciden en una misma sesión (EchoLeak). En tiempo de diseño, la comprobación de modelos con herramientas como Alloy permite verificar, dentro de un alcance acotado, que no existe ninguna ruta que eluda la aprobación.

## Listas y grafos: permisos que parecen inofensivos por separado pueden encadenarse

Una frase muy citada en las operaciones de seguridad procede de un artículo de blog de 2015 de John Lambert, de Microsoft:

> "Defenders think in lists. Attackers think in graphs. As long as this is true, attackers win."

El lado defensivo tiende a gestionar su entorno mediante «listas»: inventarios de activos, listados de cuentas, resultados de escaneos de vulnerabilidades y listas de alertas del SIEM. Las listas son útiles para inventarios y auditorías, pero no pueden expresar las relaciones entre sus filas. Como resultado, aunque un escáner de vulnerabilidades produzca una gran cantidad de hallazgos, resulta difícil juzgar cuáles conducirían realmente a una intrusión fatal, y esto contribuye a la llamada fatiga de alertas.

Los atacantes, en cambio, observan una ruta: cómo avanzar desde el punto de apoyo que tienen en ese momento hasta el activo que buscan. En la operación real, configuraciones que vistas por separado parecen razonables desde el punto de vista del negocio, o permisos que parecen de baja gravedad, pueden encadenarse en varios pasos y permitir que un usuario común alcance los privilegios de administrador de todo el dominio (Domain Admins).

Pensemos en una cadena como la siguiente. Una usuaria común del servicio de asistencia, `alice`, pertenece al grupo `HelpDesk`. Ese grupo tiene derechos de administrador local sobre un equipo interno, `WKSTN-01`, y, casualmente, en ese equipo había quedado una sesión de una cuenta de operaciones, `ops_admin`. Supongamos además que a `ops_admin` se le concedió control total (`GenericAll`) sobre una cuenta de despliegue, `svc_deploy`, y que `svc_deploy` pertenecía a `Domain Admins`.

<AttackPathGraph />

Si se aíslan los elementos individuales y se miran como una lista, es posible que ninguno parezca de inmediato una «vulnerabilidad grave». Es habitual que el servicio de asistencia sea administrador local de los equipos, y las configuraciones que permiten que una cuenta de operaciones concreta administre una cuenta de servicio tienden a permanecer tras los traspasos de funciones. Pero al conectarlos como un grafo emerge una estructura: en el instante en que el equipo de `alice` se ve comprometido, por ejemplo mediante phishing, todo el dominio podría quedar dominado en cinco saltos.

## El modelo abstracto: nodos, aristas y puntos finales

La esencia del análisis de rutas de ataque consiste en abstraer un entorno de TI complejo en tres elementos: «nodos (vértices)», «aristas (aristas dirigidas)» y «puntos finales (los objetivos que hay que proteger)». Con Active Directory como ejemplo, los nodos y aristas representativos se pueden organizar así:

| Elemento | Ejemplos de tipos                      | Significado en el grafo                                                                                                   |
| :------- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| Nodo     | User / Group / Computer / GPO / Domain | Sujeto que posee permisos, u objeto que puede ser controlado o comprometido                                               |
| Arista   | `MemberOf`                             | Relación por la que la pertenencia a un grupo permite heredar los permisos de ese grupo                                   |
| Arista   | `AdminTo`                              | Relación por la que se poseen derechos de administrador local sobre el equipo de destino                                  |
| Arista   | `HasSession`                           | Relación por la que existe una sesión activa de un usuario en el equipo de destino                                        |
| Arista   | `GenericAll`                           | Relación por la que se posee control total sobre el objeto de destino                                                     |
| Arista   | `WriteDacl`                            | Relación por la que se puede reescribir la lista de control de acceso (ACL) del destino y concederse permisos a uno mismo |

Aquí es importante distinguir cómo se denominan las aristas. La gestión de vulnerabilidades habitual se centra en defectos de software como los CVE, pero las aristas de un grafo de rutas de ataque no representan los CVE en sí. Una arista representa «una relación de permisos o una transición de estado que un atacante puede aprovechar». Una mala configuración, una delegación excesiva o incluso una función legítima configurada exactamente como se pretendía se dibujan como arista si permiten que la intrusión avance hasta el siguiente nodo.

Otro punto en el que suelen tropezar quienes leen estos grafos por primera vez es la dirección de `HasSession`. En lenguaje natural, «el usuario `ops_admin` ha iniciado sesión en el equipo `WKSTN-01`», por lo que apetece imaginar una flecha `User -> Computer`. Sin embargo, en el grafo de BloodHound la arista se traza en la dirección `Computer -> User`. La razón es clara: las aristas de un grafo de rutas de ataque no representan «hechos de propiedad o de uso», sino «la dirección en la que se propaga la intrusión». Un atacante que obtiene derechos de administrador sobre `WKSTN-01` puede extraer credenciales o tokens de la memoria y pasar a `ops_admin`, un usuario que tiene una sesión allí. Por tanto, siguiendo el flujo de la intrusión, la dirección es `Computer -> User`.

Para explorar un grafo también es imprescindible definir los puntos finales (objetivos): «¿qué significa que todo ha terminado si se alcanza?». En la operación de Active Directory es habitual definir como **Tier 0** el conjunto de activos que pueden dominar todo el dominio, siguiendo el modelo de niveles administrativos de Microsoft (el antiguo modelo Tier, desarrollado hoy en el Enterprise Access Model). Tier 0 incluye grupos privilegiados como Domain Admins y Enterprise Admins, los controladores de dominio, la infraestructura de certificados (ADCS) y los servidores de sincronización con la nube. Solo cuando los puntos finales están claros se puede preguntar de forma mecánica «¿qué activos comunes tienen abierta una ruta hacia Tier 0?».

La idea de tratar los ataques como grafos no es en sí nueva. En la línea de la investigación académica, Oleg Sheyner y sus colegas mostraron en 2002 un método de generación automática de ataques en varias etapas mediante comprobación simbólica de modelos (symbolic model checking). En 2005, Xinming Ou y sus colegas publicaron **MulVAL**, que mejoró el problema de la escalabilidad con programación lógica basada en Datalog. El foco de la investigación inicial estaba sobre todo en las combinaciones de alcanzabilidad de red y vulnerabilidades de software. Las herramientas prácticas modernas, en cambio, pueden entenderse como una extensión del objetivo al mundo de las identidades y las relaciones de permisos, llevada a una forma aplicable a la operación cotidiana.

## BloodHound: convertir Active Directory en un grafo

El ejemplo representativo que popularizó de golpe el análisis de rutas de ataque en la práctica de la seguridad es **BloodHound**, desarrollado y mantenido por SpecterOps. BloodHound recopila los objetos y las relaciones de permisos de un entorno de Active Directory, los almacena en una base de datos de grafos y permite visualizarlos y explorarlos.

De la recopilación de datos se encargan recopiladores como **SharpHound**. SharpHound lanza consultas **LDAP** a los controladores de dominio para reunir información del directorio, como usuarios, grupos, equipos, OU, GPO y ACL. Al mismo tiempo, consulta cada equipo unido al dominio mediante protocolos de administración remota, como SAMR a través de canalizaciones con nombre de SMB, y recopila la lista de miembros de los grupos de administradores locales y la información sobre las sesiones iniciadas en ese momento (los datos que sustentan `HasSession`).

BloodHound tiene, a grandes rasgos, dos versiones: la **versión Legacy** y la **versión Community Edition (CE)**. La versión Legacy, antes muy utilizada, combinaba una aplicación de escritorio construida con Electron y Neo4j. La versión CE, hoy la predominante, se ha renovado como una aplicación web basada en Docker, con mejoras operativas como la ingesta de datos mediante API y la gestión de la autenticación. La versión comercial, BloodHound Enterprise, se sitúa también como una extensión de la misma base.

Los datos incorporados al grafo se pueden explorar con flexibilidad mediante **Cypher**, el lenguaje de consulta utilizado en Neo4j y sistemas similares. Por ejemplo, una consulta que busca la ruta más corta desde una usuaria común, `ALICE@CORP.LOCAL`, hasta `DOMAIN ADMINS@CORP.LOCAL` es la siguiente:

```cypher
MATCH (u:User {name: 'ALICE@CORP.LOCAL'})
MATCH (g:Group)
WHERE g.objectid ENDS WITH '-512'
MATCH p = shortestPath(
  (u)-[:MemberOf|AdminTo|HasSession|GenericAll|WriteDacl|ForceChangePassword*1..10]->(g)
)
RETURN p
```

Aquí se indican explícitamente los tipos de aristas que se van a recorrer y también se pone un límite al número de saltos. Esto se debe a que una búsqueda de longitud variable sin restricción de tipos puede devolver rutas que pasan por aristas que en sí mismas no constituyen pasos de un ataque, y puede resultar pesada en entornos grandes. Además, para designar Domain Admins no se usa el nombre, sino el sufijo del SID, `-512`, para evitar confusiones con un grupo propio del mismo nombre.

También es posible combinar los atributos de los nodos con la búsqueda de rutas. Si se quieren extraer, entre los usuarios habilitados que tienen configurado un nombre de principal de servicio (SPN) y que por tanto podrían ser objetivo de Kerberoasting (`hasspn: true`), las cuentas que poseen una ruta de ataque hasta Domain Admins, se puede escribir así:

```cypher
MATCH (u:User {hasspn: true, enabled: true})
MATCH (g:Group)
WHERE g.objectid ENDS WITH '-512'
MATCH p = shortestPath(
  (u)-[:MemberOf|AdminTo|HasSession|GenericAll|WriteDacl|ForceChangePassword*1..10]->(g)
)
RETURN p
```

La ventaja propia de la búsqueda en grafos es precisamente esta: en lugar de obtener simplemente «una lista de cuentas susceptibles de Kerberoasting», se puede acotar el resultado a «las cuentas que llegarían a Domain Admins si se quebrantara su contraseña».

Además, el BloodHound actual no se limita a los elementos básicos tradicionales del AD local. También admite rutas de **ADCS (Active Directory Certificate Services)**, en las que una mala configuración de las plantillas de certificados puede conducir a una escalada de privilegios, y rutas de entornos híbridos que atraviesan el AD local y **Microsoft Entra ID**. Avanza el trabajo de seguir en un único grafo los casos en los que una intrusión local se propaga a través de la infraestructura de sincronización hasta los privilegios en la nube, y también a la inversa.

Aquí conviene señalar dos advertencias prácticas importantes. En primer lugar, **BloodHound y SharpHound no deben ejecutarse nunca fuera del entorno de la propia organización con permiso explícito o de un entorno de pruebas aislado**. Como recopilan información con los mismos mecanismos que las herramientas de ataque, ejecutarlos sin permiso puede constituir un acceso no autorizado o una infracción de las normas internas o de los contratos. En segundo lugar, el propio acto de recopilar puede convertirse en objeto de detección por parte del lado defensivo. Si SharpHound se ejecuta con su configuración predeterminada, en poco tiempo lanza consultas LDAP y SMB/SAMR a muchos equipos del dominio, lo que provoca reacciones intensas en los productos de EDR, en los registros de auditoría de los controladores de dominio y en la supervisión de cuentas señuelo, entre otros controles. Incluso cuando el lado defensivo lo utiliza para diagnósticos internos o inventarios periódicos, es imprescindible coordinarse de antemano con el SOC y los equipos de operación, y acordar el equipo de origen y la franja horaria.

## Preguntas sobre el grafo y sus límites

Al reducir el entorno a un grafo se pueden plantear preguntas estructurales que en la época de las listas eran difíciles de formular. Las cuatro preguntas representativas son las siguientes:

1. **Ruta más corta (Shortest Path)**: desde un punto de partida dado (un usuario común que se supone comprometido, un equipo expuesto al exterior, etc.), ¿cuál es el número mínimo de saltos hasta el punto final (Tier 0)?
2. **Radio de impacto (Blast Radius)**: cuando un nodo se ve comprometido, ¿cuántos nodos son alcanzables desde él y hasta qué activos importantes se extiende el impacto?
3. **Punto de estrangulamiento (Choke Point)**: cuando existe una cantidad enorme de rutas de ataque, ¿por qué nodos o aristas pasan en común muchas de ellas? Un lugar por el que confluyen muchas rutas es también un lugar de alta centralidad y un candidato prioritario para la corrección.
4. **Corte mínimo (Minimum Cut)**: ¿cuál es el conjunto mínimo de aristas que hay que eliminar para cortar todas las rutas hasta el punto final? Mientras que el punto de estrangulamiento es «un lugar por el que pasan muchas rutas», el corte mínimo es «la combinación que corta todas las rutas»; ambos son conceptos distintos.

Por otro lado, el análisis de grafos también tiene límites claros. Para no confiar en exceso en el modelo, conviene tener presentes los siguientes puntos.

**La ruta más corta no es necesariamente la ruta más realista.** Esto se debe a que una ruta con menos saltos no tiene por qué ser la más sencilla para un atacante. Aunque una operación se resuelva en un solo salto, es frecuente que se elija una ruta que requiere tres saltos pero que avanza en silencio usando solo funciones estándar, frente a una técnica que el EDR detecta de inmediato. Mientras no se asignen pesos a las aristas (dificultad o probabilidad de detección), la ruta más corta no pasa de ser un punto de partida para la exploración.

**También hay que prestar atención a la frescura de la instantánea.** El grafo es una sección transversal del instante en que se recopiló. En particular, la información de sesión, como `HasSession`, cambia a cada momento con los inicios y cierres de sesión de los usuarios. Aunque en la recopilación de la semana pasada no hubiera ninguna ruta, si hoy un administrador inicia sesión por casualidad en otro equipo, en ese instante nace una ruta nueva.

**Los datos recopilados pueden tener huecos.** Según los permisos de la cuenta utilizada para la recopilación y la configuración del lado de destino, es posible que la información de sesión o las listas de administradores locales no puedan obtenerse en absoluto. En un grafo con datos incompletos, las rutas que deberían existir no se ven.

**Las técnicas que no están en el catálogo de aristas no se ven.** Una herramienta solo puede reconocer las aristas definidas de antemano como «relaciones aprovechables». Las vulnerabilidades no publicadas, las vías de escape en el comportamiento de aplicaciones internas propias, las notas con contraseñas guardadas en texto plano en un servidor de archivos compartido y elementos como el acceso físico o la ingeniería social no aparecen en el grafo si no se modelan explícitamente. Que en el grafo no aparezca ninguna ruta no es «una prueba de seguridad».

## La línea que genera grafos desde la lógica: comprobación de modelos, Datalog y Alloy

Existe también una línea que «genera» los grafos de ataque desde la lógica. La comprobación de modelos de Sheyner y sus colegas es su prototipo, y MulVAL escribe las premisas y las consecuencias de los ataques como reglas de inferencia de Datalog, extrayendo la traza de la derivación como grafo de ataque.

En esta línea, orientado al diseño, se sitúa **Alloy**, desarrollado por Daniel Jackson y sus colegas del MIT. Alloy es un método formal ligero para describir estructuras en lógica relacional de primer orden, y su Analyzer traslada el modelo a un solucionador SAT a través de Kodkod. Por ejemplo, si se definen los sujetos y las relaciones de permisos como relaciones, se escribe la afirmación «un sujeto con pocos privilegios no puede alcanzar Tier 0» y se ejecuta el análisis, cuando existe una configuración en la que sí se puede alcanzar, esa configuración se devuelve como contraejemplo. La cadena de relaciones dibujada en ese contraejemplo es, tal cual, una ruta de ataque.

En Alloy, la alcanzabilidad se expresa con el cierre transitivo de una relación. Si `canStep` es la relación que reúne las relaciones aprovechables, la afirmación se puede escribir así:

```alloy
sig Principal {
  canStep: set Principal
}
sig Tier0 in Principal {}

assert noEscalation {
  no u: Principal - Tier0 |
    some (Tier0 & u.^canStep)
}
check noEscalation for 6
```

En otras palabras, la búsqueda de rutas de ataque puede reformularse como «la búsqueda de contraejemplos frente a una afirmación de inalcanzabilidad». Otra diferencia respecto a la búsqueda en grafos es que, dado un diseño como relaciones, si no se encuentra ningún contraejemplo con alcance 6, se obtiene la garantía acotada de que «en ninguna configuración con seis sujetos o menos se produce una escalada».

Sin embargo, el análisis de Alloy solo es exhaustivo dentro del alcance delimitado, por ejemplo por el número de sujetos. Es adecuado para encontrar pronto defectos de diseño en modelos abstractos pequeños, pero no para resolver tal cual un entorno real con decenas de miles de nodos. Mantiene una relación de complementariedad con BloodHound, que busca en un grafo sobre los datos recopilados de un entorno real: tiempo de diseño frente a tiempo de operación. La exploración de modelos relacionales también se ha utilizado como componente del análisis de políticas, como en Margrave, una herramienta de análisis de configuraciones de cortafuegos que usa Kodkod internamente.

## Generalización: el trío de recopilación, semántica y consulta

Si se eleva un nivel la abstracción de lo discutido hasta ahora, se observa que un sistema de análisis de rutas de ataque se compone del siguiente «trío», sea cual sea la plataforma de destino:

1. **Recopilación (Collector)**: obtener una instantánea de la configuración, los permisos y el estado a partir de las API o los protocolos del entorno de destino.
2. **Semántica (Graph Model / Edge Semantics)**: definir, a partir de los datos brutos obtenidos, «qué es un nodo y qué relaciones son aristas aprovechables», y convertir los datos en un grafo.
3. **Consulta (Graph DB / Traversal)**: almacenar el grafo construido en una base de datos y buscar rutas más cortas, radios de impacto y puntos de estrangulamiento.

BloodHound es un buen ejemplo de este trío aplicado a Active Directory, pero la misma estructura se ha extendido también a los mundos de la nube y los contenedores. Al ordenar las herramientas y marcos de código abierto representativos, las diferencias se aprecian bien.

| Herramienta / mecanismo | Objetivo principal                                             | Función y características de la base de grafos                                            | Notas                                                                                  |
| :---------------------- | :------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| AzureHound              | Microsoft Entra ID / Azure                                     | Recopilador (Collector) para BloodHound                                                   | Los datos se incorporan a BloodHound y se analizan con Cypher                          |
| PMapper                 | AWS IAM                                                        | Construye y explora grafos de escalada de privilegios a partir de los permisos de AWS IAM | De NCC Group. Las actualizaciones del código en GitHub se detuvieron en agosto de 2024 |
| Cartography             | Infraestructura amplia: AWS / GCP / Okta / GitHub, entre otros | Base de grafos que integra activos y relaciones (Neo4j / Cypher)                          | Nacido en Lyft. Adoptado en 2024 como proyecto CNCF Sandbox                            |
| KubeHound               | Kubernetes                                                     | Análisis especializado en rutas de ataque dentro de un clúster (JanusGraph / Gremlin)     | De Datadog. Modela rutas de escape de contenedores y de escalada RBAC                  |
| BloodHound OpenGraph    | Cualquier plataforma o sistema interno                         | Marco de extensión que incorpora nodos y aristas personalizados                           | Permite analizar en BloodHound también datos ajenos a AD / Entra ID                    |

Si se mira además el ámbito comercial, el Security Graph que ofrecen las **CNAPP (Cloud-Native Application Protection Platform)**, como Wiz, se sitúa en esencia como una extensión de esta misma idea. Integra en un único grafo dominios separados (el IAM de la nube, el estado de exposición de la red al exterior, las vulnerabilidades dentro de máquinas virtuales y contenedores y la exposición de secretos) y pone de relieve riesgos compuestos, como «una carga de trabajo alcanzable desde internet, con una vulnerabilidad grave conocida y con un rol de IAM de altos privilegios asignado».

No obstante, trasladar tal cual el planteamiento de Active Directory al IAM en la nube tiene sus propias trampas. Los lenguajes de políticas como el de AWS IAM incluyen elementos `Condition` (condiciones como la IP de origen, si se usó MFA o la coincidencia de etiquetas), `Deny` explícitos, SCP (Service Control Policies) a nivel de organización, Permissions Boundaries y políticas basadas en recursos. Si todo esto se reduce a aristas binarias simples («tiene el permiso: se traza la arista; no lo tiene: no se traza»), se producen desviaciones respecto a la realidad. Por ejemplo, dibujar como arista incondicional un permiso que solo puede usarse desde una VPC de origen concreta aumenta los falsos positivos, y una interpretación errónea de las condiciones puede conducir también a falsos negativos que pasan por alto una ruta que en realidad sí se puede recorrer. Al convertir el IAM en la nube en un grafo, la precisión de la «semántica» de las aristas y el tratamiento de las condiciones previas influyen mucho en la fiabilidad del análisis.

## Relación de complementariedad con los escáneres basados en listas

El contraste entre listas y grafos es llamativo, pero eso no significa que los escáneres basados en listas dejen de ser necesarios. Ambos no se oponen, sino que mantienen una relación de complementariedad con funciones distintas.

Los escáneres basados en listas (escáneres de vulnerabilidades, comprobaciones de reglas individuales de CSPM, escáneres de secretos, etc.) destacan en la inspección exhaustiva del estado de cada activo. Sin embargo, para decidir en qué orden corregir la gran cantidad de hallazgos obtenidos se necesita el contexto de todo el entorno.

Ahí resulta eficaz la **integración que carga los CVE y los errores de configuración como atributos de los nodos del grafo**. Supongamos, por ejemplo, que se encuentra una vulnerabilidad grave con la misma puntuación CVSS en dos servidores. Uno está en un entorno de pruebas aislado de la red interna, un nodo sin sesiones de cuentas privilegiadas ni permisos. El otro está cerca de un equipo de salto accesible desde el exterior y se encuentra en una ruta desde la que se puede llegar en dos saltos a la base de datos de producción o a Tier 0.

Mirando solo la lista, ambos parecen tener la misma prioridad, pero al combinarlos con el grafo se ve de inmediato que el segundo debe atenderse con la máxima prioridad. A la inversa, solo con el análisis de grafos no se sabe «qué paquetes tienen qué CVE». La combinación realista para priorizar es usar las listas para sacar a la luz «la debilidad de los puntos» y los grafos para evaluar «el peligro como líneas».

## Usos desde el lado defensivo

Para que el análisis de rutas de ataque no se quede en un simple acto de diagnóstico y se convierta en un arma defensiva continua, hay varios puntos prácticos.

Lo primero que importa es la **recopilación periódica y la supervisión de diferencias**. Los permisos de AD y de la nube se deterioran poco a poco con los cambios operativos diarios. Aunque se ejecute BloodHound una sola vez y se elabore un informe impecable, al cabo de unos meses habrán surgido rutas nuevas. Si se toman instantáneas periódicamente y se establece un mecanismo que supervise las diferencias («¿ha aumentado alguna ruta nueva hacia Tier 0 desde la última recopilación?», «¿quién ha obtenido permisos indirectos sobre un grupo privilegiado?»), se puede detectar pronto la expansión de los permisos.

A continuación, conviene tener presente que la prioridad de corrección es **empezar por los puntos de estrangulamiento**. Al visualizar un grafo por primera vez, es frecuente encontrar cientos de rutas hasta Tier 0 y sentirse abrumado. Sin embargo, al observarlo con atención, no es raro que la mayoría de ellas pasen por una pertenencia concreta a un grupo, por un `GenericAll` sobre una cuenta de servicio antigua o por derechos de acceso excesivos a un servidor de salto compartido. En lugar de corregir los nodos terminales uno por uno, cortar la arista de un punto de estrangulamiento por el que confluyen muchas rutas puede bloquear de una vez la mayor parte del riesgo. Eso sí, si queda una vía alternativa, la ruta no desaparece. Después de cortar, hay que volver a recopilar siempre y comprobar que no queda otra vía.

Algo que se puede adoptar de inmediato, incluso antes de introducir herramientas, es el **hábito de preguntar en las revisiones de diseño «¿a cuántos saltos está la base de datos de producción desde aquí?»**. Al diseñar una nueva canalización de CI/CD, una herramienta interna o un equipo de salto para operaciones, basta con dibujar en una pizarra «si esta cuenta de servicio se filtra, ¿a cuántos saltos quedan la base de datos de producción o los privilegios de administrador de la nube?» y «¿qué arista habría que cortar para que resulte inalcanzable?» para prevenir con mayor facilidad las cadenas peligrosas de permisos.

Si se quiere captar la sensación del análisis de rutas de ataque con las propias manos, es seguro utilizar un entorno de reproducción dedicado en lugar del entorno de producción. Para el aprendizaje y la verificación de Active Directory existe **GOAD (Game of Active Directory)**, un entorno de laboratorio vulnerable con varios dominios publicado por Orange Cyberdefense. También se usa mucho **BadBlood**, que genera automáticamente en un AD de pruebas vacío una estructura compleja de usuarios, grupos y ACL muy parecida a la de una operación real. Probar una vez todo el proceso en un entorno virtual aislado, desde la recopilación hasta las consultas Cypher y la comprobación del corte de rutas, hace que la forma de ver el grafo encaje de golpe.

## Rutas de ataque en agentes de IA: ejemplo real y diseño

Hasta aquí se ha organizado la discusión presuponiendo AD y la nube, pero la misma estructura de grafo ya se ha convertido en una amenaza real también en los agentes de IA, que se han extendido con rapidez en los últimos años.

### Leer un ejemplo real: la ruta de ataque de EchoLeak

EchoLeak (CVE-2025-32711), publicado en 2025, es un ejemplo representativo de cómo una ruta de ataque de un agente de IA se convirtió en un incidente real. Fue una inyección de prompts de clic cero contra Microsoft 365 Copilot, descubierta por Aim Labs, y Microsoft respondió con una corrección del lado del servidor.

El diagrama de flujo de ataque publicado por Aim Labs representa bien esta cadena.

![Diagrama de flujo de ataque de EchoLeak](./bloodhound-attack-path-analysis/echoleak-attack-flow.png)

_Flujo de ataque de EchoLeak (fuente: [Aim Labs](https://www.aim.security/), diagrama citado de Infosecurity Magazine)_

Vista como un grafo, esta ruta forma la siguiente cadena:

| Etapa        | Nodos y aristas                                                                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intrusión    | El correo del atacante (entrada no confiable) llega al buzón de la víctima                                                                                      |
| Ingesta      | A raíz de una pregunta normal del usuario, la búsqueda (RAG) incorpora ese correo al contexto de Copilot                                                        |
| Ejecución    | El modelo ejecuta las instrucciones ocultas del correo y reúne información confidencial de correos y SharePoint                                                 |
| Exfiltración | La información reunida se incrusta en la URL de una imagen Markdown y se envía al servidor del atacante a través de un dominio de Microsoft que la CSP permitía |

En realidad también se combinaban evasiones del clasificador de inyección de prompts y del tratamiento de ocultación de enlaces. Aquí se ha simplificado para centrarse en la cadena de la ruta.

Cada elemento por separado es una función legítima. Incorporar correos, buscar documentos internos y mostrar imágenes son precisamente la utilidad de Copilot. El problema fue que estos tres elementos coincidieron en una misma sesión y se formó una ruta continua desde la entrada del atacante, pasando por la información confidencial, hasta el envío al exterior.

Simon Willison llamó a esta combinación **lethal trifecta** (el trío letal): acceso a datos no públicos, exposición a contenido no confiable y capacidad de comunicarse con el exterior. Agents Rule of Two, de Meta, convirtió esto en una regla de diseño. No obstante, la tercera propiedad es más amplia que la comunicación externa: se refiere a «cambiar el estado o comunicarse con el exterior». El requisito básico es mantener una sesión con un máximo de dos de las propiedades. Cuando se necesitan las tres, se exige intercalar una verificación confiable, como la aprobación humana, y no dejar que el agente actúe de forma autónoma. Reformulado en el lenguaje de los grafos: en una ruta en la que coinciden las tres propiedades, hay que situar la verificación en una posición a la que no se pueda llegar sin aprobación.

### Verificar con Alloy en tiempo de diseño que la aprobación no se puede eludir

Este requisito se puede comprobar de antemano no con la exploración del grafo en tiempo de operación, sino con un modelo en tiempo de diseño. Al adaptar a los agentes el ejemplo de Alloy presentado antes, la afirmación se convierte, para la relación `canFlow` («la dirección en la que se propagan la intrusión o la influencia») entre componentes, en lo siguiente: «en el grafo sin el componente de aprobación, no se puede llegar desde una fuente de entrada no confiable hasta un destino de envío externo». Conviene señalar que esta afirmación omite la condición de los datos no públicos de las tres condiciones de la Rule of Two y la simplifica en una forma más fuerte, que prohíbe la propia alcanzabilidad desde la fuente de entrada hasta el destino de envío.

```alloy
sig Component {
  canFlow: set Component
}
sig UntrustedSource in Component {}
sig ExternalSink in Component {}
one sig Approval in Component {}

// Relación que conserva solo las transiciones que no pasan por la aprobación
fun stepWithoutApproval: Component -> Component {
  canFlow - (Component -> Approval) - (Approval -> Component)
}

assert noBypass {
  no s: UntrustedSource, t: ExternalSink |
    t in s.^stepWithoutApproval
}
check noBypass for 8
```

Los dos diagramas siguientes aplican este modelo a diseños concretos. A la izquierda, un diseño en el que el envío externo pasa siempre por la aprobación; a la derecha, un diseño en el que queda una ruta directa desde el agente hasta el envío externo.

<AgentApprovalDiagram />

Si un diseño no cumple esta afirmación, Alloy devuelve como contraejemplo la configuración de la ruta de elusión. Esa es, tal cual, una ruta de ataque encontrada antes de la implementación. A la inversa, si no hay contraejemplos dentro del alcance, se obtiene la garantía acotada de que «no existe ninguna ruta que llegue al exterior sin pasar por la aprobación». Hay que tener en cuenta que lo que verifica esta afirmación es solo la estructura del grafo. Que la aprobación pueda rechazar en la práctica una solicitud incorrecta depende de la corrección del propio mecanismo de aprobación.

Aunque se hable de una «ruta directa al envío externo», en el código real no existe ninguna función para robar datos. Las vías de elusión suelen surgir en las dos formas siguientes.

La primera son las herramientas genéricas. Si se entrega como herramienta un `fetch` capaz de solicitar URL arbitrarias, operaciones de navegador o ejecución de código con acceso a la red, el envío se consuma con solo colocar los datos en la cadena de consulta de una petición GET. Aunque en la lista de herramientas no haya ninguna herramienta dedicada al envío, en términos de alcanzabilidad es lo mismo que si existiera un nodo de envío.

```ts
// Un diseño con elusión: basta alinear las herramientas para que se cree una ruta de envío
const agent = createAgent({
	tools: [
		searchMail(), // Puede leer datos confidenciales
		fetchUrl(), // Puede hacer GET a URL arbitrarias, así que puede enviar datos en la consulta
	],
});
```

La segunda es la obtención implícita. La exfiltración de EchoLeak no fue código de envío, sino la obtención automática de una imagen Markdown. Si el lado que muestra la salida del modelo obtiene las URL, esa propia canalización de visualización se convierte en destino de envío externo.

Frente a esto, en un diseño seguro el envío no se convierte en una herramienta del LLM, sino que lo ejecuta el código normal solo cuando ha pasado la aprobación.

```ts
// Un diseño seguro: el envío está fuera de las herramientas y no se ejecuta sin aprobación
const draft = await agent.compose(); // El LLM llega hasta el borrador
if (await approve(draft)) {
	// Aprobación de una persona o de un verificador
	await mailer.send(draft); // El envío lo ejecuta el código normal
}
```

Lo esencial no es pedir en un prompt «confírmalo antes de enviar», sino estructurar el sistema de modo que no se pueda llegar al código que envía sin aprobación. La afirmación de Alloy comprueba precisamente esta alcanzabilidad.

Esta configuración de herramientas se puede convertir tal cual en un modelo de Alloy. Se traducen las capacidades de las herramientas a aristas y se fijan el correo del atacante como fuente de entrada y el envío externo como destino.

```alloy
one sig AttackerMail, Agent, Mailbox, FetchTool, Renderer, Mailer, ExternalSend
  extends Component {}
fact {
  UntrustedSource = AttackerMail
  ExternalSink = ExternalSend
}

// Un diseño con elusión: fetchUrl y el renderizado se convierten en rutas de envío
pred toolsDesign {
  canFlow = AttackerMail->Agent + Agent->Mailbox
          + Agent->FetchTool + FetchTool->ExternalSend
          + Agent->Renderer + Renderer->ExternalSend
}
```

La comprobación se escribe situando la afirmación bajo el supuesto del predicado del diseño.

```alloy
assert toolsSafe {
  toolsDesign => (no s: UntrustedSource, t: ExternalSink |
    t in s.^stepWithoutApproval)
}
check toolsSafe for 8
```

Al comprobar la afirmación anterior con esta configuración, se devuelve un contraejemplo, en la forma de que existe una ruta `Agent -> FetchTool -> ExternalSend` que no pasa por la aprobación. En una configuración que limita el envío únicamente al Mailer, situado tras la aprobación, no se devuelve ningún contraejemplo. En ambos casos, el autor los ejecutó localmente con Alloy 6 y confirmó los resultados.

No obstante, Alloy comprueba el modelo, no el código en sí. Extraer las aristas, como «fetchUrl cuenta como capacidad de envío» o «el renderizador también se convierte en destino de envío», es un trabajo externo al modelo. Si aquí se escapa algo, incluso un diseño inseguro devolverá «sin contraejemplos». En términos de BloodHound, esto corresponde al recopilador, y es el punto más crítico.

Frente a la exploración de tipo BloodHound, que saca a la luz en tiempo de operación «si existe una ruta en el entorno real», este uso verifica en tiempo de diseño «si el diseño es tal que no se puede formar ninguna ruta». Como los permisos de las herramientas de un agente y la división de las sesiones suelen decidirse antes de la implementación, el análisis de rutas de ataque se adapta bien a un ir y venir entre el tiempo de diseño y el tiempo de operación.

También han aparecido implementaciones que trasladan esta idea a la infraestructura de agentes. AgentHound es un marco de seguridad ofensiva de código abierto que se presenta como «BloodHound for the agentic stack». Sus recopiladores reúnen configuraciones y credenciales de los agentes, así como servidores MCP alcanzables y pasarelas de modelos, entre otros; por su parte, el servidor de análisis permite consultar las cadenas de credenciales y las rutas que conducen a la exfiltración de datos en forma de grafo de ataque. El objetivo se ha desplazado de AD a la infraestructura de agentes, pero la estructura de recopilación, semántica y consulta se mantiene intacta.

## Opinión: juzgar también los permisos de los agentes por su alcanzabilidad

Este capítulo es la opinión personal del autor, a partir de los hechos expuestos hasta aquí.

Al mirar la ruta de EchoLeak, tengo la sensación de que las palabras de Lambert se aplican tal cual a los agentes de IA. Las listas de herramientas permitidas que se entregan a un agente y las comprobaciones de configuración por servidor MCP son exactamente «listas». Lo que utilizó el atacante, en cambio, fue un «grafo» que conectaba funciones legítimas: la ingesta de correos, la búsqueda y la visualización de imágenes. Considero que la seguridad de un agente debe juzgarse no por qué herramientas se permitieron, sino por si se puede llegar, desde la entrada no confiable hasta la acción hacia el exterior, sin pasar por la aprobación. Sobre esa base, sostengo los cuatro puntos siguientes.

El primero es que el punto crítico no está en la comprobación, sino en la recopilación. Las comprobaciones de Alloy se pueden ejecutar mecánicamente, pero plasmar como aristas el hecho de que `fetchUrl` posee capacidad de envío o de que el renderizador obtiene imágenes automáticamente es, por ahora, un trabajo humano. BloodHound se asentó en la práctica porque SharpHound pudo recopilar las aristas de forma mecánica. También para los agentes, considero necesario un mecanismo en el que las herramientas y los servidores MCP declaren capacidades como «lee datos no públicos», «incorpora entrada no confiable» o «actúa hacia el exterior», y a partir de ahí se pueda construir el grafo. Para una herramienta que no declara capacidades, el valor predeterminado seguro sería tratarla como si poseyera las tres propiedades.

El segundo es que la aprobación debe situarse no como «un lugar por el que pasan muchas rutas», sino como un «corte». Si al eliminar la aprobación la fuente de entrada y el destino de envío no quedan desconectados, basta con que quede una sola vía de elusión para que pierda su sentido. El método de pedir en un prompt «confírmalo antes de enviar» no corta una arista, sino que solo cambia ligeramente su peso.

El tercero es que reducir el número de aprobaciones también forma parte del diseño. Si se intercala la aprobación humana en todas las operaciones, la fatiga de alertas mencionada al principio reaparece como fatiga de aprobación. Si quienes aprueban empiezan a dejar pasar las solicitudes sin leer su contenido, el corte se convierte en una mera formalidad. Lo realista es dividir las sesiones siguiendo la Rule of Two, reducir primero las propias rutas en las que coinciden las tres propiedades y, después, situar la aprobación solo en las pocas rutas que queden.

El cuarto es no dar esta comprobación por terminada en una sola vez. Igual que los permisos de AD se deterioran con los cambios diarios, la configuración de herramientas de un agente cambia con cada función que se añade. Si las herramientas se incorporan mediante solicitudes de incorporación de cambios (pull requests), generar el modelo a partir de las declaraciones de capacidades y ejecutar la comprobación `noBypass` en CI permite supervisar como una diferencia «si una herramienta nueva ha creado una vía de elusión». Tratar la recopilación periódica en tiempo de operación y la comprobación de modelos en tiempo de diseño como una misma «supervisión de diferencias de alcanzabilidad»: esa es, en mi opinión, la forma del análisis de rutas de ataque en la era de los agentes.

## Resumen

Permisos y configuraciones que por separado parecen inofensivos pueden convertirse en una ruta de intrusión fatal según cómo se conecten. Al captar las debilidades individuales con una lista y, a la vez, volver a concebir el entorno como un grafo de nodos, aristas y puntos finales, se hacen visibles las rutas que deben cortarse con prioridad.

Este marco de «recopilación, semántica y consulta» se ha extendido desde el análisis de AD, representado por BloodHound, hasta el IAM en la nube y Kubernetes. Los agentes de IA no son una excepción: EchoLeak mostró que una cadena de funciones legítimas puede convertirse en una ruta de ataque. En tiempo de operación se puede explorar el grafo del entorno real para sacar a la luz las rutas, y en tiempo de diseño se puede verificar de forma acotada, con una comprobación de modelos como la de Alloy, que «no existe ninguna ruta que eluda la aprobación». Sin embargo, en ambos casos la fiabilidad del resultado la determina lo correctamente que se hayan captado las aristas, y que no se encuentre ninguna ruta no constituye una prueba de seguridad.

La perspectiva de preguntar «¿a cuántos saltos están los activos importantes desde aquí?» se convierte en una base que sirve tanto para el diseño como para la operación del lado defensivo.

## Referencias

- [Defenders think in lists. Attackers think in graphs. (John Lambert, Microsoft, 2015)](https://learn.microsoft.com/en-us/archive/blogs/johnla/defenders-think-in-lists-attackers-think-in-graphs-as-long-as-this-is-true-attackers-win)
- Sheyner, O. et al. "Automated Generation and Analysis of Attack Graphs", IEEE Symposium on Security and Privacy, 2002
- Ou, X. et al. "MulVAL: A Logic-based Network Security Analyzer", USENIX Security Symposium, 2005
- [BloodHound Documentation (SpecterOps)](https://bloodhound.specterops.io/)
- [Alloy Tools](https://alloytools.org/)
- [CVE-2025-32711 (Microsoft Security Update Guide)](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-32711)
- [The lethal trifecta for AI agents (Simon Willison)](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
- [Agents Rule of Two (Meta AI)](https://ai.meta.com/blog/agents-rule-of-two/)
- [M365 Copilot: New Zero-Click AI Flaw Allows Corporate Data Theft (Infosecurity Magazine)](https://www.infosecurity-magazine.com/news/microsoft-365-copilot-zeroclick-ai/)
- [AgentHound (GitHub)](https://github.com/adithyan-ak/agenthound)
- [SpecterOps/AzureHound (GitHub)](https://github.com/SpecterOps/AzureHound)
- [Sitio oficial de SpecterOps](https://specterops.io/)
- [SpecterOps/BloodHound (GitHub)](https://github.com/SpecterOps/BloodHound)
- [DataDog/KubeHound (GitHub)](https://github.com/DataDog/KubeHound)
- [cartography-cncf/cartography (GitHub)](https://github.com/cartography-cncf/cartography)
- [nccgroup/PMapper (GitHub)](https://github.com/nccgroup/PMapper)
- [Orange-Cyberdefense/GOAD (GitHub)](https://github.com/Orange-Cyberdefense/GOAD)
- [davidprowe/badblood (GitHub)](https://github.com/davidprowe/badblood)
