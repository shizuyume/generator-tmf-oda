# TMF Open API / ODA research for a Go (Gin+GORM) generator

Researched 2026-12-20. Every fact carries a source URL.

**How sure each fact is:**
- **[OFFICIAL]** The fact comes from TM Forum's own pages, its GitHub orgs (`tmforum-apis`, `tmforum-oda`, `tmforum-rand`) or a TM Forum PDF.
- **[SECONDARY]** The fact comes from a third party that cites TMF630, for example the opentmf toolkit or the PSI consortium.
- **UNVERIFIED** I could not confirm the fact from an official or authoritative source. The TMF630 and TMF763 PDFs need a TM Forum login. The `engage.tmforum.org` forum now returns a 301 redirect to `/oda/support`, so it can no longer be read. Where a section gives no wording from Part 1, I could not confirm Part 1's wording; only the API spec files could be checked.

**Downloaded spec files I inspected** (both from the official `tmforum-apis` org):
- TMF620 v5.0.0 OAS: https://raw.githubusercontent.com/tmforum-apis/TMF620_ProductCatalog/main/TMF620-Product_Catalog_Management-v5.0.0.oas.yaml (abbreviated below as **[620v5]**)
- TMF620 v4.1.0 Swagger: https://raw.githubusercontent.com/tmforum-apis/TMF620_ProductCatalog/main/TMF620-ProductCatalog-v4.1.0.swagger.json (abbreviated below as **[620v4]**)

---

## 1. TMF630 REST API Design Guidelines

### 1.1 Parts and versions
- **v4.2.0 is the current Production version.** It was TM Forum Approved on 24-May-2021. [OFFICIAL] https://www.tmforum.org/resources/specifications/tmf630-rest-api-design-guidelines-4-2-0/
- **v4.2.0 has seven parts:**
  1. Part One: Practical guidelines for RESTful APIs naming, CRUD, filtering, notifications.
  2. Part Two: Advanced guidelines for polymorphism, extension patterns, depth and expand directive, entity RefOrValue.
  3. Part Three: Hypermedia support.
  4. Part Four: Lifecycle management and common tasks.
  5. Part Five: JSON Patch extension to manage arrays.
  6. Part Six: JSON Path extension.
  7. Part Seven: JSON Schema patterns.

  Source: (same URL)
- **v5.0.0 is pre-production.** It is "Team Approved" with maturity Alpha, dated 23-Jul-2026. [OFFICIAL] https://www.tmforum.org/resources/specifications/tmf630-rest-api-design-guidelines-5-0-0/
  - Part One: naming, CRUD, filtering, notifications.
  - Parts Two and Three: "Coming Soon".
  - Part Four: import/export tasks and entity versioning.
  - Part Five: JSON Patch for arrays.
  - Part Six: JSON Path extension.
  - Part Seven: JSON schemas guideline.
  - Part Eight: "TM Forum API Specialization for a context".
  - The intro says "seven parts" but the page lists eight.
- **Part 1 v4.0.2 (26-Mar-2021) is archived** and superseded. [OFFICIAL] https://www.tmforum.org/resources/standard/tmf630-rest-api-design-guidelines-part-1-v4-0-2/
- **TMF763 "API Design Guidelines – Part 1" v5.0.0 also exists.** It is Team Approved (10-Jan-2025) and covers CRUD, naming, filtering and notifications. [OFFICIAL] https://tmforum.org/resources/standard/tmf763-api-design-guidelines-part-1-v5-0-0
  - Whether TMF763 replaces TMF630 v4 is **UNVERIFIED**. The TMF763 page does not mention TMF630; the claim comes only from forum search snippets.
- **Older generations** are TMF630 R14.5.1 (Part 1) and TMF631 (Part 2), plus "TMF630 API Design Guidelines 3.0 R17.5.x". [OFFICIAL] https://www.tmforum.org/resources/standard/tmf630-api-design-guidelines-3-0-r17-5-0/

