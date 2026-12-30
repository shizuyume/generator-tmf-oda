import { meant } from '../names.mjs';

const RIGHTS = { read: ['read'], create: ['create'], update: ['update'], delete: ['delete'], all: [] };

/** Where people sign in, and the first rights of their roles. */
export default function identity(solution) {
  const signIn = [...solution.components.values()].find((c) => c.login) ?? null;
  const { provider, grants, sso } = solution.data.identity ?? {};
  let people = signIn;
  if (provider && provider !== 'sso') {
    people = solution.component(provider, '/identity/provider');
    if (people && !people.login) {
      solution.say('/identity/provider', `${provider} tidak punya access.login, jadi orang tidak bisa masuk di sana`, signIn ? `tulis ${signIn.id}` : 'tambahkan access.login di YAML domainnya, atau tulis sso');
      people = null;
    }
  }
  const unknown = solution.unusable.size > 0 && !signIn; // the component that has it could not be read
  if (sso && !people && !unknown) solution.say('/identity/sso', 'masuk lewat Keycloak butuh component yang menyimpan orang dan perannya', 'tambahkan component dengan access.login');
  if (!grants) return;
  if (!people && !unknown) {
    solution.say('/identity/grants', 'grants butuh component yang menyimpan orang dan perannya', 'hapus grants, atau tambahkan component dengan access.login; peran dari SSO saja dipetakan di RBAC_FILE');
    return;
  }
  for (const [role, grant] of Object.entries(grants)) {
    const at = `/identity/grants/${role}`;
    if (people?.roles.length && !people.roles.includes(role)) solution.warn(at, `${people.id} tidak punya contoh peran "${role}"`, `${meant(role, people.roles)}; benar bila peran itu dibuat sendiri di aplikasi`);
    for (const [right, list] of Object.entries(grant)) list.forEach((text, i) => (people && text.split('.')[0] === people.id
      ? solution.say(`${at}/${right}/${i}`, `hak atas ${people.id} sendiri tidak ditulis di sini`, `tulis di contoh ${people.written.domain ?? 'YAML domainnya'}, di matriks hak`)
      : right === 'do' ? action(solution, text, `${at}/do/${i}`) : pages(solution, right, text, `${at}/${right}/${i}`)));
  }
}

/** `order`, for all of its resources, or `order.productOrder`. */
function pages(solution, right, text, at) {
  const [id, name] = text.split('.');
  const component = solution.component(id, at);
  if (!component) return;
  const list = name ? [solution.resource(text, at)].filter(Boolean) : [...component.resources].map(([n, resource]) => ({ name: n, resource }));
  const [needed] = RIGHTS[right];
  const without = needed ? list.filter((x) => !x.resource.may.includes(needed)) : [];
  if (list.length && without.length === list.length) {
    const why = component.kind === 'spec' ? ': spec-nya tidak punya operasi itu' : '';
    solution.say(at, `${text} tidak bisa ${right}${why}`, `yang ada: ${[...new Set(list.flatMap((x) => x.resource.may))].join(', ')}`);
  }
}

/** `order.productOrder.cancel`. */
function action(solution, text, at) {
  const [id, name, act] = text.split('.');
  const found = solution.resource(`${id}.${name}`, at);
  // a behavior file that cannot be read has been reported already
  if (found?.component.actionsKnown && !found.resource.actions.includes(act)) solution.say(at, `${id}.${name} tidak punya aksi "${act}"`, found.resource.actions.length ? meant(act, found.resource.actions) : 'resource ini tidak punya aksi');
}
