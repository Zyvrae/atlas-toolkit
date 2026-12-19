"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import {
  Bloom,
  ChromaticAberration,
  DepthOfField,
  EffectComposer,
} from "@react-three/postprocessing";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const MODEL_PATH = "/models/spine.glb";
const START_ANGLE = Math.PI / 4; // three-quarter angle so S-curve shows at rest
const BASE_DEPTH_TILT = -0.14; // top leans slightly away in depth

interface SpineSceneProps {
  isVisible: boolean;
  reducedMotion: boolean;
  isMobile: boolean;
  scrollProgressRef: React.MutableRefObject<number>;
  scrollVelocityRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

interface PaletteColors {
  violet: string;
  ink: string;
  dawnBlush: string;
  dawnPink: string;
  dawnRose: string;
  dawnMauve: string;
  dawnViolet: string;
  aurora: string;
  verified: string;
  lavender: string;
}

interface VertebraRecord {
  mesh: THREE.Mesh;
  basePosY: number;
  baseRotZ: number;
  heightPhase: number;
  posAmp: number;
  separationWeight: number;
  vertHeight: number;
}

function readThemeColors(): PaletteColors {
  const styles = getComputedStyle(document.documentElement);
  return {
    violet: styles.getPropertyValue("--violet").trim(),
    ink: styles.getPropertyValue("--ink").trim(),
    dawnBlush: styles.getPropertyValue("--dawn-blush").trim(),
    dawnPink: styles.getPropertyValue("--dawn-pink").trim(),
    dawnRose: styles.getPropertyValue("--dawn-rose").trim(),
    dawnMauve: styles.getPropertyValue("--dawn-mauve").trim(),
    dawnViolet: styles.getPropertyValue("--dawn-violet").trim(),
    aurora: styles.getPropertyValue("--aurora").trim(),
    verified: styles.getPropertyValue("--verified").trim(),
    lavender: styles.getPropertyValue("--lavender").trim(),
  };
}

// Tileable periodic value noise for organic porous bone normal map (no downloads)
function periodicHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = periodicHash(ix, iy, period, seed);
  const b = periodicHash(ix + 1, iy, period, seed);
  const c = periodicHash(ix, iy + 1, period, seed);
  const d = periodicHash(ix + 1, iy + 1, period, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function createOrganicNormalMap(size = 512): THREE.DataTexture {
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Multi-octave organic noise: broad bone ripples + fine porous pits
      const n1 = tileableValueNoise(u, v, 8, 1.3) * 0.42;
      const n2 = tileableValueNoise(u, v, 16, 4.7) * 0.28;
      const n3 = tileableValueNoise(u, v, 32, 9.1) * 0.18;
      const n4 = tileableValueNoise(u, v, 64, 15.8) * 0.12;
      heightField[y * size + x] = n1 + n2 + n3 + n4;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dY = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const dZ = 1.0;
      const invLen = 1 / Math.sqrt(dX * dX + dY * dY + dZ * dZ);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dZ * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(15, 15);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Smooth deterministic 1D pseudo-noise for handheld drift & velocity shake
function smoothNoise(t: number, seed: number): number {
  return (
    Math.sin(t * 1.13 + seed) * 0.5 +
    Math.sin(t * 2.37 + seed * 1.7) * 0.3 +
    Math.sin(t * 4.19 + seed * 2.9) * 0.2
  );
}

const DAWN_BG_VERTEX = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

// Exact piecewise sRGB <-> Linear match to CSS body background-attachment: fixed
const DAWN_BG_FRAGMENT = /* glsl */ `
  uniform vec2 uResolution;
  uniform vec4 uCanvasRect; // x=left, y=top, z=width, w=height (CSS px)
  uniform vec2 uViewport;   // x=innerWidth, y=innerHeight (CSS px)
  uniform vec3 uBlush;
  uniform vec3 uPink;
  uniform vec3 uRose;
  uniform vec3 uMauve;
  uniform vec3 uViolet;

  vec3 linearToSrgb(vec3 c) {
    vec3 safe = max(c, vec3(0.0));
    return mix(safe * 12.92, 1.055 * pow(safe, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), safe));
  }

  vec3 srgbToLinear(vec3 c) {
    vec3 safe = max(c, vec3(0.0));
    return mix(safe / 12.92, pow((safe + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), safe));
  }

  void main() {
    vec2 canvasUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    // Map fragment into exact full-viewport CSS coordinates (top=0, bottom=1)
    float screenX = (uCanvasRect.x + canvasUv.x * uCanvasRect.z) / max(uViewport.x, 1.0);
    float screenY = (uCanvasRect.y + (1.0 - canvasUv.y) * uCanvasRect.w) / max(uViewport.y, 1.0);

    vec3 sBlush = linearToSrgb(uBlush);
    vec3 sPink = linearToSrgb(uPink);
    vec3 sRose = linearToSrgb(uRose);
    vec3 sMauve = linearToSrgb(uMauve);
    vec3 sViolet = linearToSrgb(uViolet);

    vec3 col = sBlush;
    if (screenY < 0.22) {
      col = mix(sBlush, sPink, clamp(screenY / 0.22, 0.0, 1.0));
    } else if (screenY < 0.48) {
      col = mix(sPink, sRose, (screenY - 0.22) / (0.48 - 0.22));
    } else if (screenY < 0.74) {
      col = mix(sRose, sMauve, (screenY - 0.48) / (0.74 - 0.48));
    } else {
      col = mix(sMauve, sViolet, clamp((screenY - 0.74) / (1.0 - 0.74), 0.0, 1.0));
    }

    // CSS radial-gradient(65% 65% at 15% 85%, color-mix(in srgb, var(--dawn-violet) 40%, transparent) 0%, transparent 70%)
    vec2 d = vec2((screenX - 0.15) / 0.65, (screenY - 0.85) / 0.65);
    float dist = length(d);
    float glow = (1.0 - clamp(dist / 0.70, 0.0, 1.0)) * 0.40;
    col = mix(col, sViolet, glow);

    gl_FragColor = vec4(srgbToLinear(col), 1.0);
  }
`;

function DawnBackdrop({ colors }: { colors: PaletteColors }) {
  const { gl, size } = useThree();

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: DAWN_BG_VERTEX,
      fragmentShader: DAWN_BG_FRAGMENT,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      uniforms: {
        uResolution: {
          value: new THREE.Vector2(
            size.width * gl.getPixelRatio(),
            size.height * gl.getPixelRatio()
          ),
        },
        uCanvasRect: { value: new THREE.Vector4(0, 0, size.width, size.height) },
        uViewport: { value: new THREE.Vector2(size.width, size.height) },
        uBlush: { value: new THREE.Color(colors.dawnBlush) },
        uPink: { value: new THREE.Color(colors.dawnPink) },
        uRose: { value: new THREE.Color(colors.dawnRose) },
        uMauve: { value: new THREE.Color(colors.dawnMauve) },
        uViolet: { value: new THREE.Color(colors.dawnViolet) },
      },
    });
  }, [colors, gl, size.width, size.height]);

  useFrame(() => {
    const pr = gl.getPixelRatio();
    const rect = gl.domElement.getBoundingClientRect();
    material.uniforms.uResolution.value.set(size.width * pr, size.height * pr);
    material.uniforms.uCanvasRect.value.set(rect.left, rect.top, rect.width, rect.height);
    material.uniforms.uViewport.value.set(window.innerWidth, window.innerHeight);
  });

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <mesh renderOrder={-100} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