### 1.2 Pagination
- **Parameters:** `offset` and `limit` are integer query parameters. [OFFICIAL]
  - `offset`: "Requested index for start of resources to be provided in response".
  - `limit`: "Requested number of resources to be provided in response".
  - Source: [620v5] `components.parameters`; [620v4] `/catalog` GET.
- **Headers:** [OFFICIAL]
  - `X-Total-Count`: "Total number of items matching criteria" (integer).
  - `X-Result-Count`: "Actual number of items returned in the response body" (integer).
  - Both are declared on list `200` responses in v4 and as `components.headers` in v5. Source: [620v5], [620v4]
- **List response codes in the API files:**
  - v5 list operations declare `200, 400, 401, 403, 404, 405, 500, 501, 503`. **No `206`.** [OFFICIAL] [620v5]
  - v4 list operations declare `200, 400, 401, 403, 404, 405, 409, 500`. **No `206`.** [OFFICIAL] [620v4]
- **206 rule in the guideline text:**
  - The PSI consortium says TMF630 4.2.0 answers a paged list with `206` and requires only X-Total-Count. It says 5.0.0 ("Part 1, Offset Pagination – Query Based Style") answers with `200` plus X-Result-Count and X-Total-Count, and adds `Link` navigation headers. [SECONDARY] https://github.com/psi-consortium/psi/pull/109
  - opentmf toolkit: 200 when the full set fits, 206 when "proper subset", 416 when offset past end; it cites "TMF-630 Part 1 §4.5.1". [SECONDARY] https://github.com/opentmf/tmf630-toolkit (README)
  - **UNVERIFIED** from the normative text, because the sources disagree by version.
  - **Generator advice:** emit both headers. Make 200 vs 206 configurable, and default to 200 because that is what the v4 and v5 OAS files declare.

### 1.3 Attribute selection (`fields`)
- `fields` is a query parameter described as "Comma-separated properties to be provided in response". It appears on list and retrieve operations. [OFFICIAL] [620v5] `components.parameters.Fields`; [620v4]
- **These details are UNVERIFIED** (from the opentmf toolkit README, which cites Part 1 §4.3; I could not check them against the TMF630 text):
  - `id` and `href` are always returned.
  - `fields=none` returns only `id` and `href`.
  - Dotted paths are allowed.

  Source: https://github.com/opentmf/tmf630-toolkit

### 1.4 Sorting
- **UNVERIFIED** [SECONDARY]. The toolkit cites Part 1 §4.7 for this syntax: https://github.com/opentmf/tmf630-toolkit
  - `sort=field` or `+field` sorts ascending.
  - `-field` sorts descending.
  - A comma-separated list gives multi-key sort, e.g. `sort=-surname,+name`.
- No `sort` parameter appears in the TMF620 v4 or v5 OAS files. [OFFICIAL] [620v5], [620v4]

### 1.5 Simple attribute filtering (Part 1)
- **Not declared in the OAS files.** TMF620 list operations declare only `fields`, `offset` and `limit`. Attribute filters are implied by the guideline, not by the API spec. [OFFICIAL] [620v5], [620v4]
- **Operator suffixes are UNVERIFIED** from the normative text. [SECONDARY] https://github.com/opentmf/tmf630-toolkit
  - The toolkit cites Part 1 §4.4 for `.gt .gte .lt .lte .eq .ne`.
  - It also adds `eqi`, `in`, `nin`, `between`, `like`, `contains`, `regex` and others. These look like toolkit extensions, not TMF630.
- **The following points are UNVERIFIED:**
  - A comma in a value means OR (`state=Active,Inactive`).
  - Repeating different attributes means AND.
  - Operators can also be inline, e.g. `dateTime>...`.
- A forum thread says dot-suffixed operators can collide with real attribute names and proposes `_gte`-style names instead. [SECONDARY, forum snippet only] https://engage.tmforum.org/discussion/tmf630-43-collection-filtering-suggestions

