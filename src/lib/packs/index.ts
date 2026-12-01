// The optional plant packs, in the order the Plant library lists them. A new pack is a file
// here exporting a PlantPack, added to this list. Plant ids must be unique across every pack.
import { EU_TREES, EU_HEDGEROW, GARDEN_ORNAMENTALS } from './europe.ts';
import type { PlantPack } from '../species.ts';

export const PACKS: PlantPack[] = [EU_TREES, EU_HEDGEROW, GARDEN_ORNAMENTALS];