function SpineModel({
  colors,
  reducedMotion,
  isMobile,
  scrollProgressRef,
  scrollVelocityRef,
  pointerRef,
  focusTargetRef,
  caOffset,
}: {
  colors: PaletteColors;
  reducedMotion: boolean;
  isMobile: boolean;
  scrollProgressRef: React.MutableRefObject<number>;
  scrollVelocityRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  focusTargetRef: React.MutableRefObject<THREE.Vector3>;
  caOffset: THREE.Vector2;
}) {
  const gltf = useGLTF(MODEL_PATH);
  const { camera, size } = useThree();
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const tempVecRef = useRef(new THREE.Vector3());
  const camXRef = useRef(0);
  const rollRef = useRef(0);
  const sepRef = useRef(0);
  const sepVelRef = useRef(0);
  const smoothAberrationRef = useRef(0);

  const normalMap = useMemo(() => createOrganicNormalMap(512), []);

  const sharedMaterial = useMemo(() => {
    // Dark oil-slick chrome: --ink blended 35% toward --violet
    const chromeColor = new THREE.Color(colors.ink).lerp(
      new THREE.Color(colors.violet),
      0.35
    );
    return new THREE.MeshPhysicalMaterial({
      color: chromeColor,
      metalness: 1,
      roughness: 0.38,
      iridescence: 1,
      iridescenceIOR: 1.8,
      iridescenceThicknessRange: [250, 900],
      clearcoat: 1,
      clearcoatRoughness: 0.15,
      envMapIntensity: 1.5,
      normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
  }, [colors.ink, colors.violet, normalMap]);

  useEffect(() => {
    return () => {
      sharedMaterial.dispose();
      normalMap.dispose();
    };
  }, [sharedMaterial, normalMap]);

  const { clonedScene, uprightRotation, targetScale, centerOffset, vertebrae } = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const records: VertebraRecord[] = [];

    const fullBox = new THREE.Box3().setFromObject(clone);
    const fullSize = new THREE.Vector3();
    const fullCenter = new THREE.Vector3();
    fullBox.getSize(fullSize);
    fullBox.getCenter(fullCenter);

    let rot: [number, number, number] = [0, 0, 0];
    let height = fullSize.y;
    let axisCenter = fullCenter.y;
    let axisKey: "x" | "y" | "z" = "y";
    if (fullSize.x >= fullSize.y && fullSize.x >= fullSize.z) {
      rot = [0, 0, Math.PI / 2];
      height = fullSize.x;
      axisCenter = fullCenter.x;
      axisKey = "x";
    } else if (fullSize.z >= fullSize.y && fullSize.z >= fullSize.x) {
      rot = [-Math.PI / 2, 0, 0];
      height = fullSize.z;
      axisCenter = fullCenter.z;
      axisKey = "z";
    }

    // Total spine height ~5.55 units so it always runs off top and bottom in close framing
    const scale = height > 0 ? 5.55 / height : 1;

    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;

        // Smooth normals once on load (preserves UVs)
        if (mesh.geometry && mesh.geometry.attributes.position) {
          const smoothed = mergeVertices(mesh.geometry);
          smoothed.computeVertexNormals();
          mesh.geometry = smoothed;
        }

        mesh.material = sharedMaterial;
        mesh.castShadow = false;
        mesh.receiveShadow = false;

        const mBox = new THREE.Box3().setFromObject(mesh);
        const mCenter = new THREE.Vector3();
        const mSize = new THREE.Vector3();
        mBox.getCenter(mCenter);
        mBox.getSize(mSize);

        const vertHeight = Math.max(mSize.x, mSize.y, mSize.z) || 1;
        const axisPos = mCenter[axisKey];
        const normFromMid = height > 0 ? (axisPos - axisCenter) / (height * 0.5) : 0;

        records.push({
          mesh,
          basePosY: mesh.position.y,
          baseRotZ: mesh.rotation.z,
          heightPhase: axisPos * 0.14,
          posAmp: vertHeight * 0.01,
          separationWeight: normFromMid,
          vertHeight,
        });
      }
    });

    // Compute exact centering offset once
    const wrapper = new THREE.Group();
    wrapper.rotation.set(rot[0], rot[1], rot[2]);
    wrapper.scale.setScalar(scale);
    wrapper.add(clone);
    wrapper.updateMatrixWorld(true);
    const transformedBox = new THREE.Box3().setFromObject(wrapper);
    const center = new THREE.Vector3();
    transformedBox.getCenter(center);
    wrapper.remove(clone);

    return {
      clonedScene: clone,
      uprightRotation: rot,
      targetScale: scale,
      centerOffset: [-center.x, -center.y, -center.z] as [number, number, number],
      vertebrae: records,
    };
  }, [gltf.scene, sharedMaterial]);

  useFrame((state, delta) => {
    const group = spinGroupRef.current;
    if (!group) return;

    const dt = Math.min(delta, 0.05);
    const baseZ = isMobile ? 3.55 : 2.35;
    const aspect = size.width / Math.max(1, size.height);
    const fovRad = THREE.MathUtils.degToRad(45);

    if (reducedMotion) {
      group.position.set(0, 0, 0);
      group.rotation.set(BASE_DEPTH_TILT, START_ANGLE, 0);
      const visW = 2 * baseZ * Math.tan(fovRad / 2) * aspect;
      const desiredShift = isMobile ? 0 : 0.08 * visW;
      camera.position.set(-desiredShift, 0.35, baseZ);
      camera.up.set(0, 1, 0);
      camera.lookAt(-desiredShift, 0.35, 0);
      focusTargetRef.current.set(0, 0.35, 0);
      caOffset.set(0, 0);
      return;
    }

    const t = state.clock.elapsedTime;
    const p = scrollProgressRef.current;
    const rawVel = Math.abs(scrollVelocityRef.current);
    // Clamp velocity: slow scrolls stay calm, fast scrolls peak at 1.0
    const velNorm = Math.min(Math.max((rawVel - 0.05) / 1.4, 0), 1.0);

    // 1.5 turns across scroll 0 -> 1
    group.rotation.y = START_ANGLE + p * Math.PI * 3;
    group.position.set(0, Math.sin(t * 0.7) * 0.035, 0);

    // Smooth mouse tilt (few degrees, damped) + base depth tilt (top leaning away)
    const damp = 1 - Math.exp(-dt * 5);
    const targetTiltX = BASE_DEPTH_TILT - pointerRef.current.y * 0.06;
    const targetTiltZ = -pointerRef.current.x * 0.04;
    group.rotation.x += (targetTiltX - group.rotation.x) * damp;
    group.rotation.z += (targetTiltZ - group.rotation.z) * damp;

    // Spring-damped vertebra separation on scroll velocity (stiffness 180, damping 14)
    const targetSep = velNorm;
    const springForce = (targetSep - sepRef.current) * 180;
    const dampingForce = sepVelRef.current * 14;
    sepVelRef.current += (springForce - dampingForce) * dt;
    sepRef.current += sepVelRef.current * dt;

    // Breathing wave + velocity separation along spine axis
    for (let i = 0; i < vertebrae.length; i++) {
      const v = vertebrae[i];
      const wave = Math.sin(v.heightPhase - t * 1.4);
      v.mesh.rotation.z = v.baseRotZ + wave * 0.035;
      // Up to ~6% of a vertebra's height at max velocity
      const sepOffset = v.separationWeight * sepRef.current * v.vertHeight * 0.06;
      v.mesh.position.y = v.basePosY + wave * v.posAmp + sepOffset;
    }

    // Update matrices so world positions reflect current frame transforms
    group.updateMatrixWorld(true);

    // Camera travels along spine keeping it overflowing top and bottom throughout scroll
    const yStart = isMobile ? 1.25 : 1.75;
    const yEnd = isMobile ? -1.25 : -1.75;
    const camY = yStart + (yEnd - yStart) * p;
    const camZ = baseZ * (1.0 + Math.sin(p * Math.PI * 2) * 0.1);

    // Find vertebra nearest the screen centre (minimum |worldPos.y - camY|)
    let bestDy = Infinity;
    const nearestCenter = new THREE.Vector3(0, camY, 0);
    const temp = tempVecRef.current;
    for (let i = 0; i < vertebrae.length; i++) {
      vertebrae[i].mesh.getWorldPosition(temp);
      const dy = Math.abs(temp.y - camY);
      if (dy < bestDy) {
        bestDy = dy;
        nearestCenter.copy(temp);
      }
    }

    // Keep spine centreline locked to 58% across on desktop, 50% on mobile
    const dist = Math.max(1.0, camZ - nearestCenter.z);
    const visibleWidth = 2 * dist * Math.tan(fovRad / 2) * aspect;
    const targetShiftX = isMobile ? 0 : 0.08 * visibleWidth;
    const desiredCamX = nearestCenter.x - targetShiftX;
    camXRef.current += (desiredCamX - camXRef.current) * (1 - Math.exp(-dt * 7));

    // Tiny continuous handheld drift (~0.5% of view, ~0.3 deg roll) + extra shake on fast scroll
    const driftAmpPos = visibleWidth * 0.005 + velNorm * 0.018;
    const driftX = smoothNoise(t * 0.8, 1.1) * driftAmpPos;
    const driftY = smoothNoise(t * 0.72, 4.3) * driftAmpPos;
    const driftRoll = smoothNoise(t * 0.6, 8.7) * 0.0052; // ~0.3 deg

    const targetRoll = pointerRef.current.x * 0.025 + driftRoll;
    rollRef.current += (targetRoll - rollRef.current) * damp;

    camera.position.set(camXRef.current + driftX, camY + driftY, camZ);
    camera.up.set(Math.sin(rollRef.current), Math.cos(rollRef.current), 0);
    camera.lookAt(camXRef.current + driftX * 0.5, camY + driftY * 0.5, nearestCenter.z);

    // Focus DepthOfField on the vertebra nearest the screen centre
    focusTargetRef.current.copy(nearestCenter);

    // Velocity-reactive ChromaticAberration: 0 at rest, up to 0.002 on fast scroll
    const targetCa = velNorm * 0.002;
    smoothAberrationRef.current += (targetCa - smoothAberrationRef.current) * (1 - Math.exp(-dt * 8));
    caOffset.set(smoothAberrationRef.current, smoothAberrationRef.current);
  });

  return (
    <group ref={spinGroupRef} rotation={[BASE_DEPTH_TILT, START_ANGLE, 0]}>
      <group position={centerOffset}>
        <primitive
          object={clonedScene}
          rotation={uprightRotation}
          scale={targetScale}
        />
      </group>
    </group>
  );
}

