import { useEffect, useRef, useState } from 'react';

export type BlockedPuzzle = {
  _id: string;
  sourceGameId: string;
  sourcePly: number;
  isBlocked: true;
};

type Props = {
  puzzles: BlockedPuzzle[];
  bulk: boolean;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function PuzzleDeletionDialog({ puzzles, bulk, deleting, onCancel, onConfirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState('');
  const [backupUrl, setBackupUrl] = useState('');
  const count = puzzles.length;
  const label = count === 1 ? '1 puzzle' : `${count} puzzles`;

  useEffect(() => {
    const element = dialog.current!;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ blockedPuzzles: puzzles }, null, 2)], { type: 'application/json' }));
    setBackupUrl(url);
    element.showModal();
    return () => {
      element.close();
      URL.revokeObjectURL(url);
    };
  }, [puzzles]);

  return (
    <dialog
      ref={dialog}
      className="delete-puzzles"
      aria-labelledby="delete-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!deleting) onCancel();
      }}
    >
      <h3 id="delete-title">{bulk ? 'Delete all blocked puzzles?' : 'Delete this blocked puzzle?'}</h3>
      <p>{bulk
        ? `This permanently deletes ${label} across all pages and statuses.`
        : `This permanently deletes ${puzzles[0].sourceGameId} (ply ${puzzles[0].sourcePly}).`}</p>
      <p className="hint">Player results and statistics will be kept. This action cannot be undone.</p>
      <a className="analysis-link" href={backupUrl} download={`blocked-puzzles-${count}-${new Date().toISOString().slice(0, 10)}.json`}>
        Download JSON backup
      </a>
      {bulk && (
        <label>
          Type <strong>{count}</strong> to confirm
          <input inputMode="numeric" autoComplete="off" disabled={deleting} value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)} />
        </label>
      )}
      <div className="actions">
        <button className="btn" disabled={deleting} onClick={onCancel}>Cancel</button>
        <button className="btn danger" disabled={deleting || (bulk && confirmation !== String(count))} onClick={onConfirm}>
          {deleting ? 'Deleting…' : `Delete ${label}`}
        </button>
      </div>
    </dialog>
  );
}
