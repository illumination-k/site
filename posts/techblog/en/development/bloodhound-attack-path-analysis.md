---
uuid: 1ad87ca1-7f9a-49af-92a6-5c4a33901ed6
title: "BloodHound and Attack Path Analysis: Attackers Think in Graphs"
description: "Attack path analysis with BloodHound maps permission chains as graphs, beyond list-based vulnerability management, with cloud, agent, and Alloy examples."
category: techblog
lang: en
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

This article explains attack path analysis, an approach that treats chains of permissions in Active Directory and cloud environments as a graph, with BloodHound as its central example.
It covers the abstract model, a comparison of representative tools, and practical ways for defenders to use the approach.
It does not, however, explain concrete exploitation steps or intrusion techniques.

## TL;DR

- A "list" that lines up vulnerabilities and misconfigurations one by one tends to miss the structure in which permissions and sessions that look harmless on their own chain together into a takeover of privileged access.
- Attack path analysis models an environment as a directed graph: accounts and machines are nodes, abusable permissions and state transitions are edges, and Tier 0 assets such as Domain Admins are the endpoints.
- Tools represented by BloodHound consist of a trio: collection, semantics, and querying. The same idea has been generalized to AWS IAM, Kubernetes, and the Security Graph features of commercial CNAPP products.
- Graph analysis does not replace list-based scanners; it complements them. On the defensive side, it works as an operational practice of cutting paths starting from choke points, and as a thinking framework during design reviews.
- The same applies to AI agents: an attack path forms when private data, untrusted input, and the ability to act externally come together in a single session (EchoLeak). At design time, model checking with tools such as Alloy can verify, within a bounded scope, that no path bypasses approval.

## Lists and Graphs: Permissions That Look Harmless Alone Can Chain Together

One widely quoted line in security operations comes from a 2015 blog post by John Lambert of Microsoft:

> "Defenders think in lists. Attackers think in graphs. As long as this is true, attackers win."

Defenders tend to manage their environment as "lists": asset inventories, account listings, vulnerability scan results, and lists of SIEM alerts. Lists are convenient for inventories and audits, but they cannot express the relationships between rows. As a result, even when a vulnerability scanner produces a flood of findings, it is hard to judge which of them would actually lead to a fatal compromise, and this contributes to what is often called alert fatigue.

Attackers, by contrast, look at a path: how to move from the foothold they currently hold to the asset they want. In real operations, settings that look operationally reasonable in isolation, or permissions that appear to have low severity, can chain together over several steps and let an ordinary user reach administrator privileges for the entire domain (Domain Admins).

Consider a chain like the following. An ordinary help desk user, `alice`, belongs to the `HelpDesk` group. That group has local administrator rights on an internal machine, `WKSTN-01`, and, as it happens, a session belonging to an operations account, `ops_admin`, was left behind on that machine. Suppose further that `ops_admin` has been granted full control (`GenericAll`) over a deployment account, `svc_deploy`, and that `svc_deploy` belongs to `Domain Admins`.

<AttackPathGraph />

If you cut out the individual elements and view them as a list, none of them may immediately look like a "critical vulnerability." It is common for a help desk to be a local administrator on machines, and settings that let a specific operations account manage a service account tend to linger through handovers. But connect them as a graph, and a structure emerges: the moment `alice`'s machine is compromised, for example through phishing, the entire domain could be taken over in five hops.

## The Abstract Model: Nodes, Edges, and Endpoints

The essence of attack path analysis is to abstract a complex IT environment into three elements: "nodes (vertices)," "edges (directed edges)," and "endpoints (the goals to protect)." Using Active Directory as an example, the representative nodes and edges can be organized as follows.

