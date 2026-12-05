import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { FrostedChessTiles } from "./FrostedChessTiles";
import { chessKitLoader, chessKitUrl, extractChessPieces } from "./heroChessPieces";

const CELL_SIZE = 3;
const BOARD_SIZE = 16;
const MOVE_LIMIT = 4.5 * CELL_SIZE;
const PIECE_Y = 0.015;
const INITIAL_CELLS = [
    [-7.5, 4.5], [10.5, 1.5], [-4.5, -10.5], [4.5, 13.5], [7.5, -7.5],
    [10.5, 10.5], [-10.5, 1.5], [1.5, -7.5], [7.5, 4.5], [-4.5, 10.5],
] as const;
const MOVE_OFFSETS = [
    [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1],
    [2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [-2, -1], [1, 2], [-1, -2],
] as const;
const FREE_MOVE_CELLS = Array.from({ length: 10 }, (_, row) =>
    Array.from({ length: 10 }, (_, col) => [col * CELL_SIZE - MOVE_LIMIT, row * CELL_SIZE - MOVE_LIMIT] as const),
).flat();
const cellKey = (x: number, z: number) => `${x},${z}`;

function AnimatedChessPiece({
    cell, geometry, material, occupiedCells, rotation,
}: {
    cell: readonly [number, number];
    geometry: THREE.BufferGeometry;
    material: THREE.MeshStandardMaterial;
    occupiedCells: Set<string>;
    rotation: number;
}) {
    const [x, z] = cell;
    const group = useRef<THREE.Group>(null);
    const highlight = useRef<THREE.MeshBasicMaterial>(null);
    const target = useMemo(() => new THREE.Vector3(x, PIECE_Y, z), [x, z]);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        let reservedCell = cellKey(x, z);
        occupiedCells.add(reservedCell);

        function scheduleMove() {
            timer = setTimeout(() => {
                const candidateCells = MOVE_OFFSETS.map(([dx, dz]) =>
                    [target.x + dx * CELL_SIZE, target.z + dz * CELL_SIZE] as const,
                ).filter(([nextX, nextZ]) => Math.abs(nextX) <= MOVE_LIMIT && Math.abs(nextZ) <= MOVE_LIMIT);
                const isFree = ([nextX, nextZ]: readonly [number, number]) => !occupiedCells.has(cellKey(nextX, nextZ));
                const nearby = candidateCells.filter(isFree);
                const choices = nearby.length ? nearby : FREE_MOVE_CELLS.filter(isFree);
                const next = choices[Math.floor(Math.random() * choices.length)];
                if (next) {
                    const [nextX, nextZ] = next;
                    occupiedCells.delete(reservedCell);
                    reservedCell = cellKey(nextX, nextZ);
                    occupiedCells.add(reservedCell);
                    target.set(nextX, PIECE_Y, nextZ);
                }
                scheduleMove();
            }, 1000 + Math.random() * 1500);
        }

        scheduleMove();
        return () => {
            clearTimeout(timer);
            occupiedCells.delete(reservedCell);
        };
    }, [occupiedCells, target, x, z]);

    useFrame((_, delta) => {
        if (!group.current || !highlight.current) return;

        const position = group.current.position;
        position.lerp(target, 1 - Math.exp(-4.5 * delta));
        const distance = position.distanceTo(target);
        if (distance < 0.01) position.copy(target);
        highlight.current.opacity = THREE.MathUtils.damp(highlight.current.opacity, distance < 0.025 ? 0.14 : 0, 12, delta);
    });

    return (
        <group ref={group} position={[x, PIECE_Y, z]}>
            <mesh position={[0, -0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[CELL_SIZE - 0.065, CELL_SIZE - 0.065]} />
                <meshBasicMaterial ref={highlight} color="#a6cfff" transparent opacity={0} depthWrite={false} />
            </mesh>
            <mesh geometry={geometry} material={material} rotation-y={rotation} castShadow receiveShadow />
        </group>
    );
}

function ChessPieces() {
    const { scene } = useLoader(chessKitLoader, chessKitUrl);
    const pieces = useMemo(() => extractChessPieces(scene), [scene]);
    const occupiedCells = useMemo(() => new Set<string>(), []);
    const materials = useMemo(() => [
        new THREE.MeshStandardMaterial({ color: "#8b64e6", roughness: 0.33, metalness: 0.16 }),
        new THREE.MeshStandardMaterial({ color: "#e4eefb", roughness: 0.32, metalness: 0.12 }),
    ], []);

    useEffect(() => () => {
        pieces.forEach(({ geometry }) => geometry.dispose());
        materials.forEach((material) => material.dispose());
    }, [pieces, materials]);

    return INITIAL_CELLS.map((cell, index) => {
        const piece = pieces[index % pieces.length];
        return (
            <AnimatedChessPiece
                key={`${piece.type}-${index}`}
                cell={cell}
                geometry={piece.geometry}
                material={materials[index % materials.length]}
                occupiedCells={occupiedCells}
                rotation={index % 2 ? Math.PI * 0.18 : -Math.PI * 0.18}
            />
        );
    });
}

export const Chessboard3D = () => (
    <Canvas camera={{ position: [30, 30, 30], fov: 50 }} className="absolute inset-0" shadows dpr={[1, 1.5]}>
        <OrbitControls minDistance={20} maxDistance={80} />
        <fog attach="fog" args={["#070707", 40, 100]} />
        <hemisphereLight args={["#d6e7ff", "#303449", 1.55]} />
        <directionalLight
            position={[8, 24, 12]}
            color="#e2edff"
            intensity={2.2}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-normalBias={0.025}
            shadow-camera-left={-24}
            shadow-camera-right={24}
            shadow-camera-top={24}
            shadow-camera-bottom={-24}
            shadow-camera-far={75}
        />
        <directionalLight position={[-10, 8, -16]} color="#9ccaff" intensity={1.5} />
        <FrostedChessTiles size={BOARD_SIZE} cellSize={CELL_SIZE} />
        <Suspense fallback={null}>
            <ChessPieces />
        </Suspense>
    </Canvas>
);
