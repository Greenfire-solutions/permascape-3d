// Local coordinates: metres from the site centre, x east, y north. Heights are metres above
// the lowest point of the site (site.base is that point's real elevation above sea level).

export type ObjectType =
  | 'plant' | 'building' | 'greenhouse' | 'tank' | 'pond' | 'garden'
  | 'compost' | 'coop' | 'hive' | 'irrigation';

export interface JournalEvent {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'planted' | 'watered' | 'pruned' | 'fed' | 'mulched' | 'harvested' | 'issue' | 'treated' | 'note' | 'built';
  text?: string;
  qtyKg?: number;
  taskId?: string;
}

export interface SiteObject {
  id: string;
  type: ObjectType;
  name: string;
  x: number;
  y: number;
  rotation: number; // degrees, clockwise from north
  scale: number;
  color?: string;
  species?: string; // plant library id
  planted?: string; // YYYY-MM-DD, also "built" date for structures
  source?: string; // nursery, vendor, seed lot
  cost?: number;
  notes?: string;
  events: JournalEvent[];
  // structure dimensions in metres
  width?: number;
  depth?: number;
  height?: number;
  radius?: number;
  capacityL?: number;
  isFlowing?: boolean;
  waterLevel?: number; // pond water surface height (local metres)
  crop?: string; // garden beds: the library id of what is growing in it
  status?: Status; // existing on the land, or proposed by the design (the default)
  phase?: number; // build year: 1, 2 or 3
  // buildings: the roof. Left out means a 30 degree gable in red brown, the original look.
  roofStyle?: RoofStyle;
  roofPitch?: RoofPitch; // degrees; ignored for a flat roof
  roofColor?: string;
  locked?: boolean; // cannot be dragged on the map until unlocked
}

export type RoofStyle = 'gable' | 'shed' | 'flat';
export type RoofPitch = 15 | 30 | 45;

/** Common roofing colours, offered as swatches on a building. The first is the default. */
export const ROOF_COLORS: { color: string; name: string }[] = [
  { color: '#7c3f2c', name: 'Red brown tile' },
  { color: '#b4532a', name: 'Terracotta' },
  { color: '#5a4030', name: 'Brown' },
  { color: '#3a3d42', name: 'Charcoal' },
  { color: '#1f2124', name: 'Black' },
  { color: '#5b6670', name: 'Slate grey' },
  { color: '#a7adb2', name: 'Galvanised steel' },
  { color: '#2f5a3c', name: 'Forest green' },
  { color: '#2f4f6f', name: 'Blue' },
  { color: '#c9b48a', name: 'Sand' },
];

export type Status = 'existing' | 'proposed';

export type FeatureKind = 'path' | 'zone' | 'swale' | 'berm' | 'fence' | 'keyline' | 'sector' | 'paddock' | 'boundary';

export type SectorType = 'sun-summer' | 'sun-winter' | 'wind' | 'cold-wind' | 'fire' | 'view' | 'noise' | 'wildlife' | 'flood' | 'frost';
export type Animal = 'chickens' | 'ducks' | 'geese' | 'goats' | 'sheep' | 'pigs' | 'cattle' | 'rabbits' | 'bees';

export interface Feature {
  id: string;
  kind: FeatureKind;
  name: string;
  points: [number, number][];
  width?: number; // path width, swale/berm width
  depth?: number; // swale depth
  height?: number; // berm height
  zone?: number; // permaculture zone 0 to 5
  color?: string;
  notes?: string;
  // sector: points[0] is the origin, points[1] the tip; spread is the wedge's full angle in degrees
  sector?: SectorType;
  spread?: number;
  // paddock: the animals grazing it and how many
  animal?: Animal;
  head?: number;
  restDays?: number;
  group?: string; // keyline lines made together share a group id
  status?: Status;
  phase?: number;
  locked?: boolean; // its corners cannot be dragged on the map until unlocked
}

