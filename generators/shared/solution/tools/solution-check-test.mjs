#!/usr/bin/env node
/**
 * What `tmfgen solution check` finds: the solution in fixtures/shop is right, and every way to make it wrong
 * is reported at its line, with what to do about it.
 *
 *   node shared/solution/tools/solution-check-test.mjs [part of a name]
 *
 * Without the specs of TM Forum (documents/, not in git) nothing can be checked, and it says so.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DOCUMENTS, GENERATORS, REPO, RESULTS, WORK } from '../../paths.mjs';
import { checkSolution } from '../check.mjs';
import { writeLock } from '../lock.mjs';
import { MODEL } from '../model.mjs';
import { platformNames, RESERVED } from '../names.mjs';
import { portsOf } from '../ports.mjs';
import { written } from '../report.mjs';

const only = process.argv[2];
let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failures.push(`${name}${detail ? `\n${String(detail).replace(/^/gm, '        ')}` : ''}`);
};

const HERE = path.join(GENERATORS, 'shared', 'solution');
const ROOT = path.join(WORK, 'solution-check');
fs.rmSync(ROOT, { recursive: true, force: true });
/** A copy of the fixture, as deep as the original: it refers to a file of the Go generator. */
const copy = (name) => {
  const dir = path.join(ROOT, name, 'shop');
  fs.cpSync(path.join(HERE, 'fixtures', 'shop'), dir, { recursive: true });
  return dir;
};

// ── without any spec ──

const go = (...p) => fs.readFileSync(path.join(GENERATORS, 'be-go', 'internal', ...p), 'utf8');
const quoted = (text) => [...text.matchAll(/"([a-z][a-z0-9_]*)"/g)].map((m) => m[1]);
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
const differ = (a, b) => [...a].filter((x) => !b.has(x));
const inGo = new Set([
  ...quoted(between(go('naming', 'naming.go'), 'var reservedPackages', '\n}')),
  ...quoted(between(go('naming', 'naming.go'), 'var predeclared', '\n}')),
  ...'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'.split(' '),
]);
check('words the Go code needs are the same as there', !differ(inGo, RESERVED).length && !differ(RESERVED, inGo).length, `only in Go: ${differ(inGo, RESERVED)}\nonly here: ${differ(RESERVED, inGo)}`);
const platform = new Set([
  'platform',
  ...quoted(between(go('plan', 'plan.go'), 'var platformTables', '\n')),
  ...[...between(go('plan', 'plan.go'), 'var Parts', '\n}').matchAll(/Migrations: \[\]string\{([^}]*)\}/g)].flatMap((m) => quoted(m[1])),
]);
check('what the platform has in the database is the same as in the Go generator', !differ(platform, platformNames()).length && !differ(platformNames(), platform).length,
  `only in Go: ${differ(platform, platformNames())}\nonly in the templates: ${differ(platformNames(), platform)}`);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('one service has the port of the application', same(portsOf(4800, ['a'], {}, []), { a: 4800 }));
check('several have the next ones', same(portsOf(4800, ['a', 'b'], {}, []), { a: 4801, b: 4802 }));
check('a service keeps its port when others come and go', same(portsOf(4800, ['new', 'b'], { b: 4802, gone: 4801 }, []), { b: 4802, new: 4801 }));
check('ports Windows keeps for itself are left out', same(portsOf(4929, ['a', 'b'], {}, [[4930, 5029]]), { a: 5030, b: 5031 }));

/** The engine knows no application (rule 1): the words of the examples are nowhere in its code. */
const CODE = [['be-go', 'cmd'], ['be-go', 'internal'], ['be-go', 'templates'], ['be-nest', 'emit'], ['shared', 'solution'], ['shared', 'flow'], ['shared', 'capabilities'], ['shared', 'ir'], ['fe-neudela', 'src'], ['fe-neudela', 'template']];
const words = CODE.flatMap((p) => fs.readdirSync(path.join(GENERATORS, ...p), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(mjs|go|tmpl|static|ts|tsx|css)$/.test(f.name) && !/_test\.go|\.test\./.test(f.name))
  .map((f) => path.join(f.parentPath, f.name))
  .filter((f) => !/[\\/](testdata|golden|fixtures|tools|node_modules)[\\/]/.test(f) && /penjualan|pengadaan/i.test(fs.readFileSync(f, 'utf8'))));
