// domainPages.mjs — the pages of a domain definition (shared/ir/domain.mjs) where they differ from those of a
// TMF spec: its people never see an id or the bookkeeping of an API, and a definition says more than a TMF spec
// does: the steps a record can take, the records that belong to it, and the screens that are made from records.
import { asks } from '../../shared/ir/domain.mjs';
import {
  BOOL, DATE, DAY, DOMAIN, ENUM, FILE, JSONF, LONG, NUMBER, STRING, T, attributeFact, cap, inside, kebab, labelled, listNames, lowerWords, namesOf, shownAs,
  spoken, valueLabel, valueLabels,
} from './attributes.mjs';
import { pageIcon } from './layout.mjs';

/** Attributes in a table; more than these start in the card view. */
const TABLE_COLUMNS = 6;
/** Pixels a list has next to the menu on a laptop, what its number and its menu take of them, and the least for the name of a record. */
const LIST = { width: 1126, frame: 144, name: 180 };

/** A record of another component (`external`): it is kept with its name, and nothing else of it is known here. */
const BORROWED = { fields: [{ name: 'name' }] };
const targetOf = (ir, ref) => (ref.external ? BORROWED : ir.resources.find((r) => r.name === ref.targetResource));
/** The records a record names: those of this definition, and those of other components. */
const relationsOf = (r) => [...r.resourceRefs, ...r.flattenedRefs.filter((x) => x.external).map((x) => ({ ...x, targetResource: null, required: r.required.includes(x.name) }))];
const hasName = (r) => r.fields.some((f) => f.name === 'name');
/** What a record looks like; a letter or a plan, which may be a PDF as well, does not say that. */
const isPicture = (f) => FILE(f) && f.file.accept.every((type) => type.startsWith('image/'));

// ── the parts of the app ──

/** The collections of a form definition: they are put together on a screen of their own (src/builder), nowhere else. */
export const builderLists = (r) => (DOMAIN?.form?.definition.resource === r.name ? Object.values(DOMAIN.form.definition.lists) : []);

/** What a resource is for in the app → the icon of its page. */
function partIcons(ir) {
  const { access: a, audit, form: f } = DOMAIN;
  const targetIn = (resource, name) => ir.resources.find((r) => r.name === resource)?.resourceRefs.find((x) => x.name === name)?.targetResource;
  return [
    ['Users', a?.login.resource], ['ShieldCheck', a?.role.resource], ['KeyRound', a?.grant.resource], ['Grid3x3', a?.matrix.resource],
    ['Lock', a && targetIn(a.matrix.resource, a.matrix.feature)], ['MapPin', a?.place?.resource], ['Filter', a?.narrow?.resource],
    ['ClipboardList', a?.review?.period.resource], ['ListChecks', a?.review?.item.resource], ['ScrollText', audit?.resource],
    ['ClipboardCheck', f?.record], ['FileText', f?.definition.resource], ['LayoutTemplate', f && targetIn(f.definition.resource, f.definition.publish.activates?.ref)],
    ['Send', f?.round.resource], ['MessageSquareText', f?.answer.resource], ['Image', f?.photo?.resource], ['Signature', f?.signature?.resource],
    ['BadgeCheck', f?.decision?.resource], ...ir.resources.filter((r) => r.history).map((r) => ['History', r.history.resource]),
  ];
}
export const domainIcon = (ir, r) => partIcons(ir).find(([, resource]) => resource === r.name)?.[0] ?? pageIcon(r.pathSegment);

// ── the audit log and the histories ──