| Element | Examples of types                      | Meaning in the graph                                                                                          |
| :------ | :------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| Node    | User / Group / Computer / GPO / Domain | A principal that holds permissions, or an object that can be controlled or compromised                        |
| Edge    | `MemberOf`                             | A relationship in which membership in a group lets you inherit that group's permissions                       |
| Edge    | `AdminTo`                              | A relationship in which you hold local administrator rights over the target computer                          |
| Edge    | `HasSession`                           | A relationship in which a user's active session exists on the target computer                                 |
| Edge    | `GenericAll`                           | A relationship in which you hold full control over the target object                                          |
| Edge    | `WriteDacl`                            | A relationship in which you can rewrite the target's access control list (ACL) and grant yourself permissions |

What matters here is how edges are distinguished. Ordinary vulnerability management focuses on software flaws such as CVEs, but the edges of an attack path graph do not represent CVEs themselves. An edge represents "a permission relationship or state transition that an attacker can abuse." A misconfiguration, an excessive delegation, or even a legitimate feature configured exactly as intended is drawn as an edge if it lets a compromise advance to the next node.

Another point where first-time readers of these graphs often stumble is the direction of `HasSession`. In natural language, "user `ops_admin` is logged in to machine `WKSTN-01`," so it is tempting to imagine a `User -> Computer` arrow. In a BloodHound graph, however, the edge is drawn as `Computer -> User`. The reason is clear: edges in an attack path graph represent not "facts of ownership or use" but "the direction in which a compromise propagates." An attacker who gains administrator rights on `WKSTN-01` can extract credentials or tokens from memory and pivot to `ops_admin`, a user who has a session there. The edge therefore follows the flow of compromise: `Computer -> User`.

To explore a graph, you also need to define the endpoints (targets): "where, if reached, is it over?" In Active Directory operations, it is common to define the set of assets that can control the entire domain as **Tier 0**, following Microsoft's administrative tier model (the former Tier model, now developed into the Enterprise Access Model). Tier 0 includes privileged groups such as Domain Admins and Enterprise Admins, domain controllers, the certificate infrastructure (ADCS), and synchronization servers that connect to the cloud. Only once the endpoints are clear can you mechanically ask, "which ordinary assets have an open path to Tier 0?"

The idea of treating attacks as graphs is not itself new. In the academic lineage, Oleg Sheyner and colleagues showed in 2002 how to automatically generate multistage attacks using symbolic model checking. In 2005, Xinming Ou and colleagues published **MulVAL**, which improved the scalability problem with logic programming based on Datalog. Early research focused mainly on combinations of network reachability and software vulnerabilities. Modern practical tools, by contrast, can be seen as extending the target to the world of identities and permission relationships, and bringing the approach into a form that fits day-to-day operations.

## BloodHound: Turning Active Directory into a Graph

The representative example that rapidly popularized attack path analysis in security practice is **BloodHound**, developed and maintained by SpecterOps. BloodHound collects the objects and permission relationships of an Active Directory environment, stores them in a graph database, and makes them available for visualization and exploration.

Data collection is handled by collectors such as **SharpHound**. SharpHound issues **LDAP** queries to domain controllers to gather directory information such as users, groups, computers, OUs, GPOs, and ACLs. At the same time, it queries each domain-joined computer through remote administration protocols such as SAMR over SMB named pipes, collecting the membership of local administrator groups and information about currently logged-in sessions (the data behind `HasSession`).

BloodHound broadly comes in two forms: the **Legacy version** and the **Community Edition (CE) version**. The once widely used Legacy version combined an Electron desktop application with Neo4j. The CE version, now the mainstream one, has been rebuilt as a Docker-based web application, with operational improvements such as API-based data ingestion and authentication management. The commercial BloodHound Enterprise is also an extension of the same foundation.

Once data is loaded into the graph, it can be explored flexibly with **Cypher**, the query language used by Neo4j and similar systems. For example, a query that finds the shortest path from an ordinary user, `ALICE@CORP.LOCAL`, to `DOMAIN ADMINS@CORP.LOCAL` looks like this:

