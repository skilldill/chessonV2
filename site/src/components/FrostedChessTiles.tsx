import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

function createFrostTexture() {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    let seed = 126;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };

    ctx.fillStyle = "#888888";
    ctx.fillRect(0, 0, size, size);

    // Soft frozen patches, with denser frost around the edges of the tile.
    for (let i = 0; i < 145; i++) {
        const side = i % 4;
        const along = random() * size;
        const inset = random() ** 2 * 36;
        const x = side === 0 ? inset : side === 1 ? size - inset : along;
        const y = side === 2 ? inset : side === 3 ? size - inset : along;
        const radius = 5 + random() * 33;
        const cloud = ctx.createRadialGradient(x, y, 0, x, y, radius);
        cloud.addColorStop(0, `rgba(255,255,255,${0.13 + random() * 0.21})`);
        cloud.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = cloud;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    for (let i = 0; i < 22; i++) {
        const x = random() * size;
        const y = random() * size;
        const radius = 12 + random() * 62;
        const cloud = ctx.createRadialGradient(x, y, 0, x, y, radius);
        cloud.addColorStop(0, i % 2 ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.28)");
        cloud.addColorStop(1, "transparent");
        ctx.fillStyle = cloud;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    // Angular hairline fractures start at the rim and taper inwards.
    for (let side = 0; side < 4; side++) {
        ctx.save();
        ctx.translate(size / 2, size / 2);
        ctx.rotate(side * Math.PI / 2);
        ctx.translate(-size / 2, -size / 2);
        for (let crack = 0; crack < 4; crack++) {
            let x = 20 + random() * (size - 40);
            let y = 0;
            const drift = (random() - 0.5) * 25;
            ctx.beginPath();
            ctx.moveTo(x, y);
            for (let segment = 0; segment < 4; segment++) {
                x += drift + (random() - 0.5) * 38;
                y += 6 + random() * 19;
                ctx.lineTo(x, y);
                if (segment === 1) {
                    ctx.lineTo(x - drift * 1.8, y + 8 + random() * 15);
                    ctx.moveTo(x, y);
                }
            }
            ctx.lineWidth = 0.55 + random() * 0.95;
            ctx.strokeStyle = `rgba(255,255,255,${0.23 + random() * 0.48})`;
            ctx.stroke();
        }
        ctx.restore();
    }

    for (let i = 0; i < 2800; i++) {
        const x = random() * size;
        const y = random() * size;
        const edge = Math.min(x, y, size - x, size - y);
        const opacity = random() * (edge < 22 ? 0.42 : 0.16);
        ctx.fillStyle = `rgba(255,255,255,${opacity})`;
        ctx.fillRect(x, y, 0.6 + random() * 1.35, 0.6 + random() * 1.35);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

export function FrostedChessTiles({ size, cellSize }: { size: number; cellSize: number }) {
    const tiles = useRef<THREE.InstancedMesh>(null);
    const texture = useMemo(createFrostTexture, []);
    const boardWidth = size * cellSize;

    useEffect(() => () => texture.dispose(), [texture]);

    useLayoutEffect(() => {
        const tile = new THREE.Object3D();
        const light = new THREE.Color("#7994b6");
        const dark = new THREE.Color("#3d5474");
        const first = (cellSize - boardWidth) / 2;
        for (let row = 0; row < size; row++) {
            for (let col = 0; col < size; col++) {
                const index = row * size + col;
                tile.position.set(first + col * cellSize, 0, first + row * cellSize);
                tile.rotation.set(-Math.PI / 2, 0, ((row * 3 + col * 7 + row * col) % 4) * Math.PI / 2);
                tile.updateMatrix();
                tiles.current!.setMatrixAt(index, tile.matrix);
                tiles.current!.setColorAt(index, (row + col) % 2 ? light : dark);
            }
        }
        tiles.current!.instanceMatrix.needsUpdate = true;
        tiles.current!.instanceColor!.needsUpdate = true;
        tiles.current!.computeBoundingSphere();
    }, [size, cellSize, boardWidth]);

    return (
        <>
            <mesh position={[0, -0.22, 0]} receiveShadow>
                <boxGeometry args={[boardWidth + 0.18, 0.34, boardWidth + 0.18]} />
                <meshStandardMaterial color="#182638" roughness={0.78} />
            </mesh>
            <instancedMesh ref={tiles} args={[undefined, undefined, size * size]} receiveShadow>
                <planeGeometry args={[cellSize - 0.065, cellSize - 0.065]} />
                <meshStandardMaterial map={texture} bumpMap={texture} bumpScale={0.036} roughness={0.56} />
            </instancedMesh>
        </>
    );
}