/** The codes the audit log has → what people read for them. */
function auditWords(ir) {
  const { audit, access, form } = DOMAIN;
  const { create, update, delete: gone, resetPassword, publish, release, expire, ...work } = T.did;
  const steps = Object.fromEntries(ir.resources.flatMap((r) => r.actions).map((a) => [a.name, a.label ?? lowerWords(a.name)]));
  return {
    [audit.action]: { create, update, delete: gone, ...(access ? { resetPassword } : {}), ...(form ? { ...work, publish } : {}), ...(form?.release ? { release } : {}), ...(form?.expires ? { expire } : {}), ...steps },
    [audit.type]: Object.fromEntries(ir.resources.filter((r) => r.name !== audit.resource).map((r) => [r.pathSegment, namesOf(r).Title])),
  };
}

/**
 * What the service writes about records has codes, which stay the same for whoever reads it with a program.
 * People see what they stand for, and never the id of the record.
 */
export function withWords(ir) {
  if (!DOMAIN) return ir;
  const { audit } = DOMAIN;
  const words = audit ? { [audit.resource]: auditWords(ir) } : {};
  for (const { history, fields, statusField } of ir.resources.filter((r) => r.history)) {
    const status = valueLabels(fields.find((f) => f.name === statusField));
    const known = words[history.resource] ??= {};
    for (const name of [history.from, history.to].filter(Boolean)) known[name] = { ...known[name], ...status };
  }
  const spelled = (labels) => (f) => (labels[f.name] ? { ...f, enumValues: Object.keys(labels[f.name]), labels: labels[f.name] } : f);
  const toldApart = (r) => (f) => r.name !== audit?.resource || f.name !== audit.key;
  const { list, old, new: now } = audit?.changes ?? {};
  const kept = (r) => (s) => (r.name === audit?.resource && s.propertyName === list ? { ...s, fields: s.fields.map((f) => ([old, now].includes(f.name) ? { ...f, logged: true } : f)) } : s);
  return { ...ir, resources: ir.resources.map((r) => (words[r.name] ? { ...r, fields: r.fields.filter(toldApart(r)).map(spelled(words[r.name])), subResources: r.subResources.map(kept(r)) } : r)) };
}

/** What the service writes about other records, when it does: the audit log, or the history of a status. */
const writtenIn = (ir, r) => (DOMAIN.audit?.resource === r.name ? DOMAIN.audit : ir.resources.find((x) => x.history?.resource === r.name)?.history);

// ── what tells records apart ──

/**
 * The paths that say which record it is: its name, else the first text every record has, else the records it
 * cannot do without, else any text.
 */
export function titleOf(ir, r) {
  const written = writtenIn(ir, r);
  if (written) return [written.name ?? written.to ?? 'id'];
  const texts = r.fields.filter(STRING);
  const text = texts.find((f) => f.name === 'name') ?? texts.find((f) => r.required.includes(f.name));
  if (text) return [text.name];
  const owners = relationsOf(r).filter((x) => x.required && hasName(targetOf(ir, x)));
  if (owners.length) return owners.slice(0, 2).map((x) => `${x.name}.name`);
  return [texts[0]?.name ?? 'id'];
}

/**
 * The one attribute that tells records of the same name apart, if there obviously is one: the other half of
 * what is unique together, a code of its own, or the record it belongs to.
 */
export function apartBy(ir, r) {
  const [name, ...more] = titleOf(ir, r);
  if (more.length || r.fields.find((f) => f.name === name)?.unique) return null;
  const found = [
    r.unique.filter((set) => set.length === 2 && set.includes(name)).map((set) => set.find((n) => n !== name)),
    r.fields.filter((f) => f.unique && STRING(f)).map((f) => f.name),
    relationsOf(r).filter((x) => x.required).map((x) => x.name),
  ].find((names) => names.length);
  if (found?.length !== 1) return null;
  const ref = relationsOf(r).find((x) => x.name === found[0]);
  if (ref) return hasName(targetOf(ir, ref)) ? `${ref.name}.name` : null;
  return r.fields.some((f) => f.name === found[0] && STRING(f)) ? found[0] : null;
}

/** A related record goes by its name; one that has none is a way to it. */
const relationText = (ir, ref) => (hasName(targetOf(ir, ref)) ? { pick: [`${ref.name}.name`] } : { ref: ref.name, text: T.open(namesOf(targetOf(ir, ref)).label) });

