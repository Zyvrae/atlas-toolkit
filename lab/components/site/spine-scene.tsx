"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Center,
  ContactShadows,
  Environment,
  Lightformer,
  useGLTF,
} from "@react-three/drei";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const MODEL_PATH = "/models/spine.glb";
const START_ANGLE = Math.PI / 4; // three-quarter angle so S-curve shows at rest
const EDGE_DARKNESS = 0.4; // 0 = pure --dawn-violet, 1 = pure --ink

interface SpineSceneProps {
  isVisible: boolean;
  reducedMotion: boolean;
  isMobile: boolean;
  scrollProgressRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

interface PaletteColors {
  violet: string;
  pink: string;
  rose: string;
  periwinkle: string;
  mauve: string;
  ink: string;
}

interface VertebraRecord {
  mesh: THREE.Mesh;
  basePosY: number;
  baseRotZ: number;
  heightPhase: number;
  posAmp: number;
}

function readThemeColors(): PaletteColors {
  const styles = getComputedStyle(document.documentElement);
  return {
    violet: styles.getPropertyValue("--dawn-violet").trim(),
    pink: styles.getPropertyValue("--dawn-pink").trim(),
    rose: styles.getPropertyValue("--dawn-rose").trim(),
    periwinkle: styles.getPropertyValue("--dawn-periwinkle").trim(),
    mauve: styles.getPropertyValue("--dawn-mauve").trim(),
    ink: styles.getPropertyValue("--ink").trim(),
  };
}

function SpineModel({
  colors,
  reducedMotion,
  isMobile,
  scrollProgressRef,
  pointerRef,
}: {
  colors: PaletteColors;
  reducedMotion: boolean;
  isMobile: boolean;
  scrollProgressRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}) {
  const gltf = useGLTF(MODEL_PATH);
  const { camera } = useThree();
  const spinGroupRef = useRef<THREE.Group | null>(null);

  const sharedMaterial = useMemo(() => {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colors.violet),
      roughness: 0.25,
      metalness: 0,
      clearcoat: 0.7,
      clearcoatRoughness: 0.1,
      iridescence: 1,
      iridescenceIOR: 1.3,
      iridescenceThicknessRange: [200, 800],
      sheen: 1,
      sheenColor: new THREE.Color(colors.pink),
    });
  }, [colors.violet, colors.pink]);

  useEffect(() => {
    return () => {
      sharedMaterial.dispose();
    };
  }, [sharedMaterial]);

  const { clonedScene, uprightRotation, targetScale, vertebrae } = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const records: VertebraRecord[] = [];

    const fullBox = new THREE.Box3().setFromObject(clone);
    const fullSize = new THREE.Vector3();
    fullBox.getSize(fullSize);

    let rot: [number, number, number] = [0, 0, 0];
    let height = fullSize.y;
    if (fullSize.x >= fullSize.y && fullSize.x >= fullSize.z) {
      rot = [0, 0, Math.PI / 2];
      height = fullSize.x;
    } else if (fullSize.z >= fullSize.y && fullSize.z >= fullSize.x) {
      rot = [-Math.PI / 2, 0, 0];
      height = fullSize.z;
    }

    // 1.6x viewport height (~3.47 units at z=5.5, fov=35 -> ~5.55 units tall)
    const scale = height > 0 ? 5.55 / height : 1;

    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;

        // Smooth normals once on load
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

        const vertExtent = Math.max(mSize.x, mSize.y, mSize.z) || 1;
        records.push({
          mesh,
          basePosY: mesh.position.y,
          baseRotZ: mesh.rotation.z,
          heightPhase: mCenter.y * 0.14,
          posAmp: vertExtent * 0.01,
        });
      }
    });

    return {
      clonedScene: clone,
      uprightRotation: rot,
      targetScale: scale,
      vertebrae: records,
    };
  }, [gltf.scene, sharedMaterial]);

  useFrame((state, delta) => {
    const group = spinGroupRef.current;
    if (!group) return;

    const camZ = isMobile ? 5.4 : 5.5;

    if (reducedMotion) {
      group.position.set(0, 0, 0);
      group.rotation.set(0, START_ANGLE, 0);
      camera.position.set(0.22, 0, camZ);
      camera.lookAt(0, 0, 0);
      return;
    }

    const t = state.clock.elapsedTime;
    const p = scrollProgressRef.current;

    // 1.5 turns on vertical axis across scroll 0 -> 1, starting at three-quarter angle
    group.rotation.y = START_ANGLE + p * Math.PI * 3;

    // Slow vertical float of the whole spine
    group.position.y = Math.sin(t * 0.7) * 0.04;

    // Smooth mouse tilt (few degrees, damped)
    const damp = 1 - Math.exp(-delta * 5);
    const targetTiltX = -pointerRef.current.y * 0.07;
    const targetTiltZ = -pointerRef.current.x * 0.05;
    group.rotation.x += (targetTiltX - group.rotation.x) * damp;
    group.rotation.z += (targetTiltZ - group.rotation.z) * damp;

    // Subtle breathing wave rippling down individual vertebrae
    for (let i = 0; i < vertebrae.length; i++) {
      const v = vertebrae[i];
      const wave = Math.sin(v.heightPhase - t * 1.4);
      v.mesh.rotation.z = v.baseRotZ + wave * 0.035;
      v.mesh.position.y = v.basePosY + wave * v.posAmp;
    }

    // Camera travels from neck (+1.65) so coccyx exits top of frame right at p = 1 (-4.45)
    const camY = 1.65 - p * 6.1;
    camera.position.set(0.24, camY, camZ);
    camera.lookAt(0, camY - 0.18 + p * 0.36, 0);
  });

  return (
    <group ref={spinGroupRef} rotation={[0, START_ANGLE, 0]}>
      <Center>
        <primitive
          object={clonedScene}
          rotation={uprightRotation}
          scale={targetScale}
        />
      </Center>
    </group>
  );
}