export default function SpineScene({
  isVisible,
  reducedMotion,
  isMobile,
  scrollProgressRef,
  scrollVelocityRef,
  pointerRef,
}: SpineSceneProps) {
  const colors = useMemo(() => readThemeColors(), []);
  const focusTargetRef = useRef(new THREE.Vector3(0, 0.35, 0));
  const caOffset = useMemo(() => new THREE.Vector2(0, 0), []);

  const envBgColor = useMemo(() => {
    // Dark base: --ink blended 30% with --violet
    return new THREE.Color(colors.ink).lerp(new THREE.Color(colors.violet), 0.3);
  }, [colors.ink, colors.violet]);

  return (
    <Canvas
      dpr={[1, 2]}
      frameloop={isVisible ? "always" : "never"}
      camera={{
        position: [0, isMobile ? 1.25 : 1.75, isMobile ? 3.55 : 2.35],
        fov: 45,
        near: 0.1,
        far: 100,
      }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
      }}
      className="h-full w-full"
    >
      <DawnBackdrop colors={colors} />

      {/* Oil-slick environment: mostly large soft coloured panels + one thin dim white glint strip */}
      <Environment resolution={256} frames={1}>
        <color attach="background" args={[envBgColor]} />
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#ffffff"
          position={[-5, 4, 3]}
          rotation={[Math.PI / 3.2, Math.PI / 4, 0]}
          scale={[12, 1.2, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.8}
          color={colors.dawnPink}
          position={[5.5, 3, -1]}
          rotation={[0, -Math.PI / 2.5, 0]}
          scale={[14, 14, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.6}
          color={colors.violet}
          position={[-5.5, 1, 2]}
          rotation={[0, Math.PI / 2.5, 0]}
          scale={[15, 15, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.5}
          color={colors.aurora}
          position={[4.5, -2, 4]}
          rotation={[0, -Math.PI / 1.35, 0]}
          scale={[13, 14, 1]}
        />
        {/* Half intensity for --verified so teal blends softly */}
        <Lightformer
          form="rect"
          intensity={1.2}
          color={colors.verified}
          position={[-4.5, -3.5, -3]}
          rotation={[0, Math.PI / 3.2, 0]}
          scale={[14, 13, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.4}
          color={colors.lavender}
          position={[0, -6.5, 1.5]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[16, 12, 1]}
        />
      </Environment>

      <ambientLight intensity={0.28} />
      <directionalLight position={[-3, 5, 4]} intensity={1.4} color="#ffffff" />
      <directionalLight position={[4, 1, -3]} intensity={1.1} color={colors.dawnPink} />
      <directionalLight position={[-4, -2, 2]} intensity={0.85} color={colors.aurora} />

      <SpineModel
        colors={colors}
        reducedMotion={reducedMotion}
        isMobile={isMobile}
        scrollProgressRef={scrollProgressRef}
        scrollVelocityRef={scrollVelocityRef}
        pointerRef={pointerRef}
        focusTargetRef={focusTargetRef}
        caOffset={caOffset}
      />

      {isMobile ? (
        <EffectComposer multisampling={0}>
          <Bloom
            mipmapBlur
            luminanceThreshold={0.9}
            intensity={0.35}
            resolutionScale={0.5}
          />
        </EffectComposer>
      ) : (
        <EffectComposer multisampling={4}>
          <DepthOfField
            target={focusTargetRef.current}
            focalLength={0.04}
            worldFocusRange={1.6}
            bokehScale={1.2}
          />
          <Bloom mipmapBlur luminanceThreshold={0.9} intensity={0.35} />
          <ChromaticAberration
            offset={caOffset}
            radialModulation={false}
            modulationOffset={0.15}
          />
        </EffectComposer>
      )}
    </Canvas>
  );
}

useGLTF.preload(MODEL_PATH);