// ── list ──

function attributeColumn(f) {
  const look = { empty: 'em-dash', from: { path: f.name } };
  const head = { key: f.name, label: labelled(f), sortable: true };
  if (FILE(f)) return { key: f.name, label: labelled(f), width: 84, render: 'file', ...look, file: f.file };
  if (DATE(f)) return { ...head, width: 170, render: 'datetime-stack', from: look.from };
  if (DAY(f)) return { ...head, width: 140, render: 'primary-plain', ...look, value: shownAs(f) };
  if (BOOL(f)) return { ...head, width: 110, render: 'primary-plain', ...look, from: shownAs(f) };
  // as wide as its longest value
  if (ENUM(f)) return { ...head, width: Math.max(110, 44 + 8 * longestOf(f)), render: 'primary-plain', ...look, value: shownAs(f) };
  if (NUMBER(f)) return { ...head, width: 110, render: 'mono-plain', ...look, from: shownAs(f) };
  return { ...head, width: LONG(f) ? 240 : 140, render: STRING(f) ? 'two-lines' : 'primary-plain', ...look };
}
const longestOf = (f) => Math.max(...f.enumValues.map((v) => valueLabel(f, v).length));
/** A status stands in a badge, in smaller letters. */
const statusColumn = (f) => ({ ...attributeColumn(f), width: Math.max(110, Math.round(52 + 6.4 * longestOf(f))) });
const relationColumn = (ir, ref) => ({ key: ref.name, label: labelled(ref), width: 132, render: 'two-lines', empty: 'em-dash', from: relationText(ir, ref) });
function countColumn(s) {
  const { one, many, Many } = listNames(s);
  return { key: s.propertyName, label: Many, width: 130, render: 'count-badge', from: { count: s.propertyName }, badge: { icon: 'ListTree', one, many } };
}

/** How much a column says about a record next to its name; under 2 it is only there for a layout to pick. */
function weightOf(ir, r, x) {
  const form = DOMAIN.form?.record === r.name ? DOMAIN.form : {};
  if ('targetResource' in x) {
    if (x.managed || !hasName(targetOf(ir, x))) return 0;
    return x.name === form.who || x.required ? 3 : 2;
  }
  if (LONG(x) || JSONF(x) || FILE(x) || BOOL(x)) return 0;
  // the number of a copy is what its versions go by
  const counted = r.actions.some((a) => a.next?.[x.name]);
  if (x.managed) return counted ? 3 : 0;
  if (x.name === form.due || x.unique) return 3;
  return r.required.includes(x.name) ? 2.5 : 1;
}

/**
 * Where the search box of a list looks, and what it says about that. A name is enough where people gave one. A number
 * is not: such a record is looked for by what it is about, as is one that has no name at all. In what the service
 * writes about others it is whose doing it was, and why.
 */
function searchOf(ir, r, plural, Label) {
  const written = writtenIn(ir, r);
  if (written) {
    const { name, by, reason } = written;
    return { searchParam: [name, by && `${by}.name`, reason].filter(Boolean), searchPlaceholder: name ? T.searchLog : by ? T.searchWho(!!reason) : T.search(plural) };
  }
  const titles = titleOf(ir, r);
  const numbered = r.fields.find((f) => f.name === titles[0])?.numbered;
  if (!numbered && !titles[0].includes('.')) return { searchParam: titles[0], searchPlaceholder: T.searchBy(plural, Label) };
  const refs = relationsOf(r).filter((x) => !x.managed && hasName(targetOf(ir, x)));
  const params = [...(numbered ? [titles[0]] : []), ...refs.map((x) => `${x.name}.name`)];
  // what every record has says best what can be typed; "by" on its own, or two things in one, does not
  const told = [...refs].sort((a, b) => weightOf(ir, r, b) - weightOf(ir, r, a)).map((x) => inside(labelled(x))).filter((label) => !/ (dan|and|atau|or) |^(oleh|by)$/i.test(label));
  const labels = [...(numbered ? [Label] : []), ...told].slice(0, 3);
  return {
    searchParam: params.length > 1 ? params : params[0] ?? titles[0],
    searchPlaceholder: labels.length ? T.searchIn(labels, labels.length < params.length) : T.search(plural),
  };
}

