import { KINDS } from '@/components/inbox/kinds';
import { StatusPill } from '@/components/ui/status-pill';

/** What kind of answer it looks like. An ordinary one gets no label. */
export function KindPill({ kind }: { kind: string }) {
  const known = KINDS.find((k) => k.value === kind);
  return known ? <StatusPill status={known.status} label={known.label} /> : null;
}
