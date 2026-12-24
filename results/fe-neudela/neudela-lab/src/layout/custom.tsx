import { Component, Suspense, lazy } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { NeuronAlert } from 'neudela';
import { TEXT } from '../text';

// Components of your own, for `block: custom` in spec/layout.yaml: src/custom/<name>.tsx with the
// component as its default export. The generator never writes there.

/** What such a component gets, besides the `props` of its block. */
export interface CustomProps {
  /** On a record page: the record as the service returned it. */
  record?: Record<string, any>;
  [prop: string]: unknown;
}

const FILES = import.meta.glob<{ default: ComponentType<CustomProps> }>('../custom/*.tsx');
const COMPONENTS = new Map(Object.entries(FILES).map(([file, load]) => [file.replace(/^.*\/|\.tsx$/g, ''), lazy(load)]));

/** A fault in one component leaves the rest of the page standing. */
class Guard extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <NeuronAlert variant="danger" title={TEXT.custom.failed} description={`src/custom/${this.props.name}.tsx`} actions={[{ label: TEXT.custom.retry, onClick: () => this.setState({ failed: false }) }]} />;
  }
}

export function Custom({ name, ...props }: Readonly<{ name: string } & CustomProps>) {
  const Own = COMPONENTS.get(name)!; // tools/checkLayout.mjs knows the files
  return (
    <Guard name={name}>
      <Suspense fallback={<div className="dt-skel dt-skel--card" aria-busy="true" />}><Own {...props} /></Suspense>
    </Guard>
  );
}