/** The list page: a record by its name and status, then what it belongs to and what matters about it. */
export function domainList(ir, m) {
  const { r, label, plural, Title, Plural } = m;
  const [title] = titleOf(ir, r);
  const key = title.split('.')[0];
  const parts = [...relationsOf(r), ...r.fields];
  const picture = r.fields.find(isPicture);
  const weighed = parts.filter((x) => ![key, r.statusField].includes(x.name)).map((x) => [x, weightOf(ir, r, x)]).filter(([, w]) => w >= 1).sort(([, a], [, b]) => b - a);
  const status = r.fields.find((f) => f.name === r.statusField);
  const columnOf = (x) => ('targetResource' in x ? relationColumn(ir, x) : x === status ? statusColumn(x) : attributeColumn(x));
  // as many as there is room for
  let room = [picture, status].filter(Boolean).reduce((left, f) => left - columnOf(f).width, LIST.width - LIST.frame - LIST.name);
  const best = [];
  for (const [x, weight] of weighed) {
    const { width } = columnOf(x);
    if (width > room || (weight < 2 && best.length >= 2)) continue;
    best.push(x);
    room -= width;
  }
  const shown = parts.filter((x) => x === picture || best.includes(x));

  const flexible = ({ width: _width, ...c }) => c;
  const titled = parts.find((x) => x.name === key) ?? { kind: 'scalar', name: key, tsType: 'string', label: 'ID' };
  const { value: _value, ...naming } = columnOf(titled);
  // a number has its length; what the record is about gets the width that is left
  const first = titled.numbered ? { ...naming, width: Math.round(32 + 8.6 * titled.numbered) } : flexible(naming);
  const about = titled.numbered && shown.find((x) => 'targetResource' in x);
  const all = [...parts.filter((x) => x.name !== key).map(columnOf), ...m.subs.map(countColumn)];
  const chosen = [
    ...(picture ? [attributeColumn(picture)] : []),
    { ...first, render: 'primary' },
    ...(status ? [columnOf(status)] : []),
    ...shown.filter((x) => x !== picture).map((x) => (x === about ? flexible(columnOf(x)) : columnOf(x))),
  ];
  const others = all.filter((c) => !chosen.some((x) => x.key === c.key));
  const withoutFrom = ({ from: _from, ...c }) => c;

  const filter = (x) => {
    if ('targetResource' in x) return hasName(targetOf(ir, x)) ? { type: 'text', param: `${x.name}.name`, placeholder: T.nameOf(labelled(x)) } : null;
    if (DATE(x) || DAY(x)) return { type: 'date', ...(DAY(x) ? { dayOnly: true } : {}) };
    if (ENUM(x)) return { type: 'options', options: x.enumValues.map((value) => ({ value, label: valueLabel(x, value) })) };
    return STRING(x) ? { type: 'text' } : null;
  };
  const byTitleFirst = [...parts].sort((a, b) => (b.name === key) - (a.name === key));
  const creatable = !!r.operations.create && !m.missing?.length;
  // on a phone: its name, or what a number is about under that number; then the next things, and when it is due or was written
  const heading = about?.required ? about.name : key;
  const written = writtenIn(ir, r);
  const lines = shown.filter((x) => x.name !== heading && ('targetResource' in x || STRING(x) || ENUM(x))).slice(0, written ? 3 : 2)
    .map((x) => ('targetResource' in x ? { path: x.name } : shownAs(x)));
  const due = DOMAIN.form?.record === r.name && r.fields.find((f) => f.name === DOMAIN.form.due);
  return {
    breadcrumb: [ir.meta.specTitle, Plural],
    title: Plural,
    subtitle: T.canDo({ create: creatable, edit: m.editable, remove: !!r.operations.delete }, plural),
    card: {
      title: Plural,
      ...(r.description ? { description: r.description } : {}),
      noun: [label, plural],
      minTableWidth: Math.max(860, chosen.reduce((sum, c) => sum + (c.width ?? LIST.name), LIST.frame)),
      buttonActionVariant: 'menu',
      rowLabel: key,
      ...searchOf(ir, r, plural, inside(first.label)),
      emptyTitle: T.noneYet(plural),
      emptyBody: creatable ? T.createFirst(T.newOne(Title)) : T.appearHere(cap(plural)),
      ...(creatable ? { primaryAction: { label: T.newOne(Title), icon: { icon: 'Plus', size: 16 } } } : {}),
      refresh: true,
      compact: true,
      rowClick: 'open-detail',
    },
    // one without a name goes by what it is
    rowFrom: { id: { path: 'id' }, ...Object.fromEntries(chosen.map((c) => [c.key, c.key !== key ? c.from : ENUM(titled) ? shownAs(titled) : { pick: [title], empty: Title }])) },
    columns: chosen.map(withoutFrom),
    ...(others.length ? { optionalColumns: others } : {}),
    sortOptions: chosen.filter((c) => c.sortable).map((c) => ({ key: c.key, label: c.label })),
    filterFields: byTitleFirst.flatMap((x) => (filter(x) ? [{ key: x.name, label: labelled(x), ...filter(x) }] : [])),
    rowActions: rowActions(m, key),
    mobileCard: {
      ...(heading === key ? {} : { id: key }),
      title: heading,
      ...(status ? { badge: status.name } : {}),
      ...(lines.length ? { subtitle: lines.length > 1 ? { parts: lines.map((expr) => ({ expr })), sep: ' · ' } : lines[0] } : {}),
      ...(due ? { meta: { format: `${labelled(due)}: {0}`, args: [{ dateTime: due.name, empty: '—' }] } } : {}),
      ...(written ? { meta: { dateTime: written.at } } : {}),
    },
    ...(r.operations.delete ? { delete: { title: T.deleteTitle(label), strong: key, text: T.deleteText, confirmLabel: T.delete, toast: T.deleted(cap(label)) } } : {}),
  };
}