### 1.6 PATCH
- **v5 content types:** each `PATCH /{resource}/{id}` request body offers four content types. [OFFICIAL] [620v5] `components.requestBodies.*_MVO`
  - `application/json` with schema `*_MVO`.
  - `application/merge-patch+json` with schema `*_MVO`.
  - `application/json-patch+json` with schema `JsonPatchOperations`.
  - `application/json-patch-query+json` with schema `JsonPatchOperations`.
- **`JsonPatch` schema:** "A JSONPatch document as defined by RFC 6902". [OFFICIAL] [620v5]
  - Required fields: `op` and `path`.
  - `op` is one of `add`, `remove`, `replace`, `move`, `copy`, `test`.
  - `path` is "A JSON-Pointer". Other fields are `value` and `from`.
- **JSON-patch-query example:** `[{ "op": "remove", "path": "/relatedParty?role=vendor" }]`. The path is a JSON Pointer with a query selector on array elements, which is the Part 5 extension. [OFFICIAL] [620v5] `ProductCatalog_Update_example_with_JSON_Patch_Query_request`
- **v4:** the Swagger file declares only the global `consumes: application/json;charset=utf-8` and "This operation updates partially a Catalog entity". No patch media types are listed per operation. [OFFICIAL] [620v4]
- **UNVERIFIED:** whether merge-patch is mandatory and the other types optional. Check the API's conformance profile.

### 1.7 Error representation
- **v5 `Error` schema:** [OFFICIAL] [620v5]
  - It is `allOf` `Extensible` (so `@type` is required), with a discriminator on `@type`.
  - Required fields: `code` and `reason`.
  - All fields are strings:
    - `code`: "Application relevant detail, defined in the API or a common list".
    - `reason`: "Explanation of the reason for the error which can be shown to a client user".
    - `message`: "More details and corrective actions related to the error which can be shown to a client user".
    - `status`: "HTTP Error code extension".
    - `referenceError`: "URI of documentation describing the error".
  - Description: "Used when an API throws an Error, typically with a HTTP error response-code (3xx, 4xx, 5xx)".
- **v4 `Error`:** properties are `code, reason, message, status, referenceError, @baseType, @schemaLocation, @type`. Required fields are `code` and `reason`; `@type` is not required. [OFFICIAL] [620v4]

### 1.8 Polymorphism (`@type`, `@baseType`, `@schemaLocation`)
- **v5 `Extensible`:**
  - `@type`: "When sub-classing, this defines the sub-class Extensible name".
  - `@baseType`: "When sub-classing, this defines the super-class".
  - `@schemaLocation`: "A URI to a JSON-Schema file that defines additional attributes and relationships".
  - `required: ['@type']`.
  - The schema says the entity "MUST be extended with the @type".
  - Source: [OFFICIAL] [620v5]
- **Other v5 base schemas:** [OFFICIAL] [620v5]
  - `Entity` = `allOf[Extensible, Addressable]`.
  - `Addressable` = `{href, id}`.
  - Schemas use `discriminator: {propertyName: '@type', mapping: {...}}`.
- **v4:** `@type`, `@baseType` and `@schemaLocation` are plain optional properties on each definition. [OFFICIAL] [620v4]
- Part 2 (v4.2.0) is the normative home for "polymorphism, extension patterns, depth and expand directive, entity RefOrValue". [OFFICIAL] https://www.tmforum.org/resources/specifications/tmf630-rest-api-design-guidelines-4-2-0/

### 1.9 Entity refs / RefOrValue
- **v5 `EntityRef`:** [OFFICIAL] [620v5]
  - `allOf[Extensible, Addressable, {id, href, name, '@referredType'}]`, with `required: [id]`.
  - `@referredType` is "The actual type of the target instance when needed for disambiguation".
