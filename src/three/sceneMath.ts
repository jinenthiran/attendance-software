import { CustomerLocation } from '../types/attendance';

export type CameraPresetId = 'overview' | 'service_van' | 'monitoring_grid' | 'rooftop_hvac';

export type Vec3Tuple = [number, number, number];

export interface CameraPresetSpec {
  id: CameraPresetId;
  label: string;
  position: Vec3Tuple;
  target: Vec3Tuple;
}

export interface PerimeterStationCoord {
  index: number;
  x: number;
  z: number;
  rotY: number;
}

export interface SiteLayoutMetrics {
  buildingWidth: number;
  buildingDepth: number;
  buildingHeight: number;
  bayCount: number;
  stationCount: number;
}

const CAMERA_PRESET_MAP: Record<CameraPresetId, CameraPresetSpec> = {
  overview: {
    id: 'overview',
    label: 'Overview',
    position: [22, 13.5, 23],
    target: [0, 2.2, 0],
  },
  service_van: {
    id: 'service_van',
    label: 'Service Van',
    position: [13.5, 4.2, 14.5],
    target: [6.8, 1.3, 7.6],
  },
  monitoring_grid: {
    id: 'monitoring_grid',
    label: 'Monitoring Grid',
    position: [-14.5, 8.2, 18.5],
    target: [-3.5, 0.6, 4.0],
  },
  rooftop_hvac: {
    id: 'rooftop_hvac',
    label: 'Rooftop HVAC',
    position: [10.5, 11.2, -11.5],
    target: [0, 6.2, -1.5],
  },
};

export const CAMERA_PRESETS: CameraPresetSpec[] = [
  CAMERA_PRESET_MAP.overview,
  CAMERA_PRESET_MAP.service_van,
  CAMERA_PRESET_MAP.monitoring_grid,
  CAMERA_PRESET_MAP.rooftop_hvac,
];

export function getCameraPreset(id: CameraPresetId): CameraPresetSpec {
  return CAMERA_PRESET_MAP[id];
}

export function detectSoftwareRendererName(rendererString: string): boolean {
  return /SwiftShader|llvmpipe|Software Rasterizer|WARP/i.test(rendererString);
}

export function dampScalar(current: number, target: number, lambda: number, dt: number): number {
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  const factor = 1 - Math.exp(-lambda * clampedDt);
  return current + (target - current) * factor;
}

export function dampTuple3(
  current: Vec3Tuple,
  target: Vec3Tuple,
  lambda: number,
  dt: number
): Vec3Tuple {
  return [
    dampScalar(current[0], target[0], lambda, dt),
    dampScalar(current[1], target[1], lambda, dt),
    dampScalar(current[2], target[2], lambda, dt),
  ];
}

export function computeSiteMetrics(customer?: CustomerLocation | null): SiteLayoutMetrics {
  const key = customer ? `${customer.id}:${customer.locationName}` : 'default-site';
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const bayCount = 2 + (hash % 2); // 2 or 3 loading bays
  const buildingWidth = bayCount === 3 ? 15.6 : 13.4;
  const buildingDepth = 9.2 + ((hash >> 3) % 3) * 0.7;
  const buildingHeight = 5.4 + ((hash >> 5) % 2) * 0.5;
  const stationCount = 12;

  return {
    buildingWidth,
    buildingDepth,
    buildingHeight,
    bayCount,
    stationCount,
  };
}

export function generatePerimeterStationCoords(
  count: number,
  halfWidth: number,
  halfDepth: number
): PerimeterStationCoord[] {
  const coords: PerimeterStationCoord[] = [];
  const marginX = halfWidth + 1.85;
  const marginZ = halfDepth + 1.85;
  const safeCount = Math.max(4, count);

  for (let i = 0; i < safeCount; i++) {
    const t = i / safeCount;
    const perimeterAngle = t * Math.PI * 2;
    const rawX = Math.cos(perimeterAngle);
    const rawZ = Math.sin(perimeterAngle);
    // Project circle onto rounded perimeter rectangle
    const scale = 1 / Math.max(Math.abs(rawX), Math.abs(rawZ), 0.0001);
    const x = Number((rawX * scale * marginX * 0.92).toFixed(3));
    const z = Number((rawZ * scale * marginZ * 0.92).toFixed(3));
    const rotY = Math.atan2(-x, -z);
    coords.push({ index: i + 1, x, z, rotY });
  }

  return coords;
}

export function generateBollardCoords(halfSpanX: number, halfSpanZ: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const stepsX = 7;
  const stepsZ = 5;

  for (let i = 0; i <= stepsX; i++) {
    const x = -halfSpanX + (i / stepsX) * halfSpanX * 2;
    // Leave central driveway opening at the front edge (+Z)
    if (Math.abs(x) > 3.2) {
      pts.push([Number(x.toFixed(2)), halfSpanZ]);
    }
    pts.push([Number(x.toFixed(2)), -halfSpanZ]);
  }

  for (let j = 1; j < stepsZ; j++) {
    const z = -halfSpanZ + (j / stepsZ) * halfSpanZ * 2;
    pts.push([-halfSpanX, Number(z.toFixed(2))]);
    pts.push([halfSpanX, Number(z.toFixed(2))]);
  }

  return pts;
}

export interface CourtyardTreePlacement {
  x: number;
  z: number;
  scale: number;
  tintHex: number;
}

export function generateTreeCoords(): CourtyardTreePlacement[] {
  const ring: Array<[number, number]> = [
    [-19.5, -13.5],
    [-14.0, -16.5],
    [-6.0, -17.5],
    [6.5, -17.2],
    [14.5, -16.2],
    [19.8, -12.5],
    [-20.5, -3.5],
    [-20.2, 6.8],
    [-18.5, 14.8],
    [20.2, -3.0],
    [20.4, 6.2],
    [18.8, 14.5],
  ];

  const greens = [0x1c6b4d, 0x227a57, 0x165b41, 0x2a8560];
  return ring.map(([x, z], idx) => {
    const scaleOffset = ((idx % 5) - 2) * 0.065; // -13% to +13% within +-15%
    return {
      x,
      z,
      scale: Number((1 + scaleOffset).toFixed(3)),
      tintHex: greens[idx % greens.length],
    };
  });
}
