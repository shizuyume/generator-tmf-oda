import type { ReactNode } from 'react';
import { ClipboardCheck, Eye, PenLine } from 'lucide-react';
import { NeuronButton } from 'neudela';
import ListTableRowMenu from '../components/list-table/ListTableRowMenu';
import { useMediaQuery } from '../hooks/useMediaQuery';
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
  /** A step of the record itself, which deserves a button of its own where there is room for it. */
  step?: boolean;
  onClick: () => void;
}

const SCREEN_ICONS = { work: PenLine, check: ClipboardCheck, view: Eye };
export function screenIcon(purpose: Screen['purpose']): ReactNode {
  const Icon = SCREEN_ICONS[purpose];
  return <Icon size={16} />;
}

/**
 * What can be done with a record, on its page: the first as a button, the others in a menu. On a wide screen the step
 * after it is a button too; what cannot easily be undone stays in the menu.
 */
export default function RecordActions({ name, choices }: Readonly<{ name: string; choices: Choice[] }>) {
  const wide = useMediaQuery('(min-width: 1024px)');
  const [first, second] = choices;
  if (!first) return null;
  const shown = wide && second?.step && second.tone !== 'danger' ? [first, second] : [first];
  const others = choices.slice(shown.length);
  // one of them asks for attention: the first that does something
  const main = shown.find((c) => !c.quiet);
  return (
    <>
      {shown.map((c) => (
        <NeuronButton key={c.key} type="button" variant={c !== main ? 'secondary' : c.tone === 'danger' ? 'danger' : 'primary'} leadingIcon={c.icon} onClick={c.onClick}>
          {c.label}
        </NeuronButton>
      ))}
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