```cypher
MATCH (u:User {name: 'ALICE@CORP.LOCAL'})
MATCH (g:Group)
WHERE g.objectid ENDS WITH '-512'
MATCH p = shortestPath(
  (u)-[:MemberOf|AdminTo|HasSession|GenericAll|WriteDacl|ForceChangePassword*1..10]->(g)
)
RETURN p
```

Here, the types of edges to traverse are stated explicitly, and the number of hops is capped. An unrestricted variable-length search can return paths that pass through edges that are not themselves steps of an attack, and it can also become expensive in large environments. Also, Domain Admins is specified not by name but by the SID suffix `-512`, to avoid confusion with a custom group of the same name.

Attributes of nodes can also be combined with path searches. If you want to extract, among enabled users that have a service principal name (SPN) set and could therefore be targets of Kerberoasting (`hasspn: true`), those accounts that have an attack path to Domain Admins, you can write:

```cypher
MATCH (u:User {hasspn: true, enabled: true})
MATCH (g:Group)
WHERE g.objectid ENDS WITH '-512'
MATCH p = shortestPath(
  (u)-[:MemberOf|AdminTo|HasSession|GenericAll|WriteDacl|ForceChangePassword*1..10]->(g)
)
RETURN p
```

The strength of graph search is precisely this: instead of producing "a list of Kerberoastable accounts," you can narrow the result to "accounts that would reach Domain Admins if their passwords were cracked."

Moreover, current BloodHound goes beyond the basic elements of traditional on-premises AD. It also supports paths involving **ADCS (Active Directory Certificate Services)**, where misconfigured certificate templates can lead to privilege escalation, and paths in hybrid environments that span on-premises AD and **Microsoft Entra ID**. Work is progressing on tracing, within a single graph, cases where an on-premises compromise spreads through the synchronization infrastructure to cloud privileges, and vice versa.

Two important practical cautions are worth stating here. First, **you must never run BloodHound or SharpHound anywhere other than your own organization's environment with explicit permission, or an isolated test environment**. Because these tools collect information using the same mechanisms as attack tools, running them without permission can amount to unauthorized access or a violation of internal rules or contracts. Second, the act of collection itself can trigger defensive detection. Running SharpHound with its default settings sends LDAP and SMB/SAMR queries to many machines in the domain over a short period, which reacts strongly with EDR products, domain controller audit logs, honey account monitoring, and similar controls. Even when defenders use it for internal diagnostics or periodic inventories, it is essential to coordinate in advance with the SOC and operations teams and agree on the source host and time window.

## Questions on the Graph, and Its Limits

Once an environment is reduced to a graph, you can ask structural questions that were hard to formulate in the list era. Four representative questions follow.

1. **Shortest Path**: From a given starting point (an ordinary user assumed to be compromised, an externally exposed machine, and so on), what is the minimum number of hops to the endpoint (Tier 0)?
2. **Blast Radius**: When a given node is compromised, how many nodes are reachable from it, and which important assets does the impact reach?
3. **Choke Point**: When there are enormous numbers of attack paths, which nodes or edges do many of them pass through in common? A place where many paths converge is also a highly central place, and a priority candidate for fixing.
4. **Minimum Cut**: What is the smallest set of edges that must be removed to sever every route to the endpoint? A choke point is "a place many paths pass through," whereas a minimum cut is "a combination that severs all paths"; the two are different concepts.

Graph analysis, however, also has clear limits. To avoid overtrusting the model, keep the following points in mind.

**The shortest path is not necessarily the most realistic path.** A route with fewer hops is not necessarily the easiest route for an attacker. Even if an operation takes only one hop, a route that takes three hops but passes quietly using only standard features may well be chosen over a technique that EDR detects immediately. Unless edges are weighted (by difficulty or likelihood of detection), the shortest path is no more than a starting point for exploration.

**The freshness of the snapshot also needs care.** A graph is a cross-section at the moment of collection. Session information such as `HasSession` in particular changes moment by moment as users log on and off. Even if last week's collection showed no path, if an administrator happens to sign in to another machine today, a new path is born at that instant.