- **v5 `XxxRefOrValue`:** `oneOf[Xxx, XxxRef]` with a discriminator on `@type`. The mapping has two entries: `Attachment` maps to the Attachment schema and `AttachmentRef` to the AttachmentRef schema. Its description says the polymorphic attributes "are related to the Attachment entity and not the AttachmentRefOrValue class itself". [OFFICIAL] [620v5] `AttachmentRefOrValue`
- **v4 `ProductOfferingRef`:** a flat object with `id`, `href` (format uri), `name`, `@baseType`, `@schemaLocation`, `@type` and `@referredType`. [OFFICIAL] [620v4]

### 1.10 Notifications / hub
- **Endpoints:** [OFFICIAL] [620v5]
  - `POST /hub` (operationId `createHub`): "Sets the communication endpoint to receive Events". The request is `Hub_FVO` and the response is `201 Hub`.
  - `DELETE /hub/{id}` (`hubDelete`) returns `204`.
- **Hub schemas:** [OFFICIAL] [620v5]
  - `Hub_FVO` = `{callback (required), query}` plus Extensible.
  - `Hub` = Entity plus `{id, callback (required), query}`.
- **Listener endpoints:** one per event, e.g. `POST /listener/categoryCreateEvent`. The body is the event and the response is `204` "Notified". [OFFICIAL] [620v5]
- **v4:** [OFFICIAL] [620v4]
  - `POST /hub` takes `EventSubscriptionInput` and returns `201`.
  - `EventSubscription` = `{id, callback, query}` with `required [id, callback]`.
  - Listener paths look like `/listener/catalogCreateEvent`.
- **Event envelope fields in v5 `Event`:** [OFFICIAL] [620v5]
  - `href`, `id`, `correlationId`, `domain`, `title`, `description`, `priority`, `timeOccurred`.
  - `source` and `reportingSystem` are `EntityRef`.
  - `relatedParty` and `analyticCharacteristic`.
  - `eventId`, `eventTime` (date-time), `eventType`.
  - `event` holds the payload object.
- **Concrete v5 events:** e.g. `ProductCatalogCreateEvent` = `allOf[Event, {event: ProductCatalogCreateEventPayload}]`, where the payload is `{productCatalog: ProductCatalog}`. [OFFICIAL] [620v5]
- **v4 event:** `{event, eventId, eventTime, eventType, correlationId, domain, title, description, priority, timeOcurred}`. Note the misspelling `timeOcurred` in v4. In v5 `BaseEvent` also has `timeOcurred`, but `Event` uses `timeOccurred`. [OFFICIAL] [620v4], [620v5]

---

## 2. JSONPath filtering (`filter=`)
- **Location:** the JSON Path extension is **Part Six** of TMF630 (v4.2.0, and still Part Six in v5.0.0). [OFFICIAL] https://www.tmforum.org/resources/specifications/tmf630-rest-api-design-guidelines-4-2-0/ and https://www.tmforum.org/resources/specifications/tmf630-rest-api-design-guidelines-5-0-0/
- **Example:** a forum answer points to Part 6 "JSON path extensions". Its example is `/tmf-api/productInventory/v4/product?filter=relatedParty[?(...)]`, with the bracket expression percent-encoded. The root is the collection. [SECONDARY, search snippet only; the page is no longer readable] https://engage.tmforum.org/discussion/which-jsonpath-filtering-syntax-is-compliant-with-tmf-specification
- **Optional support:** TM Forum replies in the same thread say supporting JSONPath filtering is an implementation decision per API, with Part 1 attribute filtering as the fallback. [SECONDARY, snippet only] (same URL)
- **Topics listed in Part 6:** the opentmf toolkit lists these Part 6 (v4.0.0) topics: "Collection filtering using JSONPath", "Partial resource representation using JSONPath" (i.e. `fields=` JSONPath) and "Sorting selector". [SECONDARY] https://github.com/opentmf/tmf630-toolkit
- **The supported JSONPath subset is UNVERIFIED.** This covers the operators allowed in `[?()]` (`==`, `!=`, `<`, `>`, `&&`, `||`, `=~` regex) and wildcard/recursive descent. I found no official public text.
- **UNVERIFIED** whether any TMF OAS declares a `filter` query parameter. TMF620 v4 and v5 do not. [OFFICIAL] [620v5], [620v4]
- **Practicality concerns:** forum threads say JSONPath filters are hard to support on standard databases. [SECONDARY] https://engage.tmforum.org/discussion/tmf630-part-6-jsonpath-filters-impractical

