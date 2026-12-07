import * as THREE from 'three';

export interface ProceduralGroundMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for procedural texture generation.');
  }
  return [canvas, ctx];
}

export function createAsphaltMaterialMaps(maxAnisotropy: number): ProceduralGroundMaps {
  const size = 512;
  const [albedoCanvas, aCtx] = makeCanvas(size, size);
  const [roughCanvas, rCtx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#313B4C';
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#C8C8C8';
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle concrete joint grid lines
  aCtx.strokeStyle = 'rgba(20, 28, 42, 0.55)';
  aCtx.lineWidth = 3;
  bCtx.strokeStyle = '#505050';
  bCtx.lineWidth = 3;

  for (let g = 0; g <= size; g += 128) {
    aCtx.beginPath();
    aCtx.moveTo(g, 0);
    aCtx.lineTo(g, size);
    aCtx.stroke();
    aCtx.beginPath();
    aCtx.moveTo(0, g);
    aCtx.lineTo(size, g);
    aCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(g, 0);
    bCtx.lineTo(g, size);
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(0, g);
    bCtx.lineTo(size, g);
    bCtx.stroke();
  }

  // Deterministic mineral speckle for tactile asphalt realism
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(nextRand() * size);
    const y = Math.floor(nextRand() * size);
    const bright = nextRand() > 0.5;
    aCtx.fillStyle = bright ? 'rgba(90, 104, 128, 0.16)' : 'rgba(18, 24, 34, 0.22)';
    aCtx.fillRect(x, y, 2, 2);

    const rVal = Math.floor(175 + nextRand() * 65);
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(x, y, 2, 2);

    const bVal = bright ? 152 : 108;
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  const configureTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.anisotropy = Math.max(1, maxAnisotropy);
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  const map = configureTex(albedoCanvas, true);
  const roughnessMap = configureTex(roughCanvas, false);
  const bumpMap = configureTex(bumpCanvas, false);

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

export function createBrushedSteelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#B8C2CF');
  grad.addColorStop(0.5, '#D2DAE4');
  grad.addColorStop(1, '#9BA7B8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const alpha = 0.04 + ((y * 17) % 10) * 0.008;
    ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(20,32,52,${alpha})`;
    ctx.fillRect(0, y, 256, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createSignageTexture(
  customerName: string,
  locationName: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 256);

  // Dark corporate navy board
  ctx.fillStyle = '#101D35';
  ctx.fillRect(0, 0, 1024, 256);

  // Emerald left accent bar
  ctx.fillStyle = '#059669';
  ctx.fillRect(0, 0, 26, 256);

  // Royal blue top hairline
  ctx.fillStyle = '#123B78';
  ctx.fillRect(26, 0, 998, 16);

  // Inner crisp frame
  ctx.strokeStyle = 'rgba(199, 205, 214, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 996, 228);

  // Company tag
  ctx.fillStyle = '#34D399';
  ctx.font = 'bold 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('SHARP PEST CONTROL SERVICES · MONITORED FACILITY', 58, 66);

  // Customer name (clamped cleanly)
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 54px "Plus Jakarta Sans", Arial, sans-serif';
  const cleanCust = (customerName || 'CUSTOMER FACILITY').toUpperCase().slice(0, 28);
  ctx.fillText(cleanCust, 58, 140);

  // Branch location
  ctx.fillStyle = '#C7CDD6';
  ctx.font = '600 34px "Plus Jakarta Sans", Arial, sans-serif';
  const cleanLoc = (locationName || 'MAIN CAMPUS').slice(0, 38);
  ctx.fillText(`Branch: ${cleanLoc}`, 58, 198);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createVanLiveryTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#F5F7FB';
  ctx.fillRect(0, 0, 512, 256);

  // Lower corporate blue band
  ctx.fillStyle = '#123B78';
  ctx.fillRect(0, 174, 512, 82);

  // Emerald swoosh accent
  ctx.fillStyle = '#059669';
  ctx.fillRect(0, 160, 512, 16);

  // Title text
  ctx.fillStyle = '#123B78';
  ctx.font = 'bold 42px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('SHARP', 36, 94);

  ctx.fillStyle = '#059669';
  ctx.font = 'bold 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('PEST CONTROL', 36, 128);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText('SERVICE FLEET · UNIT 04', 36, 220);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(8, 14, 28, 0.54)');
  grad.addColorStop(0.55, 'rgba(8, 14, 28, 0.24)');
  grad.addColorStop(1, 'rgba(8, 14, 28, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