export interface Climate {
  years: number;
  period: string;
  annualPrecipMm: number;
  monthlyPrecipMm: number[];
  monthlyMeanMinC: number[];
  monthlyMeanMaxC: number[];
  meanAnnualMinC: number | null;
  zone: { zone: number; label: string; minF: number } | null;
  frostFree: boolean;
  lastSpringFrost: string | null;
  firstFallFrost: string | null;
  growingSeasonDays: number | null;
  source: string;
  // version 2: what the plant advisor needs
  version?: number;
  monthlyMeanC?: number[];
  frost?: { frostFree: boolean; years: number; frostYears: number; lastMean?: number | null; lastLate?: number | null; firstMean?: number | null; firstEarly?: number | null; seasonSafe?: number | null };
  gdd10?: number;
  hotDays?: number;
  veryHotDays?: number;
  chillHours?: number | null;
  chillMethod?: string;
  koppen?: { code: string; name: string };
  wetSeason?: { allYear: boolean; startMonth?: number | null; months?: number };
  zoneOfficial?: { label: string; zip: string; rangeF: string; source: string } | null;
}

export interface Soil {
  available: boolean;
  note?: string;
  mapUnit?: string;
  components?: { name: string; percent: number | null }[];
  drainage?: string | null;
  hydrologicGroup?: string | null;
  order?: string | null;
  topsoilTexture?: string | null;
  pH?: number | null;
  organicMatterPct?: number | null;
  source?: string;
}

export interface Site {
  address: string;
  lat: number | null; // null for a blank sandbox
  lon: number | null;
  size: number; // metres, square
  n: number; // grid segments per side (64, 128 or 256)
  base: number; // elevation of local height 0, metres above sea level
  source: string;
  sourceResM: number | null;
  note?: string;
  climate?: Climate | null;
  soil?: Soil | null;
  overrides?: { zone?: string; lastFrost?: string; firstFrost?: string };
  surroundings?: Surroundings | null;
}

/** Public map layers on and around the land, in local metres, clipped to the site square. */
export interface Surroundings {
  fetched: string;
  errors: Record<string, string>;
  sources: Record<string, string>;
  flood?: { zone: string; sfha: boolean; floodway: boolean; label: string; ring: [number, number][] }[] | null;
  wetlands?: { type: string; code: string; ring: [number, number][] }[] | null;
  streams?: { name: string | null; kind: string; line: [number, number][] }[] | null;
  soils?: SoilUnit[] | null;
  osm?: {
    buildings: { name: string | null; kind: string; ring: [number, number][] }[];
    roads: { name: string | null; kind: string; service?: string | null; surface: string | null; line: [number, number][] }[];
    water: { name: string | null; kind: string; line?: [number, number][]; ring?: [number, number][] }[];
    /** parking lots and woodland (older saved projects have none) */
    areas?: { name: string | null; kind: 'parking' | 'woodland'; ring: [number, number][] }[];
  } | null;
}

export interface SoilUnit {
  mukey: string; name: string; share: number; rings: [number, number][][];
  drainage: string | null; hydgrp: string | null; flooding: string | null; ponding: number | null; slope: number | null;
  bedrockCm: number | null; waterTableCm: number | null; pH: number | null; organicPct: number | null;
}

/** What the client wants, in their words: the designer's intake. */
export interface Brief {
  client?: string;
  contact?: string;
  people?: number;
  hoursPerWeek?: number;
  budget?: number;
  years?: number;
  water?: 'rain' | 'well' | 'mains' | 'spring' | 'creek';
  animals?: string;
  keep?: string;
  problems?: string;
  access?: string;
  wants?: string;
  notes?: string;
}

export interface WaterUse { people?: number; litresPerPerson?: number; supply?: Brief['water'] }

export type Overlay = 'none' | 'slope' | 'aspect' | 'elevation' | 'flow' | 'sun' | 'soil';

export interface Settings {
  exaggeration: number;
  overlay: Overlay;
  overlayOpacity: number;
  /** older projects only: the satellite photo's switch and opacity now live in its image layer */
  satellite: boolean;
  imageOpacity: number;
  contours: boolean;
  contourInterval: number; // metres
  grid: boolean;
  units: 'metric' | 'imperial';
  layers: Record<LayerId, boolean>;
  phaseShown?: number; // show the design as built up to this year (3 shows everything)
  /** plant packs switched on (the core library is always on); older projects have none */
  plantPacks?: string[];
}

