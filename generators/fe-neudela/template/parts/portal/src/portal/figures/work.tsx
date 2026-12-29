import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';
import { WORDS } from '../text';

// The blocks with what somebody has to do vanish when there is nothing in them. When all of them are gone, that is
// said once, so that an empty place does not look like something that failed.

type Said = Record<string, boolean | undefined>;
const WorkContext = createContext<{ said: Said; say: (block: string, some: boolean | undefined) => void }>({ said: {}, say: () => {} });

export function WorkProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [said, setSaid] = useState<Said>({});
  const value = useMemo(() => ({ said, say: (block: string, some: boolean | undefined) => setSaid((s) => (block in s && s[block] === some ? s : { ...s, [block]: some })) }), [said]);
  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

/** `some` = there is something to do in this block; undefined = not known yet. */
export function useWork(block: string, some: boolean | undefined): void {
  const { say } = useContext(WorkContext);
  useEffect(() => { say(block, some); }, [say, block, some]);
}

export function NothingWaits() {
  const { said } = useContext(WorkContext);
  const all = Object.values(said);
  if (all.length === 0 || all.some((x) => x !== false)) return null;
  return <p className="wk-none"><CircleCheck size={18} aria-hidden="true" />{WORDS.home.nothing}</p>;
}
