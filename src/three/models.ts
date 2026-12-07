import * as THREE from 'three';
import {
  CourtyardTreePlacement,
  PerimeterStationCoord,
  SiteLayoutMetrics,
} from './sceneMath';

export interface FacilityBuildResult {
  group: THREE.Group;
  hvacRotors: THREE.Group[];
  signMaterial: THREE.MeshStandardMaterial;
}

export interface MonitoringGridResult {
  group: THREE.Group;
  collarMaterials: THREE.MeshStandardMaterial[];
  ledMaterials: THREE.MeshStandardMaterial[];
}

function enableShadows(obj: THREE.Object3D, cast: boolean, receive: boolean) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

export function createContactShadowDisc(
  shadowTex: THREE.CanvasTexture,
  radiusX: number,
  radiusZ: number,
  opacity = 0.68
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.015;
  return mesh;
}

function createHvacUnit(steelTex: THREE.CanvasTexture): {
  unit: THREE.Group;
  rotor: THREE.Group;
} {
  const unit = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7e2,
    map: steelTex,
    roughness: 0.42,
    metalness: 0.62,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x24344d,
    roughness: 0.55,
    metalness: 0.4,
  });

  // Base skid frame
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 1.45), darkMat);
  base.position.y = 0.08;
  unit.add(base);

  // Louvered main housing
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.78, 1.28), metalMat);
  body.position.y = 0.55;
  unit.add(body);

  // Top cylindrical fan shroud (LatheGeometry)
  const shroudPts = [
    new THREE.Vector2(0.42, 0),
    new THREE.Vector2(0.5, 0.06),
    new THREE.Vector2(0.5, 0.22),
    new THREE.Vector2(0.43, 0.24),
  ];
  const shroudGeo = new THREE.LatheGeometry(shroudPts, 20);
  const shroud = new THREE.Mesh(shroudGeo, darkMat);
  shroud.position.set(0.35, 0.94, 0);
  unit.add(shroud);

  // Spinning rotor sub-group
  const rotor = new THREE.Group();
  rotor.position.set(0.35, 1.06, 0);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 14), metalMat);
  rotor.add(hub);

  const bladeGeo = new THREE.BoxGeometry(0.36, 0.02, 0.11);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(bladeGeo, metalMat);
    const angle = (i * Math.PI) / 2;
    blade.position.set(Math.cos(angle) * 0.22, 0, Math.sin(angle) * 0.22);
    blade.rotation.y = -angle;
    blade.rotation.x = 0.28;
    rotor.add(blade);
  }
  unit.add(rotor);

  return { unit, rotor };
}