/** What can be done with a row; `key` = the column that names it. */
export const rowActions = ({ r, editable }, key) => [
  { key: 'view', label: T.view, ariaLabel: T.viewOf(`{${key}}`), icon: { icon: 'Eye', size: 16 }, tone: 'brand', action: 'open-detail' },
  ...(editable ? [{ key: 'edit', label: T.edit, ariaLabel: T.editOf(`{${key}}`), icon: { icon: 'Pencil', size: 16 }, tone: 'neutral', action: 'open-edit' }] : []),
  ...(r.operations.delete ? [{ key: 'delete', label: T.delete, ariaLabel: T.deleteOf(`{${key}}`), icon: { icon: 'Trash2', size: 16 }, tone: 'danger', action: 'confirm-delete' }] : []),
];

// ── record page ──

function collectionOf(s) {
  const { one, many, Many } = listNames(s);
  const columns = s.fields.map((f) => {
    const { from: _from, sortable: _sortable, width: _width, ...c } = attributeColumn(f);
    if (LONG(f)) return { ...c, render: 'lines', ...(f.logged ? { value: { logged: f.name } } : {}) };
    return BOOL(f) ? { ...c, value: shownAs(f) } : c;
  });
  const called = s.fields.find((f) => f.name === 'name') ?? s.fields.find((f) => STRING(f) && s.requiredFields.includes(f.name));
  const more = columns.slice(TABLE_COLUMNS).map((c) => ({ ...c, width: 180 }));
  return {
    tab: s.propertyName,
    source: s.propertyName,
    title: Many,
    count: { one, many },
    search: { label: T.search(many), placeholder: T.search(many) },
    defaultView: more.length ? 'card' : 'table',
    card: {
      icon: { icon: 'ListTree', size: 18 },
      title: called ? { pick: [called.name], empty: `${cap(one)} {n}` } : { text: `${cap(one)} {n}` },
      subtitle: { text: cap(one) },
      fields: s.fields.filter((f) => f !== called).map((f) => ({ ...attributeFact(f), ...(f.logged ? { value: { logged: f.name } } : {}) })),
    },
    columns: columns.slice(0, TABLE_COLUMNS),
    ...(more.length ? { optionalColumns: more } : {}),
  };
}