**The collected data can have gaps.** Depending on the permissions of the account used for collection and the settings on the target side, session information or lists of local administrators may not be obtainable at all. In a graph with missing data, paths that should exist remain invisible.

**Techniques outside the edge catalog are invisible.** A tool can only recognize edges that have been defined in advance as "abusable relationships." Undisclosed vulnerabilities, loopholes in the behavior of in-house applications, password notes left in plaintext on a shared file server, and elements such as physical access or social engineering do not appear on the graph unless they are modeled explicitly. The absence of a path on the graph is not "proof of safety."

## The Lineage That Generates Graphs from Logic: Model Checking, Datalog, and Alloy

There is also a lineage that "generates" attack graphs from logic. The model checking work of Sheyner and colleagues is its prototype, and MulVAL writes the preconditions and consequences of attacks as Datalog inference rules, extracting the trace of the derivation as an attack graph.

Positioned toward design within this lineage is **Alloy**, developed by Daniel Jackson and colleagues at MIT. Alloy is a lightweight formal method for describing structures in first-order relational logic, and its Analyzer lowers a model through Kodkod to a SAT solver. For example, if you define principals and permission relationships as relations, write the assertion "a low-privilege principal cannot reach Tier 0," and run the analysis, then whenever a configuration exists in which Tier 0 can be reached, that configuration is returned as a counterexample. The chain of relationships drawn in that counterexample is, just as it is, an attack path.

In Alloy, reachability is expressed with the transitive closure of a relation. If `canStep` is the relation that collects the abusable relationships, the assertion can be written as follows:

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

In other words, attack path search can be restated as "a search for counterexamples to an assertion of unreachability." Another difference from graph search is that, given a design as relations, if no counterexample is found at scope 6, you obtain the bounded guarantee that "no escalation occurs in any configuration with at most six principals."

Alloy's analysis, however, is exhaustive only within a bounded scope, such as the number of principals. It is well suited to finding design flaws early in small abstract models, but not to solving a real environment with tens of thousands of nodes as it is. It stands in a complementary relationship with BloodHound, which searches a graph over data collected from a real environment: design time versus operation time. Relational model exploration has also been used as a component of policy analysis, as in Margrave, a firewall configuration analysis tool that uses Kodkod internally.

## Generalization: The Trio of Collection, Semantics, and Querying

Abstracting the discussion so far by one level, an attack path analysis system consists of the following "trio," regardless of the target platform:

1. **Collection (Collector)**: Obtain a snapshot of settings, permissions, and state from the target environment's APIs or protocols.
2. **Semantics (Graph Model / Edge Semantics)**: Define, from the raw data obtained, "what is a node and which relationships are abusable edges," and convert the data into a graph.
3. **Querying (Graph DB / Traversal)**: Store the constructed graph in a database and search for shortest paths, blast radii, and choke points.

BloodHound is a good example of this trio implemented for Active Directory, but the same structure has spread to the worlds of cloud and containers. Lining up representative open source tools and frameworks makes the differences clear.

| Tool / mechanism     | Main targets                                             | Role and characteristics of the graph foundation                             | Notes                                                                 |
| :------------------- | :------------------------------------------------------- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| AzureHound           | Microsoft Entra ID / Azure                               | A collector for BloodHound                                                   | Data is loaded into BloodHound itself and analyzed with Cypher        |
| PMapper              | AWS IAM                                                  | Builds and explores privilege escalation graphs from AWS IAM permissions     | Made by NCC Group. Code updates on GitHub stopped in August 2024      |
| Cartography          | Broad infrastructure: AWS / GCP / Okta / GitHub and more | A graph foundation that unifies assets and relationships (Neo4j / Cypher)    | Originated at Lyft. Adopted as a CNCF Sandbox project in 2024         |
| KubeHound            | Kubernetes                                               | Analysis specialized in attack paths within a cluster (JanusGraph / Gremlin) | Made by Datadog. Models container escape and RBAC escalation paths    |
| BloodHound OpenGraph | Any platform or in-house system                          | An extension framework that ingests custom nodes and edges                   | Data beyond AD / Entra ID can also be analyzed together in BloodHound |

