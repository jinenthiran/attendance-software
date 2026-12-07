import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Eye, MapPin, RotateCcw, ShieldCheck } from 'lucide-react';
import { CustomerLocation } from '../types/attendance';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  computeSiteMetrics,
  dampTuple3,
  detectSoftwareRendererName,
  generateBollardCoords,
  generatePerimeterStationCoords,
  generateTreeCoords,
  getCameraPreset,
  Vec3Tuple,
} from '../three/sceneMath';
import {
  createAsphaltMaterialMaps,
  createBrushedSteelTexture,
  createContactShadowTexture,
  createSignageTexture,
  createVanLiveryTexture,
} from '../three/proceduralTextures';
import {
  createFacilityBuildingGroup,
  createInstancedSiteProps,
  createMonitoringGridGroup,
  createServiceVanGroup,
} from '../three/models';

interface Site3DSceneViewProps {
  customers: CustomerLocation[];
}

function probeSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      probeCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) ||
      probeCanvas.getContext('webgl');
    if (!gl) {
      return { supported: false, isSoftwareGl: false };
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    let rendererStr = '';
    if (debugInfo) {
      rendererStr = String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
    }
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    return {
      supported: true,
      isSoftwareGl: detectSoftwareRendererName(rendererStr),
    };
  } catch {
    return { supported: false, isSoftwareGl: false };
  }
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const key of Object.keys(mat)) {
          const val = (mat as unknown as Record<string, unknown>)[key];
          if (val instanceof THREE.Texture) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export const Site3DSceneView: React.FC<Site3DSceneViewProps> = ({ customers }) => {
  const activeCustomers = useMemo(() => {
    const active = customers.filter((c) => c.status === 'Active');
    return active.length > 0 ? active : customers;
  }, [customers]);

  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    () => activeCustomers[0]?.id ?? ''
  );
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [highlightStations, setHighlightStations] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);

  const selectedCustomer = useMemo(
    () =>
      activeCustomers.find((c) => c.id === selectedLocationId) ?? activeCustomers[0] ?? null,
    [activeCustomers, selectedLocationId]
  );

  const metrics = useMemo(() => computeSiteMetrics(selectedCustomer), [selectedCustomer]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const transitionGoalRef = useRef<{ position: Vec3Tuple; target: Vec3Tuple } | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const siteLayerRef = useRef<THREE.Group | null>(null);
  const hvacRotorsRef = useRef<THREE.Group[]>([]);
  const stationMaterialsRef = useRef<{
    collars: THREE.MeshStandardMaterial[];
    leds: THREE.MeshStandardMaterial[];
  }>({ collars: [], leds: [] });
  const highlightRef = useRef<boolean>(highlightStations);

  // Sync highlight ref & update station materials without rebuilding scene
  useEffect(() => {
    highlightRef.current = highlightStations;
    const { collars, leds } = stationMaterialsRef.current;
    collars.forEach((mat) => {
      mat.color.setHex(highlightStations ? 0xf59e0b : 0x059669);
      mat.emissive.setHex(highlightStations ? 0xf59e0b : 0x059669);
      mat.emissiveIntensity = highlightStations ? 0.68 : 0.22;
    });
    leds.forEach((mat) => {
      mat.color.setHex(highlightStations ? 0xfbbf24 : 0x34d399);
      mat.emissive.setHex(highlightStations ? 0xfbbf24 : 0x34d399);
      mat.emissiveIntensity = highlightStations ? 1.15 : 0.7;
    });
    requestRenderRef.current?.();
  }, [highlightStations]);

  // Keyboard shortcut 'H' to toggle dock collapse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Main WebGLRenderer + static environment + loop setup
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const probe = probeSoftwareWebGL();
    if (!probe.supported) {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = probe.isSoftwareGl;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'block w-full h-full outline-none';
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D customer facility scene');

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const horizonColor = 0x192b48;
    scene.background = new THREE.Color(horizonColor);
    scene.fog = new THREE.FogExp2(horizonColor, 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.25, 220);
    const initialPreset = getCameraPreset('overview');
    camera.position.set(...initialPreset.position);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPreset.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minDistance = 7;
    controls.maxDistance = 54;
    controls.update();
    controlsRef.current = controls;

    // Cancel camera preset animation immediately when user interacts
    const onControlStart = () => {
      transitionGoalRef.current = null;
    };
    controls.addEventListener('start', onControlStart);

    // 3-point balanced outdoor corporate studio lighting
    const hemiLight = new THREE.HemisphereLight(0xdceaff, 0x283449, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff2dc, 2.35);
    sunLight.position.set(18, 26, 16);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 85;
      sunLight.shadow.camera.left = -26;
      sunLight.shadow.camera.right = 26;
      sunLight.shadow.camera.top = 26;
      sunLight.shadow.camera.bottom = -26;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x88b4ff, 0.55);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    // Wide seamless asphalt apron + outer grass/horizon skirt
    const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const groundMaps = createAsphaltMaterialMaps(maxAniso);

    const skirtGeo = new THREE.PlaneGeometry(240, 240);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x1d2d45,
      roughness: 0.96,
      metalness: 0.02,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.position.y = -0.02;
    skirtMesh.receiveShadow = !isSoftwareGl;
    scene.add(skirtMesh);

    const apronGeo = new THREE.PlaneGeometry(46, 36);
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = new THREE.MeshStandardMaterial({
      map: groundMaps.map,
      roughnessMap: groundMaps.roughnessMap,
      bumpMap: groundMaps.bumpMap,
      bumpScale: 0.025,
      roughness: 0.86,
      metalness: 0.06,
    });
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.position.y = 0;
    apronMesh.receiveShadow = !isSoftwareGl;
    scene.add(apronMesh);

    // Dedicated dynamic site group swapped whenever customer location changes
    const siteLayer = new THREE.Group();
    scene.add(siteLayer);
    siteLayerRef.current = siteLayer;

    // Static textures shared cleanly across site rebuilds
    const steelTex = createBrushedSteelTexture(maxAniso);
    const liveryTex = createVanLiveryTexture(maxAniso);
    const shadowTex = createContactShadowTexture();

    // Service Van stationed in driveway apron
    const vanGroup = createServiceVanGroup({
      liveryTexture: liveryTex,
      steelTexture: steelTex,
      shadowTexture: shadowTex,
      shadowsEnabled: !isSoftwareGl,
    });
    vanGroup.position.set(6.8, 0, 7.8);
    vanGroup.rotation.y = -0.42;
    scene.add(vanGroup);

    // Compound courtyard trees & safety bollards
    const propsGroup = createInstancedSiteProps({
      bollardCoords: generateBollardCoords(16.5, 13.0),
      treePlacements: generateTreeCoords(),
      shadowsEnabled: !isSoftwareGl,
    });
    scene.add(propsGroup);

    // ResizeObserver for crisp layout sync
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 1);
      const h = Math.max(entry.contentRect.height, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRenderRef.current?.();
    });
    resizeObserver.observe(container);

    // Coalesced render / animation loop
    let rafId = 0;
    let swTimer: number | null = null;
    let disposed = false;
    let lastTime = performance.now();
    let scratchPos: Vec3Tuple = [camera.position.x, camera.position.y, camera.position.z];
    let scratchTarget: Vec3Tuple = [controls.target.x, controls.target.y, controls.target.z];

    const renderStep = (now: number) => {
      if (disposed) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Spin rooftop HVAC rotors subtly
      for (const rotor of hvacRotorsRef.current) {
        rotor.rotation.y += dt * 3.4;
      }

      // Smooth damped camera preset transition
      if (transitionGoalRef.current) {
        const goal = transitionGoalRef.current;
        scratchPos = dampTuple3(
          [camera.position.x, camera.position.y, camera.position.z],
          goal.position,
          5.5,
          dt
        );
        scratchTarget = dampTuple3(
          [controls.target.x, controls.target.y, controls.target.z],
          goal.target,
          5.5,
          dt
        );
        camera.position.set(...scratchPos);
        controls.target.set(...scratchTarget);

        const distPos = Math.hypot(
          scratchPos[0] - goal.position[0],
          scratchPos[1] - goal.position[1],
          scratchPos[2] - goal.position[2]
        );
        if (distPos < 0.04) {
          camera.position.set(...goal.position);
          controls.target.set(...goal.target);
          transitionGoalRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        swTimer = window.setTimeout(() => {
          if (!disposed) {
            rafId = window.requestAnimationFrame(renderStep);
          }
        }, 55);
      } else {
        rafId = window.requestAnimationFrame(renderStep);
      }
    };

    requestRenderRef.current = () => {
      if (!disposed) {
        renderer.render(scene, camera);
      }
    };

    rafId = window.requestAnimationFrame(renderStep);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (swTimer !== null) window.clearTimeout(swTimer);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      groundMaps.dispose();
      steelTex.dispose();
      liveryTex.dispose();
      shadowTex.dispose();
      disposeObject3D(scene);
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      siteLayerRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      requestRenderRef.current = null;
    };
  }, []);

  // Rebuild dynamic customer facility & monitoring grid when selected location changes
  useEffect(() => {
    const siteLayer = siteLayerRef.current;
    if (!siteLayer) return;

    disposeObject3D(siteLayer);
    siteLayer.clear();
    hvacRotorsRef.current = [];
    stationMaterialsRef.current = { collars: [], leds: [] };

    const probe = probeSoftwareWebGL();
    const shadowsEnabled = !probe.isSoftwareGl;
    const maxAniso = probe.isSoftwareGl ? 1 : 4;

    const steelTex = createBrushedSteelTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    const signTex = createSignageTexture(
      selectedCustomer?.customerName ?? 'SHARP CUSTOMER FACILITY',
      selectedCustomer?.locationName ?? 'Primary Service Campus',
      maxAniso
    );

    const facility = createFacilityBuildingGroup({
      metrics,
      steelTexture: steelTex,
      signTexture: signTex,
      shadowTexture: shadowTex,
      shadowsEnabled,
    });
    facility.group.position.set(-1.4, 0, -2.2);
    siteLayer.add(facility.group);
    hvacRotorsRef.current = facility.hvacRotors;

    const stationCoords = generatePerimeterStationCoords(
      metrics.stationCount,
      metrics.buildingWidth / 2,
      metrics.buildingDepth / 2
    );
    const monitoringGrid = createMonitoringGridGroup({
      coords: stationCoords,
      shadowTexture: shadowTex,
      shadowsEnabled,
    });
    monitoringGrid.group.position.set(-1.4, 0, -2.2);
    siteLayer.add(monitoringGrid.group);

    stationMaterialsRef.current = {
      collars: monitoringGrid.collarMaterials,
      leds: monitoringGrid.ledMaterials,
    };

    // Apply current highlight mode cleanly
    const isHighlighted = highlightRef.current;
    monitoringGrid.collarMaterials.forEach((mat) => {
      mat.color.setHex(isHighlighted ? 0xf59e0b : 0x059669);
      mat.emissive.setHex(isHighlighted ? 0xf59e0b : 0x059669);
      mat.emissiveIntensity = isHighlighted ? 0.68 : 0.22;
    });
    monitoringGrid.ledMaterials.forEach((mat) => {
      mat.color.setHex(isHighlighted ? 0xfbbf24 : 0x34d399);
      mat.emissive.setHex(isHighlighted ? 0xfbbf24 : 0x34d399);
      mat.emissiveIntensity = isHighlighted ? 1.15 : 0.7;
    });

    requestRenderRef.current?.();
  }, [selectedCustomer, metrics]);

  const handleSelectPreset = (presetId: CameraPresetId) => {
    setActivePreset(presetId);
    const spec = getCameraPreset(presetId);
    transitionGoalRef.current = {
      position: spec.position,
      target: spec.target,
    };
  };

  if (webglUnavailable) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 text-center space-y-2">
          <h2 className="text-lg font-bold text-[#071426] dark:text-white">
            3D WebGL View Unavailable
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2]">
            Your browser environment does not support WebGL rendering for the interactive 3D customer facility scene.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[calc(100vh-65px)] min-h-[540px] bg-[#192B48] overflow-hidden select-none">
      {/* Dedicated Three.js Canvas Mount (kept separate from React UI controls) */}
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Top-Left Compact Site Placard (solid rgba, zero backdrop-filter) */}
      <div className="absolute top-3 left-3 right-3 sm:right-auto sm:top-4 sm:left-4 z-10 sm:max-w-md bg-[#101D35]/94 border border-white/15 rounded-xl px-4 py-3 text-white shadow-lg pointer-events-auto">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#34D399]">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          <span>3D Site &amp; Pest Monitoring Twin</span>
        </div>
        <h2 className="text-sm sm:text-base font-bold text-white mt-0.5 truncate">
          {selectedCustomer?.customerName ?? 'Customer Facility'} —{' '}
          {selectedCustomer?.locationName ?? 'Primary Site'}
        </h2>
        <p className="text-xs text-[#C7CDD6] mt-0.5 line-clamp-2">
          {selectedCustomer?.fullAddress ?? 'Select a customer location below to inspect the facility model.'}
        </p>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2 pt-2 border-t border-white/10 text-[11px] font-mono text-[#C7CDD6] whitespace-nowrap">
          <span>{metrics.bayCount} Bays</span>
          <span>·</span>
          <span>{metrics.stationCount} Stations</span>
          <span>·</span>
          <span>Drag to Orbit · Scroll to Zoom</span>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (solid rgba, <=15% height, zero backdrop-filter) */}
      <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] max-w-[960px] pointer-events-auto">
        {dockCollapsed ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setDockCollapsed(false)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#101D35]/95 border border-white/20 text-xs font-semibold text-white shadow-lg hover:bg-[#123B78]"
            >
              <ChevronUp className="w-4 h-4 text-[#34D399]" />
              <span>Show 3D Site Controls (H)</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#101D35]/95 border border-white/18 rounded-xl px-3.5 py-2.5 shadow-xl text-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Site Selector */}
            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="site3d-customer-select" className="text-[11px] font-semibold text-[#C7CDD6] whitespace-nowrap">
                Site:
              </label>
              <select
                id="site3d-customer-select"
                value={selectedCustomer?.id ?? ''}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                className="min-w-0 w-full sm:w-auto sm:max-w-[195px] px-2.5 py-1.5 text-xs font-medium bg-[#182947] text-white border border-white/20 rounded-lg focus:outline-none focus:border-[#34D399]"
              >
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerName} — {c.locationName}
                  </option>
                ))}
              </select>
            </div>

            {/* Camera Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              {CAMERA_PRESETS.map((preset) => {
                const active = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#059669] text-white'
                        : 'bg-white/8 text-[#C7CDD6] hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Station Highlight, Reset & Collapse */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setHighlightStations((v) => !v)}
                aria-pressed={highlightStations}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  highlightStations
                    ? 'bg-[#F59E0B]/20 border-[#F59E0B]/60 text-[#FCD34D]'
                    : 'bg-white/5 border-white/15 text-[#C7CDD6] hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Stations</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectPreset('overview')}
                title="Reset camera to overview"
                aria-label="Reset camera view"
                className="p-1.5 rounded-lg bg-white/8 text-[#C7CDD6] hover:text-white hover:bg-white/15"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setDockCollapsed(true)}
                title="Collapse dock (H)"
                aria-label="Collapse 3D controls"
                className="p-1.5 rounded-lg bg-white/8 text-[#C7CDD6] hover:text-white hover:bg-white/15"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