/** The record page: what the record says, when things happen, its pictures and files, and a tab per list. */
export function domainDetail(ir, m, pageOf) {
  const { r, label, Plural } = m;
  const title = titleOf(ir, r);
  const icon = { icon: 'ListTree', size: 15 };
  const spelled = r.fields.find((f) => f.name === title[0] && ENUM(f));
  const facts = [
    ...relationsOf(r).map((x) => ({ label: labelled(x), path: x.name, value: relationText(ir, x), ...(x.external ? {} : pageOf(x.refSchema)) })),
    ...r.fields.filter((f) => ![...title, 'description'].includes(f.name) && !DATE(f) && !FILE(f)).map((f) => {
      const { label: text, value } = attributeFact(f);
      return { label: text, path: f.name, ...('path' in value ? {} : { value }) };
    }),
  ];
  const files = r.fields.filter(FILE);
  const moments = r.fields.filter(DATE);
  const lists = m.subs.map((s) => ({ s, ...listNames(s) }));
  return {
    idPrefix: kebab(r.pathSegment),
    tabsAriaLabel: T.sections,
    breadcrumbRoot: Plural,
    header: {
      title: title[0],
      ...(title.length > 1 || spelled ? { titleFrom: { parts: title.map((path) => ({ expr: spelled ? shownAs(spelled) : { path } })), sep: ' · ' } } : {}),
      ...(r.fields.some((f) => f.name === 'description') ? { description: 'description' } : {}),
    },
    loadingText: T.loading(label),
    notFound: { title: T.notFound(cap(label)), alertTitle: T.noSuch(label), alertDescription: T.noSuchWhy },
    tabs: [
      { key: 'overview', label: T.overview, icon: { icon: 'FileText', size: 15 } },
      ...lists.map(({ s, Many }) => ({ key: s.propertyName, label: Many, icon, count: s.propertyName })),
    ],
    overview: {
      stats: {
        label: T.summaryOf(cap(label)),
        items: lists.map(({ s, one, many, Many }) => ({
          key: s.propertyName,
          label: Many,
          icon: { icon: 'ListTree', size: 14 },
          value: { count: s.propertyName },
          hint: { ifAny: s.propertyName, then: T.recorded, else: T.noneYet(many) },
          goTo: s.propertyName,
          ariaLabel: { format: T.openTab(Many), args: [{ plural: { count: s.propertyName }, one, many }] },
        })),
      },
      main: facts.length ? [{ block: 'key-value', title: T.details, wide: true, items: facts }] : [],
      aside: [
        ...(files.length ? [{ block: 'key-value', title: T.files, items: files.map((f) => ({ label: labelled(f), path: f.name, file: f.file })) }] : []),
        ...(moments.length ? [{ block: 'timeline', title: T.dates, items: moments.map((f) => ({ key: f.name, path: f.name, icon: { icon: 'Clock3', size: 14 }, title: labelled(f) })) }] : []),
      ],
    },
    collections: m.subs.map(collectionOf),
  };
}

// ── steps ──

