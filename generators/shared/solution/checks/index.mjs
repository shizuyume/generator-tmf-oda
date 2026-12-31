import adopt from './adopt.mjs';
import components from './components.mjs';
import files from './files.mjs';
import identity from './identity.mjs';
import lock from './lock.mjs';
import ports from './ports.mjs';
import references from './references.mjs';
import topology from './topology.mjs';

/**
 * What is looked at after the shape of solution.yaml is right, in this order. A check gets the
 * Solution (../check.mjs) and says what it finds with solution.say and solution.warn. Something new
 * to look at is a file here and a line in this list.
 */
export const CHECKS = [components, adopt, references, topology, identity, files, ports, lock];
