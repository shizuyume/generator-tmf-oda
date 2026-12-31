// names.mjs — what the parts of a portal are called. Every page, service, type and picker belongs to a
// component, and its name begins with that component: two APIs can both have a `category`.
import { cap, kebab, lowerFirst, words } from '../attributes.mjs';

/** `productOrder` of the component `order` → `order.productOrder`; a full name stays as it is. */
export const keyOf = (component, name) => (name.includes('.') ? name : `${component}.${name}`);
export const componentOf = (key) => key.split('.')[0];

const pascal = (text) => words(text).map(cap).join('');
/** `order.productOrder` → `OrderProductOrder`, the file and the type. */
export const fileOf = (key) => key.split('.').map(pascal).join('');
/** → `order-product-order`, the address and the folder. */
export const slugOf = (key) => key.split('.').map(kebab).join('-');
export const serviceOf = (key) => `${lowerFirst(fileOf(key))}Service`;

/** A place in a record as an identifier: `requestedProduct.productOffering` → `requestedProductProductOffering`. */
export const identifierAt = (at) => at.split(/[^A-Za-z0-9]+/).filter(Boolean).map((part, i) => (i ? cap(part) : part)).join('');

/** The first attribute on the way: `relatedParty[role=Customer].partyOrPartyRole` → `relatedParty`. */
export const topOf = (at) => /^[@\w-]*/.exec(at)[0];

/** Pages that are not made from records: their addresses, and the names a layout knows them by. */
export const SCREENS = { task: '/task', run: '/run', flow: '/flow', search: '/search', menu: '/menu' };
/** A component of an API spec: how its records are kept is written down. One of a domain definition keeps them as they are. */
export const ofSpec = (component) => Object.values(component.records ?? {}).some((r) => r.shape);