/** A reason is kept in the history of the record and in the audit log: the one that holds less decides. */
function reasonLimit(ir, r) {
  const kept = [r.history, DOMAIN.audit].filter((b) => b?.reason).map((b) => ir.resources.find((x) => x.name === b.resource).fields.find((f) => f.name === b.reason));
  return Math.min(1000, ...kept.map((f) => f?.column.length ?? Infinity));
}

const FORM_ICONS = { start: 'Play', fill: 'PenLine', submit: 'Send', approve: 'Check', revise: 'Undo2', publish: 'Upload' };

/**
 * The steps a record can take, in the order of the definition: its own, those of the screens made from records
 * (which offer them themselves), and a new password for somebody who signs in. `controlOf` makes the field and
 * the payload of one attribute, or of what only the effects of a step use.
 */
export function actionsOf(ir, r, controlOf) {
  const { form, access } = DOMAIN;
  const formOf = (ask) => {
    const asked = asks(ask).map((q) => ({ name: q.name, ...controlOf(q.name, !q.optional, q) }));
    return asked.length ? { form: { fields: asked.map((x) => x.field), payload: Object.fromEntries(asked.map((x) => [x.name, x.node])) } } : {};
  };
  const own = r.actions.map((a) => ({
    name: a.name,
    label: a.label ?? cap(lowerWords(a.name)),
    icon: { icon: a.icon ?? (a.kind === 'copy' ? 'Copy' : 'ArrowRight'), size: 16 },
    ...(a.tone ? { tone: a.tone } : {}),
    ...(a.from ? { from: a.from } : {}),
    ...formOf(a.ask),
    ...(a.reason ? { reason: { label: a.reason.label ?? T.reason, ...(a.reason.optional ? {} : { required: true }), maxLength: reasonLimit(ir, r) } } : {}),
    ...(a.confirm ? { confirm: a.confirm } : {}),
    toast: a.done ?? (a.kind === 'copy' ? T.copied : T.changed),
    ...(a.kind === 'copy' ? { copy: true } : {}),
  }));
  const step = (name, from, more = {}) => ({ name, label: T[name], icon: { icon: FORM_ICONS[name], size: 16 }, from: from.filter(Boolean), toast: T.changed, ...more });
  const { open, filling, review, revise } = form?.status ?? {};
  return [
    ...own,
    ...(form?.record === r.name ? [
      step('start', [open, revise]), step('fill', [filling]), step('submit', [filling]),
      ...(form.decision ? [step('approve', [review]), step('revise', [review])] : []),
    ] : []),
    ...(form?.definition.resource === r.name ? [step('publish', [form.definition.publish.from], { ...formOf(form.definition.publish.ask), toast: T.published })] : []),
    ...(access?.login.resource === r.name ? [{ name: 'resetPassword', label: T.resetPassword, icon: { icon: 'KeyRound', size: 16 }, confirm: T.resetPasswordText, toast: T.changed }] : []),
  ];
}

/** Does the service say which steps a record can take now (GET …/actions)? As StepsOf of the Go generator. */
export const takesSteps = (r) => r.actions.length > 0 || r.fields.some((f) => FILE(f) && !f.file.fixed) || DOMAIN.access?.login.resource === r.name
  || [DOMAIN.form?.record, DOMAIN.form?.definition.resource].includes(r.name);

// ── what belongs to a record ──

/** References that only say who did something: nobody looks for the audit log of a person among their inspections. */
function housekeeping(ir) {
  const { audit, form } = DOMAIN;
  const histories = ir.resources.flatMap((r) => (r.history ? [r.history] : []));
  const blocks = [audit, form?.round, form?.answer, form?.photo, form?.signature, form?.decision, ...histories].filter(Boolean);
  return new Set([
    ...blocks.map((b) => `${b.resource}.${b.by}`),
    ...histories.flatMap((h) => Object.values(h.copy ?? {}).map((name) => `${h.resource}.${name}`)),
  ]);
}

