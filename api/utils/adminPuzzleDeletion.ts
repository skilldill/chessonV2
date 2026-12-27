import { type Elysia, t } from 'elysia';
import { Puzzle } from '../models/Puzzle';

const puzzleId = t.String({ pattern: '^[0-9a-f]{24}$', default: '' });
const unauthorized = { success: false, error: 'Unauthorized' };
const changed = { success: false, error: 'Blocked puzzles changed. Refresh and review the selection again.' };

export function registerPuzzleDeletion(app: Elysia, hasAdminAccess: (headers: unknown) => boolean) {
  // Load complete documents only on explicit review, so a backup includes the solutions.
  app.get('/api/admin/puzzles/blocked', async ({ headers, query, set }) => {
    if (!hasAdminAccess(headers)) {
      set.status = 401;
      return unauthorized;
    }

    set.headers['Cache-Control'] = 'no-store';
    try {
      const puzzles = await Puzzle.find({ isBlocked: true, ...(query.id ? { _id: query.id } : {}) }).lean();
      return { success: true, puzzles };
    } catch (error) {
      console.error('Loading blocked puzzles failed', error);
      set.status = 500;
      return { success: false, error: 'Could not load blocked puzzles.' };
    }
  }, { query: t.Object({ id: t.Optional(puzzleId) }) });

  app.delete('/api/admin/puzzles/blocked', async ({ headers, body, set }) => {
    if (!hasAdminAccess(headers)) {
      set.status = 401;
      return unauthorized;
    }

    try {
      const ids = new Set(body.ids);
      const current = await Puzzle.distinct('_id', { isBlocked: true });
      if (ids.size !== body.ids.length || current.length !== ids.size || current.some(id => !ids.has(String(id)))) {
        set.status = 409;
        return changed;
      }

      // Recheck the flag on each write. Never include a newly blocked puzzle outside the preview.
      const { deletedCount } = await Puzzle.deleteMany({ _id: { $in: body.ids }, isBlocked: true });
      if (deletedCount !== ids.size) {
        set.status = 409;
        return { success: false, deletedCount, error: `Deleted ${deletedCount} of ${ids.size} puzzles. Refresh before continuing.` };
      }
      return { success: true, deletedCount };
    } catch (error) {
      console.error('Deleting blocked puzzles failed', error);
      set.status = 500;
      return { success: false, error: 'Could not confirm deletion. Refresh before continuing.' };
    }
  }, { body: t.Object({ confirm: t.Literal(true), ids: t.Array(puzzleId, { minItems: 1 }) }) });

  app.delete('/api/admin/puzzles/:id', async ({ headers, params, set }) => {
    if (!hasAdminAccess(headers)) {
      set.status = 401;
      return unauthorized;
    }

    try {
      const { deletedCount } = await Puzzle.deleteOne({ _id: params.id, isBlocked: true });
      if (!deletedCount) {
        set.status = 409;
        return changed;
      }
      return { success: true, deletedCount };
    } catch (error) {
      console.error('Deleting a blocked puzzle failed', error);
      set.status = 500;
      return { success: false, error: 'Could not confirm deletion. Refresh before continuing.' };
    }
  }, {
    params: t.Object({ id: puzzleId }),
    body: t.Object({ confirm: t.Literal(true) }),
  });
}