---

## 3. ODA Component specification and Canvas

### 3.1 Component CRD and versions
- **Identity:** the CRD is `components.oda.tmforum.org`, group `oda.tmforum.org`, `kind: Component`, plural `components`. [OFFICIAL] https://raw.githubusercontent.com/tmforum-oda/oda-canvas/main/charts/oda-crds/templates/oda-component-crd.yaml
- **Served versions:** `v1beta2` (deprecated), `v1beta3`, `v1beta4` and `v1`. **`v1` is the storage version**, so it is current: `apiVersion: oda.tmforum.org/v1`. (same URL)
- **v1 introduced:** Canvas release 1.2.0, December 2024. The latest stable is `canvas-oda-1.2.6` (2026-12-09). `canvas-oda-1.2.7-rc1` and `component-operator-1.4.5` followed on 2026-12-18. [OFFICIAL] https://github.com/tmforum-oda/oda-canvas and https://api.github.com/repos/tmforum-oda/oda-canvas/releases
- **Sibling CRDs:** `ExposedAPI`, `DependentAPI`, `IdentityConfig`, `PublishedNotification`, `SubscribedNotification`, `SecretsManagement` and an `availabilitypolicy` CRD. [OFFICIAL] https://github.com/tmforum-oda/oda-canvas/tree/main/charts/oda-crds/templates

### 3.2 Component YAML structure (v1)
- **Top level:** `apiVersion: oda.tmforum.org/v1`, `kind: Component`. The label `oda.tmforum.org/componentName` must match the name and be on every resource. [OFFICIAL] https://github.com/tmforum-oda/oda-ca-docs/blob/master/ODAComponentDesignGuidelines.md
- **`spec` sections:** `componentMetadata`, `coreFunction`, `eventNotification`, `managementFunction`, `securityFunction`. [OFFICIAL] (CRD URL above and design guidelines)
- **`componentMetadata`:** [OFFICIAL] (CRD)
  - `id` must refer to a TM Forum published component specification, e.g. `TMFC001`.
  - `name`, e.g. `ProductCatalogManagement`.
  - `version` is vendor-specific.
  - Other fields: `description`, `functionalBlock`, `status`, `owners`, `maintainers`.
- **`coreFunction`:** contains `exposedAPIs[]` and `dependentAPIs[]`. [OFFICIAL] (CRD)
- **`exposedAPIs[]` fields:** [OFFICIAL] (CRD and design guidelines)
  - `name` (required) and `specification[]` (required). Each specification has `url`, `version`, `apiType` and optional `apiSDO`.
  - `id`, e.g. `TMF620`.
  - `apiType` is one of `openapi`, `mcp`, `a2a`. The management function uses `prometheus` or `openmetrics`.
  - `implementation` (the K8s Service name), `path` and `port`.
  - Optional: `developerUI`, `gatewayConfiguration` (apiKeyVerification, rateLimit, CORS...) and `resources[]`.
  - `required` (bool).
  - A CEL rule says `apiType`, `implementation`, `path` and `port` must be set at the API root **or** in `specification[0]`.
  - Example: `implementation: r1-prodcatapi`, `path: /r1-productcatalogmanagement/tmf-api/productCatalogManagement/v4`, `port: 8080`.