export default function SpineScene({
  isVisible,
  reducedMotion,
  isMobile,
  scrollProgressRef,
  pointerRef,
}: SpineSceneProps) {
  const colors = useMemo(() => readThemeColors(), []);

  const envBgColor = useMemo(() => {
    const base = new THREE.Color(colors.violet);
    const ink = new THREE.Color(colors.ink);
    return base.lerp(ink, EDGE_DARKNESS);
  }, [colors.violet, colors.ink]);

  return (
    <Canvas
      dpr={[1, 2]}
      frameloop={isVisible ? "always" : "never"}
      camera={{
        position: [0.24, 1.65, isMobile ? 5.4 : 5.5],
        fov: 35,
        near: 0.1,
        far: 100,
      }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      className="h-full w-full"
    >
      <Environment resolution={256} frames={1}>
        <color attach="background" args={[envBgColor]} />
        <Lightformer
          form="circle"
          intensity={3.6}
          color="#ffffff"
          position={[-4, 4, 4]}
          scale={[5, 5, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={3.8}
          color={colors.rose}
          position={[4, 1, -3]}
          scale={[4, 8, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={2.8}
          color={colors.periwinkle}
          position={[0, -5, 2]}
          scale={[7, 3, 1]}
          target={[0, 0, 0]}
        />
      </Environment>

      <ambientLight intensity={0.48} />
      <directionalLight position={[-4, 5, 4]} intensity={1.7} color="#ffffff" />
      <directionalLight position={[4, 1, -3]} intensity={2.0} color={colors.rose} />
      <directionalLight position={[0, -5, 2]} intensity={1.4} color={colors.periwinkle} />

      <SpineModel
        colors={colors}
        reducedMotion={reducedMotion}
        isMobile={isMobile}
        scrollProgressRef={scrollProgressRef}
        pointerRef={pointerRef}
      />

      <ContactShadows
        position={[0, -2.85, 0]}
        opacity={0.25}
        scale={5}
        blur={2.8}
        far={4}
        resolution={256}
        color={colors.mauve}
      />
    </Canvas>
  );
}

useGLTF.preload(MODEL_PATH);