export function createFacilityBuildingGroup(params: {
  metrics: SiteLayoutMetrics;
  steelTexture: THREE.CanvasTexture;
  signTexture: THREE.CanvasTexture;
  shadowTexture: THREE.CanvasTexture;
  shadowsEnabled: boolean;
}): FacilityBuildResult {
  const { metrics, steelTexture, signTexture, shadowTexture, shadowsEnabled } = params;
  const { buildingWidth, buildingDepth, buildingHeight, bayCount } = metrics;

  const group = new THREE.Group();
  const hvacRotors: THREE.Group[] = [];

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b4,
    roughness: 0.88,
    metalness: 0.05,
  });
  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xe7ecf3,
    roughness: 0.62,
    metalness: 0.12,
  });
  const navyTrimMat = new THREE.MeshStandardMaterial({
    color: 0x123b78,
    roughness: 0.38,
    metalness: 0.35,
  });
  const emeraldTrimMat = new THREE.MeshStandardMaterial({
    color: 0x059669,
    roughness: 0.38,
    metalness: 0.28,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x6f7e94,
    map: steelTexture,
    roughness: 0.48,
    metalness: 0.55,
  });
  const bayDoorMat = new THREE.MeshStandardMaterial({
    color: 0x3b4961,
    map: steelTexture,
    roughness: 0.45,
    metalness: 0.52,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ac8f5,
    roughness: 0.12,
    metalness: 0.1,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    emissive: 0x16396b,
    emissiveIntensity: 0.28,
  });

  // 1. Soft ground contact shadow under footprint
  const footprintShadow = createContactShadowDisc(
    shadowTexture,
    buildingWidth * 0.64,
    buildingDepth * 0.72,
    0.58
  );
  group.add(footprintShadow);

  // 2. Stepped concrete foundation plinth (y = 0..0.4)
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(buildingWidth + 0.7, 0.4, buildingDepth + 0.7),
    concreteMat
  );
  plinth.position.y = 0.2;
  group.add(plinth);

  // 3. Chamfered main industrial hall body (clean flat roof line under roof deck)
  const hw = buildingWidth / 2;
  const wallH = buildingHeight - 0.42;
  const profile = new THREE.Shape();
  profile.moveTo(-hw, 0);
  profile.lineTo(hw, 0);
  profile.lineTo(hw, wallH);
  profile.lineTo(-hw, wallH);
  profile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: buildingDepth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  bodyGeo.translate(0, 0.4, -buildingDepth / 2);
  const bodyMesh = new THREE.Mesh(bodyGeo, facadeMat);
  group.add(bodyMesh);

  // 4. Corporate Royal Blue fascia collar & Emerald top accent stripe
  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(buildingWidth + 0.55, 0.42, buildingDepth + 0.55),
    navyTrimMat
  );
  fascia.position.y = buildingHeight - 0.08;
  group.add(fascia);

  const emeraldStripe = new THREE.Mesh(
    new THREE.BoxGeometry(buildingWidth + 0.62, 0.14, buildingDepth + 0.62),
    emeraldTrimMat
  );
  emeraldStripe.position.y = buildingHeight - 0.35;
  group.add(emeraldStripe);

  // 5. Overhanging ribbed steel roof deck (sits cleanly above extruded body bevel)
  const roofDeckY = buildingHeight + 0.22;
  const roofDeck = new THREE.Mesh(
    new THREE.BoxGeometry(buildingWidth + 1.0, 0.18, buildingDepth + 1.0),
    roofMat
  );
  roofDeck.position.y = roofDeckY;
  group.add(roofDeck);

  // Skylight monitor strip seated flush atop steel roof deck
  const skylight = new THREE.Mesh(
    new THREE.BoxGeometry(buildingWidth * 0.56, 0.26, 1.35),
    glassMat
  );
  skylight.position.set(0, roofDeckY + 0.22, 0.6);
  group.add(skylight);

  // 6. Loading Bay Doors + Canopy on front face (+Z)
  const frontZ = buildingDepth / 2 + 0.08;
  const baySpacing = 3.1;
  const startBayX = -((bayCount - 1) * baySpacing) / 2 + 1.8;

  for (let i = 0; i < bayCount; i++) {
    const bx = startBayX + i * baySpacing;
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 3.05, 0.16), navyTrimMat);
    doorFrame.position.set(bx, 1.92, frontZ);
    group.add(doorFrame);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(2.05, 2.8, 0.2), bayDoorMat);
    doorPanel.position.set(bx, 1.84, frontZ + 0.02);
    group.add(doorPanel);
  }

  // Steel dock canopy above loading bays
  const canopyWidth = bayCount * baySpacing + 0.8;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(canopyWidth, 0.16, 1.65), navyTrimMat);
  canopy.position.set(startBayX + ((bayCount - 1) * baySpacing) / 2, 3.65, frontZ + 0.78);
  canopy.rotation.x = 0.06;
  group.add(canopy);

  // 7. Glazed Front Office Vestibule & Customer Signage Board (-X front corner)
  const officeX = -buildingWidth / 2 + 2.35;
  const vestibule = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.95, 1.4), facadeMat);
  vestibule.position.set(officeX, 1.85, frontZ + 0.55);
  group.add(vestibule);

  const curtainWall = new THREE.Mesh(new THREE.BoxGeometry(2.85, 2.15, 0.12), glassMat);
  curtainWall.position.set(officeX, 1.72, frontZ + 1.24);
  group.add(curtainWall);

  const signMaterial = new THREE.MeshStandardMaterial({
    map: signTexture,
    roughness: 0.35,
    metalness: 0.12,
    emissive: 0x0b162a,
    emissiveIntensity: 0.35,
  });
  const signBacking = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.18, 0.18), navyTrimMat);
  signBacking.position.set(officeX + 0.3, 4.15, frontZ + 0.2);
  group.add(signBacking);

  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.04), signMaterial);
  signFace.position.set(officeX + 0.3, 4.15, frontZ + 0.3);
  group.add(signFace);

  // 8. Two Rooftop HVAC units seated cleanly on top of steel roof deck
  [-2.8, 2.6].forEach((hx) => {
    const { unit, rotor } = createHvacUnit(steelTexture);
    unit.position.set(hx, roofDeckY + 0.09, -1.7);
    group.add(unit);
    hvacRotors.push(rotor);
  });

  enableShadows(group, shadowsEnabled, true);
  return { group, hvacRotors, signMaterial };
}