- **`eventNotification`:** [OFFICIAL] (CRD)
  - `publishedEvents[]` and `subscribedEvents[]`.
  - Each entry has a topic `name`, a `description` and `specification[]` with `url`, `version`, `apiType`, `implementation`, `hub`, `port` and `developerUI`.
- **`managementFunction`:** `exposedAPIs` and `dependentAPIs`, typically a metrics endpoint. [OFFICIAL] (design guidelines)
- **`securityFunction`:** [OFFICIAL] (CRD)
  - `canvasSystemRole`: "the role that the Canvas controllers will use to interact with the component's APIs". The Identity Config operator creates it.
  - `componentRole[]`: static `{name, description}` roles.
  - `exposedAPIs` and `dependentAPIs`.
  - `secretsManagement`: `type: sideCar`, `sideCar.port`, `podSelector`.

### 3.3 Canvas operators
Source for this subsection: [OFFICIAL] https://tmforum-oda.github.io/oda-ca-docs/canvas/source/operators/README.html

| Operator | Status | What it does |
|---|---|---|
| TMFOP001 Component Management | Available | Splits a Component into sub-resources (ExposedAPI, DependentAPI, IdentityConfig, PublishedNotification, SubscribedNotification, SecretsManagement). Python/KOPF reference implementation. |
| TMFOP002 API Management | Available | Exposes and protects APIs. Implementations exist for Istio, Kong, APISIX, Azure APIM, Apigee and Whale Cloud. |
| TMFOP003 Identity Config | Available | Registers roles and permissions in the enterprise identity system. |
| TMFOP004 Credentials Management | Available | Provisions and manages component credentials. |
| TMFOP005 Dependency Management | Available | Resolves `DependentAPI`. |
| TMFOP006 Event Management | Experimental | Governs publishing and subscribing to business events. |
| TMFOP007 Secrets Management | Available | Integrates with a vault. |
| TMFOP008 OAuth2 Config | Prototype | Token authentication at the service-mesh level. |
| TMFOP009 Model-as-a-Service | Experimental | Governed access to AI models. |
| TMFOP010 Disruption Budget (PDB) | Available | Protects availability during maintenance and upgrades. |
| TMFOP011 Carbon | Experimental | Energy and carbon measurement. |
| TMFOP012 Data Products | Experimental | Data product lifecycle. |
| Cost Control, Database Management | Planned | — |

### 3.4 Mandatory APIs for a component
- **Roles API:** the roles API is exposed under `securityFunction.exposedAPIs`. It is either **TMF672 User Roles and Permissions** or **TMF669 Party Role Management**, "whichever the component's specification requires". Roles can also be static via `componentRole`. [OFFICIAL] https://github.com/tmforum-oda/oda-ca-docs/blob/master/ODAComponentDesignGuidelines.md and the CRD `canvasSystemRole` description (URL in 3.1)
- **Business APIs:** set per component specification. For example, TMFC001 v2.2.2 has: [OFFICIAL] https://www.tmforum.org/oda/directory/components-map/core-commerce-management/TMFC001
  - Exposed, Mandatory: TMF620.
  - Exposed, Optional: TMF701 Process Flow and TMF671 Promotion.
  - Dependent, all Optional: TMF669, TMF632, TMF633, TMF634, TMF651, TMF673, TMF674, TMF675, TMF662 and TMF620.
- **UNVERIFIED:** that TMF688 Event Management or TMF701 is mandatory for every component. TMFC001 does not list TMF688, and lists TMF701 only as optional.
- **UNVERIFIED:** that a single fixed TMF669-or-TMF672 rule applies to all components. The CRD treats a roles API as optional when `componentRole` is used.

---

## 4. CTKs

