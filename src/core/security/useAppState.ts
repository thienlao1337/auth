import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

/** `currentState` can be null before the first native event; a launching app is in the foreground. */
const initialState = (): AppStateStatus => (AppState.currentState as AppStateStatus | null | undefined) ?? 'active';

export function useAppState(): AppStateStatus {
  const [state, setState] = useState<AppStateStatus>(initialState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setState);
    return () => sub.remove();
  }, []);
  return state;
}
