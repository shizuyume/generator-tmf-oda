// index.mjs — the portal of an application, for the step `portal` of a solution (shared/solution/steps/portal.mjs):
//   portalSpec(model, capabilities, doors) → { spec, text, warnings }           neudela-fe/v2; doors = its bff/v1, defined
//   portalFiles(spec, { layout })       → Map<path, content>                    the whole app
//   starterPortalLayout(spec)           → text                                  neudela-layout/v2, for an app nobody arranged yet
// None of them writes a file, and the same input always gives the same output.
export { askedBy, classOf, shapeOf } from './component.mjs';
export { portalSpec } from './fromModel.mjs';
export { portalFiles } from './files.mjs';
export { starterPortalLayout } from './starter.mjs';
export { validatePortal } from './validate.mjs';
export { completed, isPortalSpecText, loadPortalFile, loadPortalText } from './load.mjs';
export { checkPortalLayout, portalNames } from './layout.mjs';
export { mergedApp } from './merge.mjs';