### 4.1 Open API CTK (one per API, run against a URL)
- **Purpose:** self-certification is "based on the TM Forum Open API conformance profiles". There are 59 CTKs as of April 2023. Each CTK ships with a Reference Implementation (RI), and v4 and v5 CTKs follow the same steps. [OFFICIAL] https://www.tmforum.org/wp-content/uploads/2026/02/TM-Forum-Open-API-conformance-testing.pdf
- **Current packaging:** [OFFICIAL] (same PDF)
  - Runs in **Docker** (Docker Desktop, plus WSL2 on Windows).
  - Started with `platform=linux/amd64 ./run.sh` (or `run.bat`).
  - The report is `REPORT.HTML`.
  - To certify: ZIP the `reports` folder, add `REPORT.HTML` and the API metadata, and send them to TM Forum.
- **`config.json` (current docs):** [OFFICIAL] (same PDF)
  - `url`: base URL of the API, which must be reachable from Docker. Example: `http://tmf622-ri:8622/tmf-api/productOrderingManagement/v5`.
  - `headers`: optional, e.g. for auth.
  - `payloads.<Resource>.POST.payload`: request bodies, keyed by the operation and resource names in the OAS or conformance profile.
  - The `conformance/` folder holds the profile that defines what is tested.
- **Legacy v4 GitHub CTKs:** [OFFICIAL] https://github.com/tmforum-rand/CTK-TMF642-Alarm (`ctk/index.js`, `ctk/package.json`) and https://github.com/tmforum-rand/CTK-TMF915-AI
  - Node.js plus **newman** (a Postman collection `*.testkit.json` or `*.postman_collection.json`).
  - `config.json` has `url`, `headers` and `payloads`. POST payloads are validated with `jsonschema` against `ctk/schemas/<Resource>.schema.json`.
  - Reports go to `htmlResults.html` and `jsonResults.json`, via newman's html and json reporters.
  - Launchers: `Mac-Linux-RUNCTK.sh`, `Windows-Bat-RUNCTK.bat`, `Windows-PowerShell-RUNCTK.ps1`.
- **Pass criterion:** no failures means the API conforms to all mandatory features. [OFFICIAL] (same repos and PDF)
- **Gotcha:** the CTK calls sub-paths such as `/usage`, so `url` must be the API root. [SECONDARY, forum snippet] https://engage.tmforum.org/discussion/unable-to-run-ctk-testing-for-tmf-635
- **UNVERIFIED:** that v5 Open API CTKs use **Cypress** inside the Docker image. No official source mentions Cypress. The PDF says only "CTK docker image".

### 4.2 ODA Component CTK
- **Separate repo** with two levels: [OFFICIAL] https://github.com/tmforum-oda/oda-component-ctk
  - **L1** promotes a component from Stage 1 (Sandbox) to Stage 2 and checks design standards that apply to all components.
  - **L2** promotes from Stage 2 to Stage 3 and checks functionality against the **Golden Component** for its type.
- **Static and dynamic runs:** [OFFICIAL] (same repo)
  - Static tests check the component YAML envelope: `apiVersion` supported, and `type`, `version`, `description`, `maintainers`, `owners`.
  - Dynamic tests exercise the running component in a Canvas through its APIs, using `kubectl` and namespace `components`.
  - L2 uses `/golden-components` and `/api-ctk` (the Open API CTKs).
  - Built with Node.js, Mocha and Chai.
  - Run with `npm run L1-static -- file.component.yaml`.
  - Results go to `/results`.
- **Canvas CTK (separate again):** BDD Gherkin features linked to the use-case library, e.g. UC002-F001 Install Component. It tests the **Canvas implementation**, not a component. [OFFICIAL] https://raw.githubusercontent.com/tmforum-oda/oda-canvas/main/feature-definition-and-test-kit/README.md
- **IG1321 Introduction to ODA Component Conformance:** v3.0.0 (28-Jun-2024) is superseded by v4.0.0. It says component conformance is "in active development". [OFFICIAL] https://tmforum.org/resources/technical-specification/ig1321-introduction-to-oda-component-conformance-v3-0-0

