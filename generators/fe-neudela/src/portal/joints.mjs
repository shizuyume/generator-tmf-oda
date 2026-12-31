// joints.mjs — the few places where the files every app has (template/files) are another way in a portal. Each is a
// text that has to be there exactly once: when the template moves on and it is not, the generator stops and says
// which one, instead of making an app that is half a portal. An app of its own never sees any of this.

/** file → [what it says, what a portal says there] */
export const JOINTS = {
  // what is above the app: a component that does not answer
  'src/bootstrap.tsx': [
    ["import App from './App';\n", "import App from './App';\nimport Notices from './portal/Notices';\n"],
    ['    <App />\n', '    <Notices><App /></Notices>\n'],
  ],
  // the Overview of a portal: what there is to do, and figures the services count
  'src/pages/overview/index.tsx': [
    ["import HomePage from './HomePage';\n", "import HomePage from '../../portal/HomePage';\n"],
  ],
  // rights of every component, by the path of the collection
  'src/service/access.ts': [
    ["import { ApiError, apiGet, contact, forbidden, unauthorized } from './api';\n", "import { acrossComponents } from '../portal/rights';\nimport { ApiError, apiGet, contact, forbidden, unauthorized } from './api';\n"],
    ['export function known(access: Access) {\n', 'export function known(given: Access) {\n  const access = acrossComponents(given);\n'],
    ["/** The collection a service is about: the end of its path. */\nconst nameOf = (path: string) => path.split('/').pop()!;\n", '/** Two components can have a collection of the same name: the whole path says which one it is. */\nconst nameOf = (path: string) => path;\n'],
  ],
  // rights over several components can be odd together
  'src/access/MatrixPanel.tsx': [
    ["import { refusalOf } from '../resource/refusal';\n", "import OddRights from '../portal/OddRights';\nimport { refusalOf } from '../resource/refusal';\n"],
    ['        : <p className="ac-hint">{T.hint}</p>}\n', '        : <p className="ac-hint">{T.hint}</p>}\n      <OddRights rows={rows} />\n'],
  ],
  // the profile is with the component people sign in to
  'src/session/ProfilePage.tsx': [
    ["import { askAccess, useAccess } from '../service/access';\n", "import { PEOPLE } from '../portal/components';\nimport { apiAt } from '../portal/service';\nimport { askAccess, useAccess } from '../service/access';\n"],
    ["apiGet<Me>('/me', undefined, request.signal)", 'apiGet<Me>(`${apiAt(PEOPLE!)}/me`, undefined, request.signal)'],
    ["apiSend('PUT', '/me/photo', picture)", "apiSend('PUT', `${apiAt(PEOPLE!)}/me/photo`, picture)"],
    ["apiSend('DELETE', '/me/photo')", "apiSend('DELETE', `${apiAt(PEOPLE!)}/me/photo`)"],
  ],
  // a reference that can lead to several kinds of records
  'src/components/OpenLink.tsx': [
    ["import type { RecordPage } from '../resource/types';\n", "import type { RecordPage } from '../resource/types';\nimport { splitId } from '../portal/shape';\n"],
    [`export function RecordLink({ to: { page, orValue } = {}, record, children }: Readonly<{ to?: Partial<RecordPage>; record: any; children: ReactNode }>) {
  const links = useContext(LinksContext);
  return links && page && record?.id && (!orValue || isReference(record)) && links.mayOpen(page)
    ? <Link className="lab-relation" to={links.recordOf(page, String(record.id))}>{children}</Link>
`, `export function RecordLink({ to: { page: usual, orValue } = {}, record, children }: Readonly<{ to?: Partial<RecordPage>; record: any; children: ReactNode }>) {
  const links = useContext(LinksContext);
  const { page = usual, id } = splitId(String(record?.id ?? ''));
  return links && page && id && (!orValue || isReference(record)) && links.mayOpen(page)
    ? <Link className="lab-relation" to={links.recordOf(page, id)}>{children}</Link>
`],
  ],
  // money, amounts and periods
  'src/resource/expr.ts': [
    ["import { dayText, loggedText, summarize, typeName } from './summarize';\n", "import { amountText, moneyText, spanText } from '../portal/format';\nimport { dayText, loggedText, summarize, typeName } from './summarize';\n"],
    ['  | { oneOf: string; labels: Record<string, string>; empty?: string };\n', `  | { oneOf: string; labels: Record<string, string>; empty?: string }
  /** An amount of money, and an amount of something else; \`unit\` = the attribute that says of what. */
  | { money: string; unit?: string; empty?: string }
  | { amount: string; unit?: string; empty?: string }
  /** From when until when. */
  | { span: [string, string]; empty?: string };
`],
    ["    if (key === 'sumCount') return (value as string[]).map(top);\n", "    if (key === 'sumCount' || key === 'span') return (value as string[]).map(top);\n"],
    ["'summary', 'ref', 'oneOf'].includes(key)", "'summary', 'ref', 'oneOf', 'money', 'amount', 'unit'].includes(key)"],
    ["  if ('oneOf' in expr) {\n", `  if ('money' in expr) return moneyText(at(record, expr.money), expr.unit && at(record, expr.unit)) ?? expr.empty;
  if ('amount' in expr) return amountText(at(record, expr.amount), expr.unit && at(record, expr.unit)) ?? expr.empty;
  if ('span' in expr) return spanText(at(record, expr.span[0]), at(record, expr.span[1])) ?? expr.empty;
  if ('oneOf' in expr) {
`],
  ],
  // a list and a record whose component is back are read again by themselves
  'src/resource/ResourceListPage.tsx': [
    ["import { useAccess } from '../service/access';\n", "import { useBack } from '../portal/availability';\nimport { useAccess } from '../service/access';\n"],
    ['  useEffect(() => { void loadData(); }, [loadData, changes]);\n', '  const back = useBack(service.path);\n  useEffect(() => { void loadData(); }, [loadData, changes, back]);\n'],
  ],
  'src/resource/useRecord.ts': [
    ["import { isAborted } from '../service';\n", "import { useBack } from '../portal/availability';\nimport { isAborted } from '../service';\n"],
    ['    return () => request.abort();\n  }, [reload]);\n', '    return () => request.abort();\n  }, [reload, back]);\n'],
    ['  const [error, setError] = useState<unknown>(null);\n', '  const [error, setError] = useState<unknown>(null);\n  const back = useBack(service.path);\n'],
  ],
  // statuses of the APIs whose records go through steps
  'src/components/StatusBadge.tsx': [
    ["available enabled cleared published'],", "available enabled cleared published settled validated inprogress.accepted'],"],
    ["planned initialized running open'],", "planned initialized running open new sent accepted'],"],
    ["changesneeded revisionrequired'],", "changesneeded revisionrequired onhold partiallypaid reserved assessingcancellation pendingcancellation'],"],
    ["aborted terminated raised expired'],", "aborted terminated raised expired terminatedwitherror unavailable'],"],
  ],
  // of a mock API: one copy of the records, which its steps change too
  'mock/mockApi.ts': [
    ['  /** Name in 404 messages. */\n', '  /** `items` is the only copy: what else answers for the component changes it as well. */\n  live?: boolean;\n  /** Name in 404 messages. */\n'],
    ['items: structuredClone(r.items) }));\n', 'items: r.live ? r.items : structuredClone(r.items) }));\n'],
    ['function parseJsonPath(src: string): Pred {\n', 'export function parseJsonPath(src: string): Pred {\n'],
  ],
  // the processes of a record: a line above its tabs, a tab, and a word in the form that changes it
  'src/resource/ResourceDetailPage.tsx': [
    ["import ResourceFormDialog from './ResourceFormDialog';\n", "import ResourceFormDialog, { FormWarning } from './ResourceFormDialog';\n"],
    ["import { useAnswer, useSteps } from './useSteps';\n", "import { useAnswer, useSteps } from './useSteps';\n\n/** What processes do with a record, where the portal has them (src/portal/runs/RecordTop.tsx). */\ntype RecordRuns = (config: ResourceConfig, id: string, record: Rec | null, reload: () => Promise<unknown>) => { row: ReactNode; tab: (DetailTab & { content: ReactNode }) | null; warning: string | null };\nconst RECORD_RUNS: RecordRuns = Object.values(import.meta.glob<{ useRecordRuns: RecordRuns }>('../portal/runs/RecordTop.tsx', { eager: true }))[0]?.useRecordRuns ?? (() => ({ row: null, tab: null, warning: null }));\n"],
    ['  const { record: data, error, reload, retry } = useRecord(config.service, id);\n', '  const { record: data, error, reload, retry } = useRecord(config.service, id);\n  const processes = RECORD_RUNS(config, id, data ?? null, reload);\n'],
    ["  const activeTab = [...detail.tabs, ...related, ...(matrix ? [{ key: 'permissions' }] : [])].find(", "  const activeTab = [...detail.tabs, ...related, ...(matrix ? [{ key: 'permissions' }] : []), ...(processes.tab ? [processes.tab] : [])].find("],
    ['    ...related.map((r) => ({\n      key: r.key,', '    ...(processes.tab ? [processes.tab] : []),\n    ...related.map((r) => ({\n      key: r.key,'],
    ['      {tabs.length === 1 || (layout.onePage && related.length === 0 && !matrix) ? overview : ( // one tab is no choice\n', '      {processes.row}\n\n      {tabs.length === 1 || (layout.onePage && related.length === 0 && !matrix && !processes.tab) ? overview : ( // one tab is no choice\n'],
    ["    <ResourceFormDialog config={config} open record={data} onClose={up} onSaved={handleSaved} onError={(message) => onMessage(message, 'error')} />\n", "    <FormWarning.Provider value={processes.warning}><ResourceFormDialog config={config} open record={data} onClose={up} onSaved={handleSaved} onError={(message) => onMessage(message, 'error')} /></FormWarning.Provider>\n"],
  ],
  // what a service says about a list that is in order as far as the form can tell
  'src/resource/fields.tsx': [
    ['  const problem = few ?? listProblem(limits, values);\n', '  const told = useTold((at(errors, name) as { root?: { type?: unknown; message?: string } } | undefined)?.root, values);\n  const problem = few ?? listProblem(limits, values) ?? told;\n'],
    ["import { FormScope } from './formScope';\n", "import { useTold } from '../portal/told';\nimport { FormScope } from './formScope';\n"],
  ],
  'src/resource/ResourceFormDialog.tsx': [
    ["import ConflictDialog from './ConflictDialog';\n", "import Reckoned from '../portal/Reckoned';\nimport ConflictDialog from './ConflictDialog';\n"],
    ['  const questions = (\n', '  /** What the front door works out of it, such as what an order comes to. */\n  const reckoned = open && <Reckoned config={config} control={control} edit={!!record} />;\n  const questions = (\n'],
    ['          {panels}\n        </FormPage>\n', '          {panels}\n          {reckoned}\n        </FormPage>\n'],
    ["            : <FormGrid key={group.fields[0].name} columns={2}>{inside}</FormGrid>;\n        })}\n", "            : <FormGrid key={group.fields[0].name} columns={2}>{inside}</FormGrid>;\n        })}\n        {reckoned}\n"],
    ["import { memo, useState } from 'react';\n", "import { createContext, memo, useContext, useState } from 'react';\n"],
    ['type TopFieldConfig = ScalarFieldConfig | RefFieldConfig;\n', '/** What the page of a record says to whoever changes it: a process is at it. */\nexport const FormWarning = createContext<string | null>(null);\n\ntype TopFieldConfig = ScalarFieldConfig | RefFieldConfig;\n'],
    ['  const [activeSection, setActiveSection] = useState<string>();\n', '  const [activeSection, setActiveSection] = useState<string>();\n  const warning = useContext(FormWarning);\n'],
    ['    description: edit ? edit.description : form.description,\n', "    description: [edit ? edit.description : form.description, edit ? warning : null].filter(Boolean).join(' ') || undefined,\n"],
  ],
  // the blocks only a portal has
  'tools/layoutRegistry.mjs': [
    ["import { DENSITIES, FONTS, NEUTRALS, PRESETS, RADII, SHADOWS, TONES } from './theme.mjs';\n", "import { PORTAL_BLOCKS } from './portalBlocks.mjs';\nimport { DENSITIES, FONTS, NEUTRALS, PRESETS, RADII, SHADOWS, TONES } from './theme.mjs';\n"],
    ['// ── style ──\n', 'Object.assign(BLOCKS, PORTAL_BLOCKS);\n\n// ── style ──\n'],
  ],
  'tools/layoutSchema.mjs': [
    ["title: 'neudela-layout/v1',", "title: 'neudela-layout/v2',"],
    ["apiVersion: { const: 'neudela-layout/v1' },", "apiVersion: { const: 'neudela-layout/v2' },"],
  ],
};

/** @returns the text with every change made. Throws when one of them no longer fits. */
export function joined(file, text) {
  for (const [from, to] of JOINTS[file] ?? []) {
    const times = text.split(from).length - 1;
    if (times !== 1) throw new Error(`portal joints: template/files/${file} says this ${times} times, not once: ${from.trim().split('\n')[0]}`);
    text = text.replace(from, () => to);
  }
  return text;
}
