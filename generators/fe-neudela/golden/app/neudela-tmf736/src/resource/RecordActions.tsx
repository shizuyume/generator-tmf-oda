import type { ReactNode } from 'react';
import { ClipboardCheck, Eye, PenLine } from 'lucide-react';
import { NeuronButton } from 'neudela';
import ListTableRowMenu from '../components/list-table/ListTableRowMenu';
import { TEXT } from '../text';
import type { Screen } from './steps';
import './Resource.css';

export interface Choice {
  key: string;
  label: string;
  icon: ReactNode;
  tone?: 'brand' | 'neutral' | 'danger';
  /** Only to look at something: no button that asks for attention. */
  quiet?: boolean;
  onClick: () => void;
}

const SCREEN_ICONS = { work: PenLine, check: ClipboardCheck, view: Eye };
export function screenIcon(purpose: Screen['purpose']): ReactNode {
  const Icon = SCREEN_ICONS[purpose];
  return <Icon size={16} />;
}

/** What can be done with a record, on its page: the first as a button, the others in a menu. */
export default function RecordActions({ name, choices: [first, ...others] }: Readonly<{ name: string; choices: Choice[] }>) {
  if (!first) return null;
  return (
    <>
      <NeuronButton type="button" variant={first.quiet ? 'secondary' : first.tone === 'danger' ? 'danger' : 'primary'} leadingIcon={first.icon} onClick={first.onClick}>
        {first.label}
      </NeuronButton>
      {others.length > 0 && (
        <span className="rs-more">
          <ListTableRowMenu
            row={null}
            label={TEXT.list.actionsFor(name)}
            actions={others.map(({ key, label, icon, tone, onClick }) => ({ key, label, icon, tone, ariaLabel: () => label, onClick }))}
          />
        </span>
      )}
    </>
  );
}