export function createServiceVanGroup(params: {
  liveryTexture: THREE.CanvasTexture;
  steelTexture: THREE.CanvasTexture;
  shadowTexture: THREE.CanvasTexture;
  shadowsEnabled: boolean;
}): THREE.Group {
  const { liveryTexture, steelTexture, shadowTexture, shadowsEnabled } = params;
  const van = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fb,
    roughness: 0.28,
    metalness: 0.18,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });
  const liveryMat = new THREE.MeshStandardMaterial({
    map: liveryTexture,
    roughness: 0.36,
    metalness: 0.14,
  });
  const navyMat = new THREE.MeshStandardMaterial({
    color: 0x123b78,
    roughness: 0.42,
    metalness: 0.3,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.85,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcfd7e3,
    map: steelTexture,
    roughness: 0.28,
    metalness: 0.82,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b2f4d,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 0.9,
  });
  const emeraldTankMat = new THREE.MeshStandardMaterial({
    color: 0x059669,
    roughness: 0.34,
    metalness: 0.45,
  });

  // Ground contact shadow
  van.add(createContactShadowDisc(shadowTexture, 2.75, 1.38, 0.75));

  // Side silhouette extruded cleanly along Z then centered
  const shape = new THREE.Shape();
  shape.moveTo(-2.15, 0.36);
  shape.lineTo(2.15, 0.36);
  shape.lineTo(2.22, 0.95);
  shape.lineTo(1.65, 1.32);
  shape.lineTo(1.18, 1.98);
  shape.lineTo(-2.05, 1.98);
  shape.lineTo(-2.15, 1.85);
  shape.closePath();

  const chassisGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  chassisGeo.translate(0, 0, -0.86);
  const chassis = new THREE.Mesh(chassisGeo, bodyMat);
  van.add(chassis);

  // Corporate lower bumpers & trim
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 1.84), navyMat);
  frontBumper.position.set(2.22, 0.4, 0);
  van.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 1.84), navyMat);
  rearBumper.position.set(-2.18, 0.4, 0);
  van.add(rearBumper);

  // Side livery panels
  const leftPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 1.25), liveryMat);
  leftPanel.position.set(-0.48, 1.18, 0.935);
  van.add(leftPanel);

  const rightPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 1.25), liveryMat);
  rightPanel.position.set(-0.48, 1.18, -0.935);
  rightPanel.rotation.y = Math.PI;
  van.add(rightPanel);

  // Angled cab windshield & side cab windows positioned cleanly proud of beveled chassis
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 1.54), glassMat);
  windshield.position.set(1.48, 1.66, 0);
  windshield.rotation.z = 0.61;
  van.add(windshield);

  [-0.935, 0.935].forEach((wz) => {
    const cabWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.52), glassMat);
    cabWindow.position.set(1.18, 1.52, wz);
    cabWindow.rotation.y = wz < 0 ? Math.PI : 0;
    van.add(cabWindow);
  });

  // Dark front grille & side wing mirrors
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 1.05), rubberMat);
  grille.position.set(2.26, 0.72, 0);
  van.add(grille);

  [-0.98, 0.98].forEach((mz) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), navyMat);
    mirror.position.set(1.48, 1.38, mz);
    van.add(mirror);
  });

  // Roof rack + cylindrical pressurized treatment sprayer tank (LatheGeometry)
  const rack = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 1.38), navyMat);
  rack.position.set(-0.55, 2.08, 0);
  van.add(rack);

  const tankProfile = [
    new THREE.Vector2(0.01, -0.85),
    new THREE.Vector2(0.24, -0.78),
    new THREE.Vector2(0.26, -0.62),
    new THREE.Vector2(0.26, 0.62),
    new THREE.Vector2(0.24, 0.78),
    new THREE.Vector2(0.01, 0.85),
  ];
  const tankGeo = new THREE.LatheGeometry(tankProfile, 18);
  tankGeo.rotateZ(Math.PI / 2);
  const sprayerTank = new THREE.Mesh(tankGeo, emeraldTankMat);
  sprayerTank.position.set(-0.65, 2.34, 0.32);
  van.add(sprayerTank);

  // Headlights & Taillights
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: 0xffe4a0,
    emissiveIntensity: 0.95,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc4545,
    emissive: 0xdc4545,
    emissiveIntensity: 0.8,
  });

  [-0.64, 0.64].forEach((wz) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.3), headMat);
    hl.position.set(2.23, 0.74, wz);
    van.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.24), tailMat);
    tl.position.set(-2.2, 0.78, wz);
    van.add(tl);
  });

  // 4 Multi-part Wheel Assemblies (grounded y = 0)
  const tireGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.26, 20);
  tireGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.28, 16);
  hubGeo.rotateX(Math.PI / 2);

  const wheelPositions: Array<[number, number]> = [
    [1.36, 0.86],
    [1.36, -0.86],
    [-1.34, 0.86],
    [-1.34, -0.86],
  ];

  for (const [wx, wz] of wheelPositions) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(wx, 0.38, wz);
    wheelGroup.add(new THREE.Mesh(tireGeo, rubberMat));
    wheelGroup.add(new THREE.Mesh(hubGeo, rimMat));
    van.add(wheelGroup);
  }

  enableShadows(van, shadowsEnabled, true);
  return van;
}

