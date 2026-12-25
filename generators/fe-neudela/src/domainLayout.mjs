// domainLayout.mjs — the first layout of an app made from a domain definition: a menu by what the pages are
// for, an Overview of the work there is, and the records that belong to a record as tabs of its page. All of it
// is there to be changed: fe-spec never writes the file again.
import { WORDS } from './words.mjs';

const STATUS = ['lifecycleStatus', 'status', 'state'];
/** Fields a dialog has room for; a longer form is a page. */
const DIALOG_FIELDS = 8;
/** Tabs of related records a page starts with. */
const RELATED_TABS = 6;
const SHORT = new Set(['text', 'url', 'enum', 'date', 'datetime', 'time', 'number', 'ref']);

/** The pages by the part they play, from the blocks of the definition. */
function partsOf(spec) {
  const { access, audit, forms = [], resources } = spec.app.mock.domain;
  const keyOf = Object.fromEntries(resources.map((r) => [r.name, r.path ?? r.name.charAt(0).toLowerCase() + r.name.slice(1)]));
  const pages = (...names) => [...new Set(names.filter(Boolean).map((n) => keyOf[n]))].filter((p) => spec.app.pages[p]);
  const referenceIn = (name, by) => resources.find((r) => r.name === name)?.references?.find((x) => x.name === by)?.resource;
  const [form] = forms;
  // a record without a name of its own that cannot be without another one is a part of that one
  const nameless = resources.filter((r) => !r.fields.some((f) => f.name === 'name') && (r.references ?? []).some((x) => x.required)).map((r) => r.name);
  const { login, role, grant, matrix, narrow, review } = access ?? {};
  const kept = pages(login?.resource, role?.resource, grant?.resource, review?.period.resource, audit?.resource, form?.record, form?.definition.resource);
  return {
    work: pages(form?.record),
    forms: pages(form && referenceIn(form.definition.resource, form.definition.publish.activates?.ref), form?.definition.resource),
    access: pages(login?.resource, role?.resource, grant?.resource, review?.period.resource),
    log: pages(audit?.resource),
    inside: pages(form?.round.resource, form?.answer.resource, form?.photo?.resource, form?.signature?.resource, form?.decision?.resource, ...resources.map((r) => r.history?.resource),
      matrix?.resource, matrix && referenceIn(matrix.resource, matrix.feature), narrow?.resource, review?.item.resource, ...nameless).filter((p) => !kept.includes(p)),
    /** Seen and changed in the matrix of a role, not as records. */
    matrix: pages(matrix?.resource, matrix && referenceIn(matrix.resource, matrix.feature)),
    /** Newest first: the attribute that says when something happened. */
    latest: Object.fromEntries([audit, ...resources.map((r) => r.history)].filter(Boolean).map((b) => [keyOf[b.resource], b.at])),
    requires: (page, by) => !!resources.find((r) => keyOf[r.name] === page)?.references?.find((x) => x.name === by)?.required,
  };
}

const drop = (o) => {
  const kept = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0));
  return kept.length ? Object.fromEntries(kept) : undefined;
};

/** What belongs to a record as tabs: what cannot be without it, and the work somebody has to do. */
function relatedTabs({ related = [], matrix }, parts, pages) {
  return related
    // the matrix of a role has a screen of its own
    .filter((r) => !(matrix && parts.matrix.includes(r.page)))
    .filter((r) => parts.requires(r.page, r.by) || pages[r.page].config.fill?.who === r.by)
    .slice(0, RELATED_TABS)
    .map((r) => ({ page: r.page, ...(related.filter((x) => x.page === r.page).length > 1 ? { by: r.by, label: r.label } : {}) }));
}

/** A long form as a page, with its short fields next to each other. A list has a heading of its own already. */
function longForm(form, T) {
  if (!form || form.fields.length <= DIALOG_FIELDS) return undefined;
  const fields = form.fields.map((f) => (SHORT.has(f.kind) ? { field: f.name, span: { md: 6, lg: 4 } } : f.name));
  return { mode: 'page', sections: [{ key: 'general', title: T.general, fields }] };
}

/** The work there is per state, or how many records there are; and the ways to new ones. */
function homeOf(spec, names, parts, statusOf) {
  const visible = Object.keys(names.pages).filter((p) => !parts.inside.includes(p));
  const said = (p) => names.pages[p].details.length + Object.keys(names.pages[p].collections).length;
  const largest = [...visible].sort((a, b) => said(b) - said(a)).slice(0, 4);
  const [work] = parts.work;
  const { status } = work ? spec.app.pages[work].config.fill : {};
  const labels = work && spec.app.pages[work].config.list.columns.find((c) => c.key === status.field)?.value?.labels;
  const figures = work
    ? [status.open, status.filling, status.review, status.revise].filter(Boolean).map((value) => ({ block: 'metric', page: work, title: labels?.[value] ?? value, where: { [status.field]: value } }))
    : visible.filter((p) => largest.includes(p)).map((page) => ({ block: 'metric', page }));

  const main = work ?? largest.find(statusOf);
  const creatable = [...new Set([...parts.work, ...largest])].filter((p) => names.pages[p].create).slice(0, 4);
  const states = main ? [{ block: 'breakdown', page: main, by: statusOf(main) }] : [];
  const links = creatable.length ? [{ block: 'links', items: creatable.map((page) => ({ page, create: true })) }] : [];
  const span = figures.length === 4 ? { base: 6, lg: 3 } : { base: 12, md: 12 / Math.max(1, figures.length) };
  const below = [...(states.length ? [{ span: links.length ? 8 : 12, blocks: states }] : []), ...(links.length ? [{ span: states.length ? 4 : 12, blocks: links }] : [])];
  return { rows: [figures.map((b) => ({ span, blocks: [b] })), ...(below.length ? [below] : [])] };
}

/** The parts of the layout file: what is said about the whole app, and about each page. */
export function domainStarter(spec, names) {
  const T = WORDS[spec.app.meta.uiLang].layout;
  const parts = partsOf(spec);
  const { pages } = spec.app;
  const statusOf = (page) => pages[page].config.status ?? STATUS.find((s) => names.pages[page].attributes.includes(s));
  const own = Object.fromEntries(Object.keys(names.pages).map((page) => {
    const { config } = pages[page];
    const latest = parts.latest[page] ?? config.fill?.due;
    return [page, drop({
      statusField: statusOf(page),
      list: latest ? { sort: `-${latest}` } : undefined,
      form: longForm(config.form, T),
      detail: drop({ related: relatedTabs(config, parts, pages) }),
    })];
  }).filter(([, v]) => v));

  // out of the menu goes what a tab leads to
  const tabs = new Set(Object.values(own).flatMap((p) => (p.detail?.related ?? []).map((r) => r.page)));
  const hidden = parts.inside.filter((p) => tabs.has(p) || parts.matrix.includes(p));
  const placed = new Set([...parts.work, ...parts.forms, ...parts.access, ...parts.log, ...hidden]);
  const rest = Object.keys(names.pages).filter((p) => !placed.has(p));
  const groups = [
    { pages: ['home', ...parts.work] },
    { group: T.forms, pages: parts.forms },
    { group: placed.size > hidden.length ? T.master : spec.app.brand.title, pages: rest },
    { group: T.access, pages: parts.access },
    { group: T.log, pages: parts.log },
  ].filter((g) => g.pages.length);
  return {
    shell: { navigation: 'left', menu: groups, ...(hidden.length ? { hidden } : {}), aboutApi: false },
    pages: { home: homeOf(spec, names, parts, statusOf), ...own },
  };
}
