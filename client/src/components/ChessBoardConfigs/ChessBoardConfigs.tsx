import { useSyncExternalStore } from "react";
import { DEFAULT_PIECES_MAP } from "react-chessboard-ui";
import { pieceSets } from "../../utils/pieceSets";
import type { ChessboardConfig } from "../../types";
import './ChessBoardConfigs.css';

// Both sheets have four columns, with each white piece followed by its black counterpart.
const names = ["pawn", "knight", "bishop", "rook", "queen", "king"]
    .flatMap(type => [type + "-white", type + "-black"]);

function createPiecesMap(theme: keyof typeof pieceSets) {
    const sheet = pieceSets[theme];
    function Piece({ index }: { index: number }) {
        const source = useSyncExternalStore(sheet.subscribe, sheet.getSource, () => "");
        if (!source) return DEFAULT_PIECES_MAP[names[index]]("80%");

        return <span aria-hidden="true" data-color={index % 2 ? "black" : "white"} className={`chess-piece ${theme}-piece`} style={{
            backgroundImage: `url("${source}")`,
            backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 50}%`,
        }} />;
    }
    return Object.fromEntries(names.map((name, index) => [name, () => <Piece index={index} />]));
}

export const CHESSBOARD_THEMES: Record<string, ChessboardConfig> = {
    default: {
        lightSquareClassName: 'defaultLightSquare',
        darkSquareClassName: 'defaultDarkSquare',
        possibleMoveMarkClassName: 'defaultPossibleMoveMark',
    },

    dagestan: {
        lightSquareClassName: 'dagestanLightSquare',
        darkSquareClassName: 'dagestanDarkSquare',
        selectedSquareClassName: 'dagestan-selected',
        possibleMoveMarkClassName: "themed-move-mark",
        piecesMap: createPiecesMap("dagestan"),
    },

    magic: {
        pieceSizePercent: 95,
        selectedSquareClassName: "magic-selected",
        lightSquareClassName: "magicLightSquare",
        darkSquareClassName: "magicDarkSquare",
        hidePieceEffectClassName: 'hideFigureEffectWithBurn',
        onHidePieces: (piece) => {
            setTimeout(() => {
                piece.position = [8, piece.position![1]]
            }, 1000)
        },
        possibleMoveMarkClassName: "themed-move-mark",
        piecesMap: createPiecesMap("magic"),
    },
};

export const DEFAULT_CHESSBOARD_CONFIG: ChessboardConfig = CHESSBOARD_THEMES.default;

export const getChessboardConfig = (theme: string): ChessboardConfig => {
    return CHESSBOARD_THEMES[theme] || CHESSBOARD_THEMES.default;
};