export function createMonitoringGridGroup(params: {
  coords: PerimeterStationCoord[];
  shadowTexture: THREE.CanvasTexture;
  shadowsEnabled: boolean;
}): MonitoringGridResult {
  const { coords, shadowTexture, shadowsEnabled } = params;
  const group = new THREE.Group();
  const collarMaterials: THREE.MeshStandardMaterial[] = [];
  const ledMaterials: THREE.MeshStandardMaterial[] = [];

  const padMat = new THREE.MeshStandardMaterial({
    color: 0x7e8a9c,
    roughness: 0.9,
    metalness: 0.05,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1b273b,
    roughness: 0.45,
    metalness: 0.25,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0x2a3b57,
    roughness: 0.38,
    metalness: 0.32,
  });

  for (const c of coords) {
    const station = new THREE.Group();
    station.position.set(c.x, 0, c.z);
    station.rotation.y = c.rotY;

    station.add(createContactShadowDisc(shadowTexture, 0.48, 0.42, 0.48));

    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.46), padMat);
    pad.position.y = 0.03;
    station.add(pad);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.34), bodyMat);
    box.position.y = 0.18;
    station.add(box);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.38), lidMat);
    lid.position.y = 0.32;
    station.add(lid);

    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x059669,
      roughness: 0.35,
      metalness: 0.2,
      emissive: 0x059669,
      emissiveIntensity: 0.25,
    });
    collarMaterials.push(collarMat);

    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.36), collarMat);
    collar.position.y = 0.26;
    station.add(collar);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x34d399,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    ledMaterials.push(ledMat);

    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10), ledMat);
    led.position.set(0, 0.36, 0.11);
    station.add(led);

    group.add(station);
  }

  enableShadows(group, shadowsEnabled, true);
  return { group, collarMaterials, ledMaterials };
}

export function createInstancedSiteProps(params: {
  bollardCoords: Array<[number, number]>;
  treePlacements: CourtyardTreePlacement[];
  shadowsEnabled: boolean;
}): THREE.Group {
  const { bollardCoords, treePlacements, shadowsEnabled } = params;
  const propsGroup = new THREE.Group();

  // 1. Instanced Perimeter Safety Bollards (>20 items)
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.12, 0.92, 12);
  const bollardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.45,
  });
  const bollardInstanced = new THREE.InstancedMesh(
    bollardGeo,
    bollardMat,
    bollardCoords.length
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  bollardCoords.forEach(([bx, bz], idx) => {
    dummy.position.set(bx, 0.46, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardInstanced.setMatrixAt(idx, dummy.matrix);
    color.setHex(idx % 3 === 0 ? 0xf59e0b : 0x123b78);
    bollardInstanced.setColorAt(idx, color);
  });
  bollardInstanced.instanceMatrix.needsUpdate = true;
  if (bollardInstanced.instanceColor) bollardInstanced.instanceColor.needsUpdate = true;
  bollardInstanced.computeBoundingSphere();
  bollardInstanced.castShadow = shadowsEnabled;
  bollardInstanced.receiveShadow = true;
  propsGroup.add(bollardInstanced);

  // 2. Instanced Courtyard Trees (trunks + lower/upper foliage crowns with scale & tint variation)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.45, 10);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4636, roughness: 0.9 });
  const crownGeo = new THREE.IcosahedronGeometry(1.15, 1);
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.04,
  });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePlacements.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePlacements.length);

  treePlacements.forEach((t, idx) => {
    dummy.position.set(t.x, 0.72 * t.scale, t.z);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.rotation.y = idx * 0.7;
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(t.x, 2.05 * t.scale, t.z);
    dummy.scale.set(t.scale * 1.08, t.scale * 1.18, t.scale * 1.08);
    dummy.updateMatrix();
    crowns.setMatrixAt(idx, dummy.matrix);

    color.setHex(t.tintHex);
    crowns.setColorAt(idx, color);
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  trunks.castShadow = shadowsEnabled;
  crowns.castShadow = shadowsEnabled;
  crowns.receiveShadow = true;

  propsGroup.add(trunks);
  propsGroup.add(crowns);

  return propsGroup;
}
