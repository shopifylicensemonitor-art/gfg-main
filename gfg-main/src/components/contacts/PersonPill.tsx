import type { ContactPerson } from '@/api';
import { StatusPill } from '@/components/ui/status-pill';

/** Whether they can be emailed. */
export function PersonPill({ person }: { person: ContactPerson }) {
  if (person.do_not_contact) return <StatusPill status="unsubscribed" label="Do not contact" />;
  return <StatusPill status={person.verify_status ?? 'unchecked'} />;
}