export type LayerId = 'plants' | 'structures' | 'gardens' | 'water' | 'paths' | 'zones' | 'earthworks' | 'sectors' | 'existing' | 'hazards';

/**
 * A picture laid flat on the ground under the design: the satellite photo, or your own drone
 * photo, scanned plan or sketch. Layers are kept bottom to top.
 */
export interface ImageLayer {
  id: string;
  kind: 'satellite' | 'custom';
  name: string;
  visible: boolean;
  opacity: number; // 0 to 1
  /** custom: the stored file, served from the project's image folder */
  file?: string;
  /** custom: the stored image's size in pixels, width then height */
  px?: [number, number];
  /** custom: where the image's top-left, top-right, bottom-right and bottom-left corners sit, in local metres */
  corners?: [[number, number], [number, number], [number, number], [number, number]];
  /** custom: the points last matched by hand, picture pixels to local metres, so matching can be picked up again */
  matches?: { px: [number, number]; map: [number, number] }[];
  locked?: boolean;
}

export interface DesignState {
  heights: Float32Array;
  objects: SiteObject[];
  features: Feature[];
  images?: ImageLayer[];
}

export interface Project {
  id: string;
  name: string;
  version: 1;
  created: string;
  updated?: string;
  site: Site;
  originalHeights: string; // base64 Float32Array, the terrain as surveyed
  heights: string; // base64 Float32Array, the terrain as designed
  objects: SiteObject[];
  features: Feature[];
  settings: Settings;
  thumb?: string | null;
  goals?: string[];
  ai?: AiTurn[];
  brief?: Brief;
  prices?: Record<string, number>;
  proposal?: string;
  water?: WaterUse;
  /** pictures under the design, bottom to top (older projects have none: the satellite photo is assumed) */
  imageLayers?: ImageLayer[];
  /** only in an exported project file: the custom images themselves, as data URLs by file name */
  imageData?: Record<string, string>;
}

export interface AiAction {
  kind: 'plant' | 'guild' | 'hedge' | 'zone' | 'swale' | 'pond' | 'structure' | 'garden' | 'path' | 'paddock' | 'fence';
  label: string;
  why: string;
  species?: string;
  x?: number;
  y?: number;
  points?: [number, number][];
  zone?: number;
  structure?: 'building' | 'shed' | 'greenhouse' | 'tank' | 'compost' | 'coop' | 'hive';
  size?: number; // radius for ponds, length for swales, capacity in litres for tanks
  width?: number;
  depth?: number;
  animal?: Animal;
  head?: number; // how many animals in a paddock
  phase?: number; // build year 1, 2 or 3
}

export interface AiTurn {
  id: string;
  at: string;
  mode: 'ask' | 'design';
  question: string;
  answer: string;
  actions: AiAction[];
  applied?: number[];
  seconds?: number;
  // the critic's pass over a design: what it flagged, which proposals it dropped, what it added
  critique?: { answer: string; dropped: number[]; added: number; seconds?: number; settled?: string[] } | null;
  checks?: string[];
}

export const LAYER_OF: Record<ObjectType, LayerId> = {
  plant: 'plants', building: 'structures', greenhouse: 'structures', tank: 'water', pond: 'water',
  garden: 'gardens', compost: 'structures', coop: 'structures', hive: 'structures', irrigation: 'water',
};

export const DEFAULT_SETTINGS: Settings = {
  exaggeration: 1,
  overlay: 'none',
  overlayOpacity: 0.65,
  satellite: true,
  imageOpacity: 1,
  contours: true,
  contourInterval: 0.6096,
  grid: false,
  units: 'imperial',
  layers: { plants: true, structures: true, gardens: true, water: true, paths: true, zones: true, earthworks: true, sectors: true, existing: true, hazards: true },
  phaseShown: 3,
};
