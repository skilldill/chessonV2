import { useState } from "react";

type StorageGameData = {
    playerName: string;
    avatar: string;
    gameId: string;
}

function readGameData(): StorageGameData | undefined {
    try {
        const raw = localStorage.getItem('gameData');
        return raw ? JSON.parse(raw) : undefined;
    } catch {
        return undefined;
    }
}

export const useGameStorage = () => {
    // The first render must already know about a saved seat to avoid a second guest join.
    const [storageGameData, setStorageGameData] = useState(readGameData);

    const saveGameData = (data: StorageGameData) => {
        localStorage.setItem('gameData', JSON.stringify(data));
    }

    const removeGameData = () => {
        localStorage.removeItem('gameData');
        setStorageGameData(undefined);
    };

    const fetchGameData = () => setStorageGameData(readGameData());

    return { storageGameData, saveGameData, fetchGameData, removeGameData };
}
