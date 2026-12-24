import { useMemo } from 'react';
import { cleanGoals, goalsOnThisDevice, type Goals } from '@/lib/goals';
import { usePreferences } from '@/lib/preferences';

/** Your goal and sounds: from your account, or what this browser still knows from before. */
export function useGoals(): Goals {
  const { goal_alarm: saved } = usePreferences();
  return useMemo(() => (saved ? cleanGoals(saved) : goalsOnThisDevice()), [saved]);
}
