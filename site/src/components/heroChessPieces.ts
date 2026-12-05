import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import sceneUrl from "../assets/chess_kit/scene.gltf?url&no-inline";
import bufferUrl from "../assets/chess_kit/scene.bin?url";

// The kit packs all six pieces into two meshes. These cuts sit in the gaps
// between pieces along the source Y axis (negative Z in the glTF scene).
const pieceStrips = [
    ["king", -7.5],
    ["queen", -2.4],
    ["bishop", 2.2],
    ["knight", 6.5],
    ["rook", 10.8],
    ["pawn", Infinity],
] as const;

export const chessKitUrl = sceneUrl;
export const chessKitLoader = new GLTFLoader(new THREE.LoadingManager().setURLModifier(
    (url) => url.endsWith("/scene.bin") ? bufferUrl : url,
));

export function extractChessPieces(scene: THREE.Group) {
    scene.updateMatrixWorld(true);
    const sourceMeshes: THREE.BufferGeometry[] = [];
    scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
            sourceMeshes.push(object.geometry.clone().applyMatrix4(object.matrixWorld));
        }
    });

    const merged = mergeGeometries(sourceMeshes)!;
    const positions = merged.getAttribute("position");
    const normals = merged.getAttribute("normal");
    const triangles = merged.getIndex()!;
    const pieceIndices: number[][] = pieceStrips.map(() => []);

    for (let triangle = 0; triangle < triangles.count; triangle += 3) {
        const firstVertex = triangles.getX(triangle);
        const strip = pieceStrips.findIndex(([, limit]) => -positions.getZ(firstVertex) < limit);
        pieceIndices[strip].push(firstVertex, triangles.getX(triangle + 1), triangles.getX(triangle + 2));
    }

    return pieceStrips.map(([type], strip) => {
        const vertices = new Map<number, number>();
        const piecePositions: number[] = [];
        const pieceNormals: number[] = [];
        const indices = pieceIndices[strip].map((vertex) => {
            const existing = vertices.get(vertex);
            if (existing !== undefined) return existing;

            const index = vertices.size;
            vertices.set(vertex, index);
            piecePositions.push(positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex));
            pieceNormals.push(normals.getX(vertex), normals.getY(vertex), normals.getZ(vertex));
            return index;
        });

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(piecePositions, 3));
        geometry.setAttribute("normal", new THREE.Float32BufferAttribute(pieceNormals, 3));
        geometry.setIndex(indices);
        geometry.computeBoundingBox();
        const bounds = geometry.boundingBox!;
        const center = bounds.getCenter(new THREE.Vector3());
        geometry.translate(-center.x, -bounds.min.y, -center.z);
        geometry.scale(0.57, 0.57, 0.57);
        return { type, geometry };
    });
}
