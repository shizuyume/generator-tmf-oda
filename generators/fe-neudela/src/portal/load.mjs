// load.mjs — read a neudela-fe/v2 document: one app over several components (kind Portal). Each component has
// the blocks of a neudela-fe/v1 app; `template` and `generation` come from the generator as they do there.
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { builtinTemplate } from '../loadSpec.mjs';

export const PORTAL_API_VERSION = 'neudela-fe/v2';

export const isPortalSpecText = (text) => /^apiVersion:\s*["']?neudela-fe\/v2["']?\s*$/m.test(text);

/** The document with what every app has. Throws when it is another kind of document. */
export function completed(doc, name = '<spec>') {
  if (doc?.apiVersion !== PORTAL_API_VERSION || doc.kind !== 'Portal') throw new Error(`${name}: apiVersion must be ${PORTAL_API_VERSION}, and kind Portal`);
  if (!doc.app) throw new Error(`${name}: missing the app block`);
  const { template, generation } = builtinTemplate();
  return { ...doc, generation, template };
}

/** A day without quotes stays the text it is. */
export const loadPortalText = (text, name) => completed(yaml.load(text, { schema: yaml.CORE_SCHEMA }), name);
export const loadPortalFile = (file) => loadPortalText(fs.readFileSync(file, 'utf8'), path.basename(file));
