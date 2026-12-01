import { useSyncExternalStore } from 'react';
import { subscribeLibrary, activeSpecies } from '../lib/library';
import type { Species } from '../lib/library';

/** The plants to offer (core library and switched-on packs); re-renders when packs change. */
export const useActiveSpecies = (): Species[] => useSyncExternalStore(subscribeLibrary, activeSpecies);
