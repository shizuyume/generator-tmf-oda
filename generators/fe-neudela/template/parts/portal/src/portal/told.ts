import { useRef } from 'react';

/**
 * What the service said about a list as a whole, such as "there is no price for this": the rules of the form find
 * nothing wrong with it, so it stands until the list is another one than was sent.
 */
export function useTold(root: { type?: unknown; message?: string } | undefined, values: unknown): string | undefined {
  const sent = useRef<{ root: unknown; values: string } | null>(null);
  const now = JSON.stringify(values);
  if (root && sent.current?.root !== root) sent.current = { root, values: now };
  return root?.type === 'server' && sent.current?.values === now ? root.message : undefined;
}