check('no word of an example application is in the code of the generators', !words.length, words.map((f) => path.relative(GENERATORS, f)).join('\n'));

// ── with the specs ──

if (!fs.existsSync(DOCUMENTS)) {
  console.log(`SKIP  what a solution refers to: no ${DOCUMENTS}`);
} else {
  const dir = copy('cases');
  const results = path.join(ROOT, 'results');
  const file = path.join(dir, 'solution.yaml');
  const right = fs.readFileSync(file, 'utf8');

  const good = await checkSolution(file, { results });
  const model = good.model;
  check('the solution of the fixture is right', !good.problems.length && model?.apiVersion === MODEL, written(good));
  if (model) {
    check('one service serves everything', model.services.length === 1 && model.services[0].port === 4700 && model.services[0].auth === 'password' && model.entry.inside === 'shop' && model.broker === 'none');
    check('titles are in the language of the application', same(model.components.map((c) => c.title), ['Pelanggan', 'ProductCatalogManagement', 'Pesanan', 'StockManagement', 'Site inspection', 'Alur']) || model.components[2].title === 'Pesanan', model.components.map((c) => c.title).join(', '));
    check('references know the kind of their records', same(model.references[0].to.map((t) => t.type), ['Individual', 'Organization']) && model.references[0].path === 'relatedParty[role=Customer].partyOrPartyRole');
  }

  /** The same solution with something else in it. */
  const variant = async (change) => {
    const text = change(right);
    if (text === right) throw new Error('nothing was changed');
    fs.writeFileSync(file, text);
    const out = await checkSolution(file, { results });
    return { ...out, text };
  };
  const swap = (from, to) => (text) => text.replace(from, () => to);
  const custom = swap('mode: single', 'mode: custom');
  const both = (...changes) => (text) => changes.reduce((t, c) => c(t), text);

  for (const [name, change, wanted] of [
    ['custom', custom, (m) => m.services.length === 2 && m.services[0].port === 4701 && m.services[1].auth === 'entry' && m.entry.inside === null && m.broker === 'rabbitmq' && m.services[1].database === 'shop'],
    ['per component', swap('mode: single', 'mode: per-component'), (m) => m.services.length === 6 && m.services[4].name === 'shop-check' && m.services[4].auth === 'password' && new Set(m.services.map((s) => s.port)).size === 6],
    ['a database for each service', both(custom, swap('mode: custom', 'mode: custom\n  database: per-service')), (m) => m.services[1].database === 'shop_back'],
    ['several services without a broker', both(custom, swap('broker: auto', 'broker: none')), (m) => m.broker === 'none'],
    ['Windows line endings', (t) => t.replaceAll('\n', '\r\n'), (m) => m.components.length === 6],
    ['English', swap('language: id', 'language: en'), (m) => m.title === 'Shop' && m.components[2].title === 'Orders' && m.components[5].title === 'Flows'],
    ['every resource of a spec', swap('    resources: [individual, organization]\n', ''), (m) => m.components[0].resources.length > 1],
    ['the same spec twice', swap('  - id: check\n', '  - { id: catalog2, spec: tmf620/5.0.0, resources: [category], basePath: api/catalog2/v1 }\n  - id: check\n'), (m) => m.components[4].basePath === '/api/catalog2/v1'],
    ['people sign in at a gateway', swap('provider: check\n', 'provider: sso\n'), (m) => m.services[0].auth === 'jwt' && m.identity.login === 'check'],
    ['Keycloak', swap('provider: check\n', 'provider: check\n  sso: { kind: oidc }\n'), (m) => m.identity.sso.kind === 'oidc'],
  ]) {
    if (only && !name.includes(only)) continue;
    const out = await variant(change);
    check(`right: ${name}`, out.model && wanted(out.model), written(out) || JSON.stringify(out.model?.services));
  }

  const CATALOG = path.join(RESULTS, 'be-go', 'product-catalog-service').split(path.sep).join('/');
  const component = (line) => swap('  - id: check\n', `  - ${line}\n  - id: check\n`);
  const reference = (line) => swap('references:\n', `references:\n  - ${line}\n`);
  const grant = (line) => swap(/ {4}role-work: .*\n/, `    role-work: { ${line} }\n`);
  /** [name, change, text in the line that is named, what is said, what to do about it] */
  for (const [name, change, at, what, fix] of [
    // the shape
    ['indentation', swap('    spec: tmf622/5.0.0', '   spec: tmf622/5.0.0'), 'spec: tmf622', 'YAML tidak bisa dibaca', ''],
    ['the same key twice', swap('language: id', 'language: id\nlanguage: en'), 'language: en', 'YAML tidak bisa dibaca', 'duplicated'],
    ['a key nobody knows', swap('    behavior: behaviors/order.yaml', '    behaviour: behaviors/order.yaml'), 'behaviour:', 'kunci "behaviour" tidak dikenal', 'mungkin maksudnya behavior'],
    ['another version of the format', swap('oda-solution/v1', 'oda-solution/v9'), 'oda-solution/v9', 'harus oda-solution/v1', ''],
    ['no title', swap('title: { id: Toko, en: Shop }\n', ''), 'apiVersion', 'kunci "title" belum ada', 'Nama aplikasi'],
    ['a name with a capital', swap('name: shop\n', 'name: Shop\n'), 'name: Shop', 'tidak sesuai bentuknya', 'diawali huruf'],
    ['a port in quotes', swap('port: 4700', 'port: "4700"'), 'port:', 'harus berupa bilangan bulat', ''],
    ['a port below the usual', swap('port: 4700', 'port: 80'), 'port:', 'di luar batas', 'paling kecil 1024'],
    ['two sources', component('{ id: two, spec: tmf736/5.0.0, builtin: orchestrator }'), 'id: two', 'harus punya tepat satu dari spec, domain, builtin, atau openapi', ''],
    ['no source', component('{ id: none, title: Kosong }'), 'id: none', 'harus punya tepat satu dari', ''],
    ['an id with a hyphen', component('{ id: my-api, spec: tmf736/5.0.0 }'), 'my-api', '"my-api" tidak sesuai bentuknya', '2 sampai 20 huruf kecil'],
    ['resources of an openapi', component('{ id: courier, openapi: x.yaml, resources: [parcel] }'), 'courier', 'resources tidak berlaku untuk component dari openapi', 'hapus'],
    ['behavior of a domain', swap('  - id: check\n', '  - id: check\n    behavior: x.yaml\n'), 'behavior: x.yaml', 'behavior tidak berlaku untuk component dari domain', 'hapus'],
    ['adopt: a folder without a service', component('{ id: tmf736, spec: tmf736/5.0.0, adopt: behaviors }'), 'adopt: behaviors', 'behaviors bukan folder service hasil generate', '.tmfoda-manifest.json'],
    ['adopt: a service of something else', component(`{ id: tmf736, spec: tmf736/5.0.0, adopt: "${CATALOG}" }`), 'id: tmf736', 'service itu tidak dibuat dari tmf736/5.0.0', 'Product Catalog Management'],
    ['adopt: another id than the service has', component(`{ id: books, spec: tmf620/5.0.0, basePath: api/books/v1, adopt: "${CATALOG}" }`), 'id: books', 'di service lama component ini bernama tmf620', 'ganti id menjadi tmf620'],
    ['adopt: what no two records shared', component(`{ id: tmf620, spec: tmf620/5.0.0, basePath: api/books/v1, adopt: "${CATALOG}" }`), 'id: tmf620', 'category.name dan productSpecification.productNumber tidak boleh kembar', 'unique: { category: [name], productSpecification: [productNumber] }'],
    ['adopt: some of the resources', component(`{ id: tmf620, spec: tmf620/5.0.0, basePath: api/books/v1, resources: [category], unique: { category: [name] }, adopt: "${CATALOG}" }`), 'id: tmf620', 'membawa semua resource-nya', 'hapus kunci resources'],
    ['adopt of a built-in component', swap('builtin: orchestrator', 'builtin: orchestrator\n    adopt: x'), 'adopt: x', 'adopt tidak berlaku untuk component dari builtin', 'hapus'],
    ['a number in a path', reference('{ from: "order.productOrder.relatedParty[0].partyOrPartyRole", to: party.individual }'), 'relatedParty[0]', 'tidak sesuai bentuknya', 'Daftar boleh ditulis apa adanya'],
    ['a mode nobody knows', swap('mode: single', 'mode: singel'), 'singel', '"singel" tidak dikenal', 'mungkin maksudnya single'],
    ['a broker nobody knows', swap('broker: auto', 'broker: kafka'), 'kafka', '"kafka" tidak dikenal', 'yang ada: auto'],
    ['custom without services', both(custom, swap(/ {2}services:\n.*\n.*\n/, '')), 'topology:', 'kunci "services" belum ada', ''],
    ['a right nobody knows', grant('lihat: [order]'), 'lihat', 'kunci "lihat" tidak dikenal', 'read'],
    ['an action without its resource', grant('do: [order.cancel]'), 'order.cancel', 'tidak sesuai bentuknya', '<component>.<resource>.<aksi>'],
    // components
    ['a resource that is spelled wrong', swap('[category, productOffering]', '[category, productOfering]'), 'productOfering', 'tmf620/5.0.0 tidak punya resource "productOfering"', 'mungkin maksudnya productOffering'],
    ['a version that is not there', swap('tmf687/4.0.0', 'tmf687/5.0.0'), 'tmf687/5.0.0', 'tmf687/5.0.0 tidak ada di documents/', 'versi yang ada: 4.0.0'],
    ['a spec that is not there', component('{ id: x9, spec: tmf999/1.0.0 }'), 'tmf999', 'tmf999 tidak ada di documents/', ''],
    ['a spec that is broken', component('{ id: pool, spec: tmf685/3.0.0 }'), 'tmf685', 'tmf685/3.0.0 tidak bisa dibaca', 'spec-nya rusak'],
    ['an id twice', component('{ id: party, spec: tmf736/5.0.0 }'), '{ id: party', 'id party dipakai dua kali', 'yang pertama di baris'],
    ['an id the code needs', component('{ id: account, spec: tmf736/5.0.0 }'), 'account', '"account" tidak bisa menjadi id component', 'pakai kata lain'],
    ['one address for two', component('{ id: again, spec: tmf632/5.0.0 }'), 'again', 'party dan again memakai alamat yang sama', 'api/again/v1'],
    ['unique of an attribute that is no text', swap('[name] }', '[validFor] }'), 'validFor', 'tidak punya atribut teks "validFor"', ''],
    ['a built-in component nobody knows', swap('builtin: orchestrator', 'builtin: orkestra'), 'orkestra', 'tidak ada component bawaan "orkestra"', 'orchestrator'],
    ['an orchestrator with another id', both(swap('- id: flow', '- id: proses'), (t) => t.replaceAll('flow.run', 'proses.run').replace('[stock, flow]', '[stock, proses]')), 'id: proses', 'id component orchestrator selalu flow', 'tulis id: flow'],
    ['a domain that is not there', swap('inspection.domain.yaml', 'nothing.domain.yaml'), 'nothing.domain', 'tidak ada', 'dihitung dari shop/'],
    ['two places to sign in', component('{ id: again, domain: ../../../../be-go/internal/domain/testdata/inspection.domain.yaml }'), 'inspection.domain.yaml\n', 'sama-sama punya access.login', 'satu tempat orang masuk'],
    // behavior
    ['a behavior that is not there', swap('behaviors/order.yaml', 'behaviors/nothing.yaml'), 'nothing.yaml', 'file behaviors/nothing.yaml tidak ada', ''],
    ['a behavior of another version', swap('tmf622/5.0.0', 'tmf622/4.0.0'), 'spec: tmf622', 'file ini untuk tmf622/5.0.0, component-nya memakai tmf622/4.0.0', 'sesuaikan'],
    ['a resource only the behavior uses', swap('    behavior: behaviors/order.yaml', '    resources: [productOrder]\n    behavior: behaviors/order.yaml'), 'resources: [productOrder]', 'cancelProductOrder tidak dipilih, tetapi behaviors/order.yaml memakainya', 'tambahkan cancelProductOrder'],
    // references
    ['a record of nobody', reference('{ from: stock.productStock.place, to: site.geographicSite }'), 'site.geographicSite', 'tidak ada component "site"', ''],
    ['a resource that was not chosen', swap('to: catalog.productOffering }', 'to: catalog.productSpecification }'), 'productSpecification', 'catalog.productSpecification tidak dipilih', 'tambahkan productSpecification ke resources milik catalog (baris'],
    ['a list', reference('{ from: order.productOrder.relatedParty, to: party.individual }'), 'relatedParty, to', 'order.productOrder.relatedParty: relatedParty adalah daftar, bukan rujukan', 'relatedParty.partyOrPartyRole'],
    ['an attribute that is spelled wrong', reference('{ from: order.productOrder.relatedPary.partyOrPartyRole, to: party.individual }'), 'relatedPary', 'tidak ada atribut "relatedPary"', 'mungkin maksudnya relatedParty'],
    ['a value', reference('{ from: order.productOrder.description, to: party.individual }'), 'productOrder.description', 'description bukan rujukan', 'yang punya id'],
    ['an object without an id', reference('{ from: stock.productStock.productStockLevel, to: party.individual }'), 'productStockLevel,', 'productStockLevel bukan rujukan', 'yang punya id'],
    ['a filter on something else', reference('{ from: "order.productOrder.billingAccount[role=x]", to: party.individual }'), 'billingAccount[', 'billingAccount bukan daftar', 'tulis billingAccount saja'],
    ['a filter by what is not there', reference('{ from: "order.productOrder.relatedParty[rol=Customer].partyOrPartyRole", to: party.individual }'), 'rol=Customer', 'baris relatedParty tidak punya atribut "rol"', 'role'],
    ['a relation within a component', reference('{ from: order.cancelProductOrder.productOrder, to: order.productOrder }'), 'cancelProductOrder.productOrder', 'productOrder menunjuk ke ProductOrder di component yang sama', 'hapus baris ini'],
    ['the same reference twice', reference('{ from: stock.reserveProductStock.relatedEntity, to: order.productOrder }'), 'relatedEntity', 'ditulis dua kali', 'gabungkan'],
    // where things run
    ['a component nowhere', both(custom, swap('[stock, flow]', '[flow]')), 'services:', 'component stock belum ditempatkan di service mana pun', 'tambahkan stock'],
    ['a component twice', both(custom, swap('[stock, flow]', '[stock, flow, party]')), 'shop-back', 'party sudah ada di service shop-front', 'satu component berjalan di satu service'],
    ['two services of one name', both(custom, swap('shop-back', 'shop-front')), 'components: [stock, flow]', 'ada dua service bernama shop-front', ''],
    ['a service with something nobody knows', both(custom, swap('[stock, flow]', '[stok, stock, flow]')), 'stok, stock', 'tidak ada component "stok"', 'mungkin maksudnya stock'],
    ['databases without a broker', both(custom, swap('mode: custom', 'mode: custom\n  database: per-service'), swap('broker: auto', 'broker: none')), 'broker: none', 'butuh RabbitMQ', 'database: shared'],
    // people
    ['people in nothing', swap('provider: check', 'provider: orang'), 'provider: orang', 'tidak ada component "orang"', ''],
    ['people where nobody signs in', swap('provider: check', 'provider: stock'), 'provider: stock', 'stock tidak punya access.login', 'tulis check'],
    ['a grant for something else', grant('read: [ordr]'), 'ordr', 'tidak ada component "ordr"', 'mungkin maksudnya order'],
    ['a grant for a resource that is not there', grant('read: [order.produkOrder]'), 'produkOrder', 'order tidak punya resource "produkOrder"', 'mungkin maksudnya productOrder'],
    ['a grant for what was not chosen', grant('read: [catalog.productSpecification]'), 'productSpecification', 'catalog.productSpecification tidak dipilih', ''],
    ['an action that is not there', grant('do: [order.productOrder.batal]'), 'batal', 'order.productOrder tidak punya aksi "batal"', 'yang ada: hold, cancel'],
    ['a grant over the people themselves', grant('read: [check]'), 'check', 'hak atas check sendiri tidak ditulis di sini', 'tulis di contoh'],
    ['something the spec does not have', grant('delete: [order.cancelProductOrder]'), 'delete:', 'order.cancelProductOrder tidak bisa delete: spec-nya tidak punya operasi itu', 'yang ada: read, create'],
    ['a right the orchestrator does not have', grant('delete: [flow.run]'), 'delete:', 'flow.run tidak bisa delete', 'yang ada: read'],
    // files, ports, the last time
    ['a flow that is not there', swap('flows/order.flow.yaml', 'flows/nothing.flow.yaml'), 'nothing.flow', 'file flows/nothing.flow.yaml tidak ada', ''],
    ['a view that is not there', swap('bff/shop.bff.yaml', 'bff/nothing.yaml'), 'bff/nothing', 'file bff/nothing.yaml tidak ada', ''],
    ['pages from another app, of a component there is not', swap('  layout: portal.layout.yaml\n', '  layout: portal.layout.yaml\n  remotes:\n    warehouse: { entry: https://apps.example.com/remoteEntry.js }\n'), 'warehouse:', 'tidak ada component "warehouse"', 'party, catalog'],
    ['pages from another app, of the processes', swap('  layout: portal.layout.yaml\n', '  layout: portal.layout.yaml\n  remotes:\n    flow: { entry: https://apps.example.com/remoteEntry.js }\n'), '    flow: {', 'halaman flow milik portal ini sendiri', 'hapus baris ini'],
    ['pages from another app, of a resource there is not', swap('  layout: portal.layout.yaml\n', '  layout: portal.layout.yaml\n  remotes:\n    stock: { entry: https://apps.example.com/remoteEntry.js, pages: { shelf: Shelf } }\n'), 'shelf', 'shelf', ''],
    ['flows without an orchestrator', both(swap('  - id: flow\n    builtin: orchestrator\n', ''), swap(', flow.run', ''), swap(', flow.run.start', ''), swap('[stock, flow]', '[stock]')), 'orchestration:', 'alur butuh component orchestrator', 'tambahkan'],
  ]) {
    if (only && !name.includes(only)) continue;
    const out = await variant(change);
    const lines = out.text.split('\n');
    const found = out.problems.find((p) => p.what.includes(what) && (p.fix ?? '').includes(fix) && (p.file !== 'solution.yaml' || !at || `${lines[p.line - 1]}\n`.includes(at)));
    check(`wrong: ${name}`, found && !out.model, `expected "${what}" (${fix}) at "${at}"\n${written(out)}`);
    // what follows from a mistake is not a mistake of its own
    check(`wrong: ${name}: said once`, out.problems.length <= 2, written(out));
  }

  const broken = await variant(component('{ id: pool, spec: tmf685/3.0.0 }'));
  check('a spec that is broken has an exit code of its own', broken.code === 3, `code ${broken.code}`);
  fs.writeFileSync(file, right);

  // the id of a component that has data
  writeLock(path.join(results, 'shop'), { name: 'shop', components: { party: { source: 'tmf632/5.0.0' }, catalog: { source: 'tmf620/5.0.0' } }, services: { 'shop-front': { port: 4703 } } });
  const renamed = await variant((t) => t.replaceAll('party.', 'people.').replace('- id: party', '- id: people').replace('[party,', '[people,'));
  check('wrong: another id for the same data', renamed.problems.some((p) => p.what.includes('sebelumnya ber-id party') && p.fix.includes('kembalikan id: party')), written(renamed));
  const kept = await variant(custom);
  check('a service keeps the port it had', kept.model?.services[0].port === 4703 && kept.model.services[1].port === 4701, JSON.stringify(kept.model?.services));
  fs.rmSync(results, { recursive: true });
  fs.writeFileSync(file, right);

  // another solution on this computer
  const other = path.join(path.dirname(dir), 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'solution.yaml'), right.replace('name: shop\n', 'name: other\n'));
  const twice = await checkSolution(file, { results });
  check('wrong: a port of another solution', twice.problems.some((p) => p.what === 'port 4700 juga dipakai solution other' && /47\d\d/.test(p.fix)), written(twice));
  fs.rmSync(other, { recursive: true });

  // a folder with a space, and no file at all
  const spaced = path.join(ROOT, 'with a space', 'shop');
  fs.cpSync(dir, spaced, { recursive: true });
  const there = await checkSolution(path.join(spaced, 'solution.yaml'), { results });
  check('right: a folder with a space', !there.problems.length, written(there));
  const nothing = await checkSolution(path.join(dir, 'nothing.yaml'), { results });
  check('wrong: no such file', nothing.problems[0]?.what === 'file ini tidak ada' && nothing.code === 2, written(nothing));

  // the example of the contract, with the files it names
  const contract = path.join(REPO, 'docs', 'solution-engine', 'kontrak');
  if (!only && fs.existsSync(contract)) {
    const read = (f) => fs.readFileSync(path.join(contract, f), 'utf8');
    const at = copy('contract');
    const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), text); };
    for (const doc of read('behavior.example.yaml').split(/^---$/m).slice(1)) {
      const to = { tmf687: 'stock', tmf622: 'order', tmf678: 'bill' }[/^spec: (tmf\d+)/m.exec(doc)[1]];
      put(`behaviors/${to}.yaml`, doc);
    }
    put('flows/pesanan-sampai-tagihan.flow.yaml', read('flow.example.yaml').split(/^---$/m)[1] ?? 'apiVersion: flow/v1\n');
    put('bff/penjualan.bff.yaml', read('bff.example.yaml'));
    put('people.domain.yaml', fs.readFileSync(path.join(GENERATORS, 'be-go', 'internal', 'domain', 'testdata', 'inspection.domain.yaml')));
    put('solution.yaml', read('solution.example.yaml'));
    const out = await checkSolution(path.join(at, 'solution.yaml'), { results });
    check('right: the example of the contract', !out.problems.length, written(out));
    const [a, b] = [fs.readFileSync(path.join(HERE, 'solution.schema.json'), 'utf8'), read('solution.schema.json')].map((t) => JSON.stringify({ ...JSON.parse(t), $comment: '' }));
    check('the schema is that of the contract', a === b);
  }
}

fs.rmSync(ROOT, { recursive: true, force: true });
for (const f of failures) console.log(`FAIL  ${f}`);
console.log(failures.length ? `${failures.length} of ${passed + failures.length} checks failed` : `PASS  ${passed} checks of solution.yaml`);
process.exit(failures.length ? 1 : 0);