Looking further at the commercial space, the Security Graph offered by **CNAPP (Cloud-Native Application Protection Platform)** products such as Wiz is essentially an extension of the same idea. It integrates separate domains (cloud IAM, network exposure to the outside, vulnerabilities inside virtual machines and containers, and exposed secrets) into a single graph, bringing compound risks into relief, such as "a workload that is reachable from the internet, has a known critical vulnerability, and is assigned a highly privileged IAM role."

However, carrying the Active Directory mindset directly over to cloud IAM has its own pitfalls. Policy languages such as AWS IAM include `Condition` elements (conditions such as source IP, whether MFA was used, and tag matches), explicit `Deny` statements, organization-level SCPs (Service Control Policies), Permissions Boundaries, and resource-based policies. If these are flattened into simple binary edges ("has the permission: draw an edge; does not: do not draw one"), the result diverges from reality. For example, drawing a permission that can only be used from a specific source VPC as an unconditional edge increases false positives, and misinterpreting a condition can also lead to false negatives that miss a path that is actually passable. When turning cloud IAM into a graph, the precision of the edge "semantics" and the handling of preconditions greatly affect the reliability of the analysis.

## Complementarity with List-Based Scanners

The contrast between lists and graphs is striking, but it does not make list-based scanners unnecessary. The two are not in opposition; they are complementary, with different roles.

List-based scanners (vulnerability scanners, individual rule checks in CSPM, secret scanners, and the like) excel at exhaustively inspecting the state of individual assets. To decide in what order to fix the large number of findings they produce, however, you need the context of the whole environment.

This is where the **integration of CVEs and misconfigurations as node attributes on the graph** becomes effective. Suppose, for example, that a critical vulnerability with the same CVSS score is found on two servers. One is in an isolated test environment on the internal network, a node with neither privileged account sessions nor permissions. The other is close to a jump host accessible from outside, and sits on a route from which the production database or Tier 0 can be reached in two hops.

Viewed as a list alone, the two appear to have the same priority, but combined with the graph, it is immediately clear that the latter should be addressed first. Conversely, graph analysis alone cannot tell you "which packages have which CVEs." The realistic way to prioritize is the combination: use lists to uncover "weaknesses at points," and graphs to evaluate "danger as lines."

## How Defenders Can Use It

To turn attack path analysis from a one-off diagnostic event into a continuing defensive asset, there are several practical points.

First, **periodic collection and difference monitoring** matter. Permissions in AD and the cloud degrade little by little through everyday operational changes. Even if you run BloodHound once and produce a clean report, new paths will have grown a few months later. By collecting snapshots periodically and monitoring the differences ("has a new path to Tier 0 appeared since the last collection?" "who has gained indirect rights over a privileged group?"), you can notice permission bloat early.

Next, be conscious of fixing in **order from the choke points**. When you visualize a graph for the first time, you may find hundreds of paths to Tier 0 and feel overwhelmed. On closer observation, however, it is not uncommon for most of them to pass through one particular group membership, a `GenericAll` grant over an old service account, or excessive access rights to a shared jump host. Rather than fixing leaf nodes one by one, cutting the edge at a choke point where many paths converge can block most of the risk at once. That said, if a detour remains, the path does not disappear. After cutting, always collect again and confirm that no other route remains.

Something you can adopt right away, even before introducing tools, is the **habit of asking in design reviews, "how many hops from here to the production DB?"** When designing a new CI/CD pipeline, an internal tool, or an operations jump host, simply sketching on a whiteboard "if this service account leaks, how many hops to the production database or cloud administrator privileges?" and "which edge, if cut, would make it unreachable?" makes dangerous chains of permissions easier to prevent.