### 4.3 Conformance profiles
- **What they cover:** e.g. TMF620B v5.0.0 (GA, published 08-Sep-2024): "includes only conformance on mandatory resources, operations, attributes and notifications of the API". [OFFICIAL] https://www.tmforum.org/resources/standard/tmf620b-product-catalog-management-api-conformance-profile-v5-0-0
- **UNVERIFIED** (the PDF needs a login): the exact table layout, i.e. per resource and operation, mandatory attributes, attributes mandatory in the POST request vs the response, and filtering/`fields` requirements.

---

## 5. v4 vs v5 Open API differences that matter for codegen
All rows compare [620v4] with [620v5]; both are [OFFICIAL].

| Aspect | v4 | v5 |
|---|---|---|
| Spec format | `swagger: 2.0` | `openapi: 3.0.1` |
| Base path | `basePath: /tmf-api/productCatalogManagement/v4/`, `host: serverRoot` | `servers: https://serverRoot/productCatalogManagement/v5/` (no `tmf-api` segment in the server URL). Example `href`s use `https://mycsp.com:8080/tmf-api/productCatalogManagement/v5/...` |
| `@type` | Optional property on each definition | Required via `Extensible.required: ['@type']` |
| Polymorphism | Flat definitions | `allOf` inheritance (`Entity` = Extensible + Addressable), `discriminator.propertyName: '@type'` with explicit mapping, `XxxRefOrValue` = `oneOf[Xxx, XxxRef]` |
| Create / patch schemas | One definition per entity (`Catalog`, `Catalog_Create`, `Catalog_Update`) | `Xxx_FVO` for create (POST) and `Xxx_MVO` for patch (PATCH), as split in `requestBodies` ("to be created" / "to be patched") |
| PATCH media types | Not declared per operation | 4 content types (see 1.6) |
| Error | `@type` optional | Discriminated on `@type`, which is required |
| Hub | `EventSubscriptionInput` → `EventSubscription` | `Hub_FVO` → `Hub` |
| Async responses | — | `POST`, `PATCH` and `DELETE` may also declare `202` |

- **UNVERIFIED:** whether the names `_FVO` and `_MVO` officially stand for "First Value Object" and "Modification Value Object". The OAS gives no expansion.
- **UNVERIFIED:** whether the `tmf-api/` prefix is normative in v5. It appears only in example `href`s, not in `servers`.
- **UNVERIFIED:** whether every v5 API keeps the same pattern as TMF620. I only inspected TMF620. The CTK PDF example `http://tmf622-ri:8622/tmf-api/productOrderingManagement/v5` suggests the prefix is used in practice. [OFFICIAL] https://www.tmforum.org/wp-content/uploads/2026/02/TM-Forum-Open-API-conformance-testing.pdf

---

## UNVERIFIED items (consolidated)
1. The 200 vs 206 rule for paginated lists in TMF630 normative text. The 4.2.0 vs 5.0.0 split is known only from the PSI PR.
2. The sort syntax (`sort=-a,+b`), and any section numbers cited from Part 1.
3. The attribute filtering operator set (`.gt/.gte/.lt/.lte/.eq/.ne`), comma = OR, repeated params = AND, and inline operators.
4. The `fields` rules (`id`/`href` always returned, `fields=none`, dotted paths).
5. The supported JSONPath subset and official examples for `filter=` in Part 6.
6. Whether merge-patch is mandatory and json-patch / json-patch-query are optional.
7. Whether TMF763 officially replaces TMF630 v4.
8. That TMF688 or TMF701 is mandatory for all ODA components, and that one universal TMF669-vs-TMF672 rule exists.
9. That v5 Open API CTKs use Cypress.
10. The detailed table layout of conformance profile documents.
11. The `_FVO` / `_MVO` acronym expansions, and whether the `tmf-api/` path prefix is normative in v5.