/** The pages whose records refer to this one. */
export function relatedOf(ir, m, pages) {
  const skip = housekeeping(ir);
  const found = pages.flatMap((page) => page.resourceRefs
    .filter((x) => x.targetResource === m.r.name && !x.managed && !skip.has(`${page.name}.${x.name}`))
    .map((x) => ({ page, ref: x })));
  const tabs = m.subs.map((s) => s.propertyName);
  return found.map(({ page, ref }) => {
    const several = found.filter((x) => x.page === page).length > 1;
    const { Plural } = namesOf(page);
    return {
      key: several || tabs.includes(page.pathSegment) ? `${page.pathSegment}-${ref.name}` : page.pathSegment,
      page: page.pathSegment,
      by: ref.name,
      label: several ? `${Plural} (${spoken(ref)})` : Plural,
    };
  });
}

// ── screens made from records ──

/** The items of an access review: what they say, who decides, and how. */
function reviewOf(ir, r) {
  const { period, item } = DOMAIN.access.review;
  const labelsOf = (fields, name) => {
    const { enumValues, labels = {} } = fields.find((f) => f.name === name);
    return Object.fromEntries((enumValues ?? []).map((v) => [v, labels[v] ?? v]));
  };
  const step = (attribute) => attribute && r.actions.find((a) => asks(a.ask).some((q) => q.name === attribute))?.name;
  const decide = step(item.decision);
  if (!decide) return null;
  const { list, code } = item.indicators ?? {};
  const whole = ir.resources.find((x) => x.name === period.resource);
  const due = whole.fields.find((f) => (DAY(f) || DATE(f)) && whole.required.includes(f.name));
  return {
    ...Object.fromEntries(['person', 'role', 'rights', 'place', 'work', 'reviewer', 'decision', 'undecided', 'fine', 'note', 'followUp'].flatMap((k) => (item[k] ? [[k, item[k]]] : []))),
    ...(list ? { indicators: { list, code, labels: labelsOf(r.subResources.find((s) => s.propertyName === list).fields, code) } } : {}),
    decisions: Object.entries(labelsOf(r.fields, item.decision)).filter(([value]) => value !== item.undecided).map(([value, label]) => ({ value, label })),
    grant: { field: item.grant, page: ir.resources.find((x) => x.name === DOMAIN.access.grant.resource).pathSegment },
    steps: { decide, ...(step(item.followUp) ? { follow: step(item.followUp) } : {}) },
    open: { field: whole.statusField, value: period.open },
    period: { page: whole.pathSegment, by: item.period, ...(due ? { due: due.name } : {}) },
  };
}

export function screensOf(ir, r) {
  const { access, form } = DOMAIN;
  const { opens, due, closes, place = [], who, status, definition } = form ?? {};
  const review = access?.review?.item.resource === r.name && reviewOf(ir, r);
  return {
    ...(form?.record === r.name ? {
      fill: { status: { field: r.statusField, ...status }, ...(opens ? { opens } : {}), ...(due ? { due } : {}), ...(closes ? { closes } : {}), form: definition.by, place, who },
    } : {}),
    ...(definition?.resource === r.name ? { builder: { lists: definition.lists, draft: { field: r.statusField, value: definition.publish.from }, needs: definition.publish.needs ?? [] } } : {}),
    ...(access?.role.resource === r.name ? { matrix: ir.resources.find((x) => x.name === access.matrix.resource).pathSegment } : {}),
    ...(review ? { review } : {}),
    ...(access?.login.resource === r.name ? {
      login: {
        name: access.login.name,
        ...(access.login.photo ? { photo: access.login.photo } : {}),
        reset: 'resetPassword',
        active: access.login.active ?? {},
        grants: { page: ir.resources.find((x) => x.name === access.grant.resource).pathSegment, by: access.grant.user, ...(access.grant.until ? { until: access.grant.until } : {}) },
      },
    } : {}),
  };
}