If you want to get a feel for attack path analysis hands-on, it is safer to use a dedicated reproduction environment rather than a production one. For learning and testing Active Directory, there is **GOAD (Game of Active Directory)**, a vulnerable lab environment with a multi-domain configuration published by Orange Cyberdefense. **BadBlood** is also widely used: it automatically generates a complex structure of users, groups, and ACLs, much like a real operation, in an empty test AD. Running through the whole flow in an isolated virtual environment, from collection to Cypher queries to verifying that a path has been cut, makes the graph click into place all at once.

## Attack Paths in AI Agents: A Real Example and Design

So far, the discussion has assumed AD and the cloud, but the same graph structure has already become a real threat in AI agents, which have spread rapidly in recent years.

### Reading a Real Example: The EchoLeak Attack Path

EchoLeak (CVE-2025-32711), disclosed in 2025, is a representative example of an AI agent attack path becoming an actual incident. It was a zero-click prompt injection against Microsoft 365 Copilot, discovered by Aim Labs, and Microsoft addressed it with a server-side fix.

The attack flow diagram published by Aim Labs captures this chain well.

![EchoLeak attack flow diagram](./bloodhound-attack-path-analysis/echoleak-attack-flow.png)

_EchoLeak attack flow (source: [Aim Labs](https://www.aim.security/), diagram as published in Infosecurity Magazine)_

Viewed as a graph, this route forms the following chain.

| Stage        | Nodes and edges                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intrusion    | The attacker's email (untrusted input) arrives in the victim's mailbox                                                                            |
| Ingestion    | Triggered by the user's ordinary question, retrieval (RAG) brings that email into Copilot's context                                               |
| Execution    | The model follows hidden instructions in the email and gathers confidential information from email and SharePoint                                 |
| Exfiltration | The gathered information is embedded in the URL of a Markdown image and sent to the attacker's server via a Microsoft domain that the CSP allowed |

In reality, evasions of the prompt injection classifier and of link redaction were also combined into the attack. The description here is simplified to focus on the chain of the route.

Each individual element is a legitimate feature. Ingesting email, searching internal documents, and displaying images are precisely what makes Copilot useful. The problem was that these three came together in a single session, forming one continuous path from the attacker's input, through confidential information, to external transmission.

Simon Willison called this combination the **lethal trifecta**: access to private data, exposure to untrusted content, and the ability to communicate externally. Meta's Agents Rule of Two turns this into a design rule. Its third property, however, is broader than external communication: it refers to "changing state or communicating externally." The basic requirement is to keep a single session to at most two of the properties. When all three are needed, it asks that a trustworthy verification, such as human approval, be inserted, and that the agent not operate autonomously. Restated in the language of graphs: on a path where all three come together, place verification at a position that cannot be reached without approval.

### Verifying with Alloy at Design Time That Approval Cannot Be Bypassed

This requirement can be checked in advance, not with graph exploration at operation time, but with a model at design time. Adapting the earlier Alloy example for agents, the claim becomes, for the relation `canFlow` ("the direction in which compromise or influence spreads") between components: "in the graph with the approval component removed, an untrusted input source cannot reach an external transmission destination." Note that this claim omits the private data condition from the three conditions of the Rule of Two, and simplifies it into a stronger form that forbids reachability itself from an input source to a transmission destination.

```alloy
sig Component {
  canFlow: set Component
}
sig UntrustedSource in Component {}
sig ExternalSink in Component {}
one sig Approval in Component {}

// The relation that keeps only transitions that do not pass through approval
fun stepWithoutApproval: Component -> Component {
  canFlow - (Component -> Approval) - (Approval -> Component)
}

assert noBypass {
  no s: UntrustedSource, t: ExternalSink |
    t in s.^stepWithoutApproval
}
check noBypass for 8
```

The following two diagrams apply this model to concrete designs. On the left is a design in which external transmission always passes through approval; on the right is a design in which a direct route from the agent to external transmission remains.

<AgentApprovalDiagram />

If a design does not satisfy this assertion, Alloy returns the configuration of a bypass route as a counterexample. That is, just as it is, an attack path found before implementation. Conversely, if there is no counterexample within the scope, you obtain the bounded guarantee that "no route reaches the outside without passing through approval." Note that what this assertion verifies is only the structure of the graph. Whether approval can actually reject a wrong request depends on the correctness of the approval mechanism itself.

Even when told about a "direct route to external transmission," no function for stealing data exists in the actual code. Bypass routes usually arise in the following two forms.

The first is generic tools. If you hand the agent a tool such as `fetch`, which can request arbitrary URLs, browser operations, or code execution with network access, then transmission is achieved simply by placing data in the query string of a GET request. Even if the tool list contains no dedicated transmission tool, in terms of reachability it is the same as a transmission node existing.

```ts
// A design with a bypass: simply lining up tools creates a transmission route
const agent = createAgent({
	tools: [
		searchMail(), // Can read confidential data
		fetchUrl(), // Can GET arbitrary URLs, so data can be sent in the query
	],
});
```

The second is implicit fetching. EchoLeak's exfiltration was not transmission code but the automatic fetching of a Markdown image. If the side that renders the model's output fetches URLs, then that rendering pipeline itself becomes an external transmission destination.

By contrast, in a safe design, transmission is not made an LLM tool; it is executed by ordinary code only when approval has been granted.

```ts
// A safe design: transmission lives outside the tools and does not run without approval
const draft = await agent.compose(); // The LLM only drafts
if (await approve(draft)) {
	// Approval by a human or a verifier
	await mailer.send(draft); // Transmission is executed by ordinary code
}
```

The point is not to ask in a prompt, "please confirm before sending," but to structure the system so that the code that sends cannot be reached without approval. The Alloy assertion checks exactly this reachability.

This tool configuration can itself be turned into an Alloy model. Translate the tools' capabilities into edges, and fix the attacker's email as the input source and external transmission as the destination.

```alloy
one sig AttackerMail, Agent, Mailbox, FetchTool, Renderer, Mailer, ExternalSend
  extends Component {}
fact {
  UntrustedSource = AttackerMail
  ExternalSink = ExternalSend
}

// A design with a bypass: fetchUrl and rendering become transmission routes
pred toolsDesign {
  canFlow = AttackerMail->Agent + Agent->Mailbox
          + Agent->FetchTool + FetchTool->ExternalSend
          + Agent->Renderer + Renderer->ExternalSend
}
```

The check is written by placing the assertion under the assumption of the design predicate.

```alloy
assert toolsSafe {
  toolsDesign => (no s: UntrustedSource, t: ExternalSink |
    t in s.^stepWithoutApproval)
}
check toolsSafe for 8
```

Checking the earlier assertion against this configuration returns a counterexample, in the form: a path `Agent -> FetchTool -> ExternalSend` exists that does not pass through approval. In a configuration where transmission is limited to the Mailer, which sits beyond approval, no counterexample is returned. In both cases, the author ran the models locally with Alloy 6 and confirmed the results.

Alloy, however, checks the model, not the code itself. Extracting edges such as "fetchUrl counts as a transmission capability" and "the renderer also becomes a transmission destination" is work outside the model. If something is missed here, even an unsafe design comes back with "no counterexample." In BloodHound terms, this corresponds to the collector, and it is the most critical point.

Whereas BloodHound-style exploration uncovers "whether a path exists in the real environment" at operation time, this use verifies at design time "whether the design is such that no path can form." Because an agent's tool permissions and session partitioning are often decided before implementation, attack path analysis is well suited to moving back and forth between design time and operation time.

Implementations that bring this idea to agent infrastructure have also begun to appear. AgentHound is an open-source offensive security framework that bills itself as "BloodHound for the agentic stack." Its collectors gather agent configurations and credentials, along with reachable resources such as MCP servers and model gateways, and its analysis server makes credential chains and paths to data exfiltration queryable as an attack graph. The target has shifted from AD to agent infrastructure, but the underlying structure of collection, semantics, and querying remains the same.

## Opinion: Judge Agent Permissions by Reachability, Too

This chapter is the author's personal opinion, based on the facts presented so far.

Looking at the EchoLeak route, I feel that Lambert's words apply to AI agents just as they are. The allowlists of tools handed to an agent, and the per-server configuration checks for MCP servers, are exactly "lists." What the attacker used, by contrast, was a "graph" connecting legitimate features: email ingestion, search, and image display. I believe the safety of an agent should be judged not by which tools were allowed, but by whether, from untrusted input to external effects, it can be reached without passing through approval. On that basis, I make the following four points.

First, the critical point lies not in checking but in collection. Alloy checks can be run mechanically, but writing out as edges the facts that `fetchUrl` has a transmission capability and that the renderer automatically fetches images is, for now, human work. BloodHound took hold in practice because SharpHound could collect edges mechanically. For agents, too, I believe we need a mechanism in which tools and MCP servers declare capabilities such as "reads private data," "ingests untrusted input," and "acts externally," and a graph is assembled from those declarations. A tool that declares no capabilities should, as the safe default, be treated as having all three properties.

Second, approval should be placed not as "a place many paths pass through" but as a "cut." Unless removing approval disconnects the input source from the transmission destination, a single remaining bypass route makes it meaningless. Asking in a prompt to "confirm before sending" does not cut an edge; it merely changes the edge's weight slightly.

Third, reducing the number of approvals is also part of design. If human approval is inserted into every operation, the alert fatigue mentioned at the beginning reappears as approval fatigue. If approvers start passing requests through without reading them, the cut becomes a formality. It is more realistic to partition sessions following the Rule of Two, first reducing the routes themselves on which the three properties come together, and then placing approval only on the few routes that remain.

Fourth, this check should not be a one-time exercise. Just as AD permissions degrade through daily changes, an agent's tool configuration changes with every feature addition. If tool additions are made through pull requests, generating the model from the capability declarations and running the `noBypass` check in CI lets you monitor, as a difference, "whether a new tool has created a bypass route." Treating periodic collection at operation time and model checking at design time as the same "difference monitoring of reachability": that, I believe, is the shape of attack path analysis in the agent era.

## Summary

Permissions and settings that look harmless in isolation can become a fatal compromise route depending on how they connect. While grasping individual weaknesses as a list, reframe the environment as a graph of nodes, edges, and endpoints, and the routes that should be cut first come into view.

This framework of "collection, semantics, and querying" has spread from AD analysis, represented by BloodHound, to cloud IAM and Kubernetes. AI agents are no exception: EchoLeak showed that a chain of legitimate features can become an attack path. At operation time, you can explore the graph of the real environment to uncover paths; at design time, model checking such as Alloy can verify, within a bounded scope, that "no route bypasses approval." In both cases, however, the reliability of the result is determined by how correctly the edges were captured, and finding no path is not proof of safety.

The perspective of asking "how many hops from here to the important assets?" is a foundation that works for both defensive design and defensive operations.

## References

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
- [SpecterOps official site](https://specterops.io/)
- [SpecterOps/BloodHound (GitHub)](https://github.com/SpecterOps/BloodHound)
- [DataDog/KubeHound (GitHub)](https://github.com/DataDog/KubeHound)
- [cartography-cncf/cartography (GitHub)](https://github.com/cartography-cncf/cartography)
- [nccgroup/PMapper (GitHub)](https://github.com/nccgroup/PMapper)
- [Orange-Cyberdefense/GOAD (GitHub)](https://github.com/Orange-Cyberdefense/GOAD)
- [davidprowe/badblood (GitHub)](https://github.com/davidprowe/badblood)
