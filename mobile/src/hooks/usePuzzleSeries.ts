import { useCallback, useEffect, useRef, useState } from "react";
import { useHistory, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { API_PREFIX } from "../constants/api";
import { rememberRecentPuzzleId } from "../utils/recentPuzzles";
import { nextPuzzle, type PuzzleSeries } from "../utils/puzzleTraining";

const standalone: PuzzleSeries = { mode: "all", solved: 0, remaining: [] };

export function usePuzzleSeries(puzzleId: string) {
  const history = useHistory();
  const location = useLocation<PuzzleSeries | undefined>();
  const series = location.state?.remaining ? location.state : standalone;
  const { t } = useTranslation();
  const rejected = useRef(new Set<string>());
  const pending = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    rememberRecentPuzzleId(puzzleId);
    setError("");
  }, [puzzleId]);

  const advance = useCallback(async (solved: boolean) => {
    if (pending.current) return;
    pending.current = true;
    setError("");
    try {
      const target = await nextPuzzle(series, solved, new Set([...rejected.current, puzzleId]));
      if (history.location !== location) return;
      if (target) history.replace(target);
      else setError(t("puzzles.emptyLevel"));
    } catch {
      setError(t("puzzles.pickError"));
    } finally {
      pending.current = false;
    }
  }, [history, location, puzzleId, series, t]);

  const onInvalidPuzzle = useCallback((id: string, unavailable = false) => {
    rejected.current.add(id);
    if (!unavailable) {
      void fetch(`${API_PREFIX}/puzzles/${id}/report-invalid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Client validation failed before puzzle render" }),
      }).catch(() => undefined);
    }
    void advance(false);
  }, [advance]);

  const leave = useCallback(() => {
    if (series === standalone) history.replace("/puzzles");
    else history.goBack();
  }, [history, series]);

  return { series, advance, leave, onInvalidPuzzle, error };
}
