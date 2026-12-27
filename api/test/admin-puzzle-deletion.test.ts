import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { Elysia } from 'elysia';
import { Types } from 'mongoose';
import { Puzzle } from '../models/Puzzle';
import { registerPuzzleDeletion } from '../utils/adminPuzzleDeletion';

const app = new Elysia();
registerPuzzleDeletion(app, headers => (headers as Record<string, string>)['x-test-admin'] === 'yes');
const ids = Array.from({ length: 139 }, () => new Types.ObjectId());
const selection = { confirm: true, ids: ids.map(String) };

function request(path: string, body?: unknown, authorized = true) {
  return app.handle(new Request('http://localhost/api/admin/puzzles/' + path, {
    method: body === undefined ? 'GET' : 'DELETE',
    headers: { 'content-type': 'application/json', 'x-test-admin': authorized ? 'yes' : 'no' },
    body: JSON.stringify(body),
  }));
}

const collection = Puzzle.collection;
afterEach(() => {
  for (const method of [collection.find, collection.distinct, collection.deleteOne, collection.deleteMany]) {
    if ('mockRestore' in method) (method.mockRestore as () => void)();
  }
});

describe('admin puzzle deletion', () => {
  test('requires admin access for preview and both writes', async () => {
    expect((await request('blocked', undefined, false)).status).toBe(401);
    expect((await request('blocked', selection, false)).status).toBe(401);
    expect((await request(String(ids[0]), { confirm: true }, false)).status).toBe(401);
  });

  test('requires explicit confirmation and a non-empty list of valid IDs', async () => {
    for (const body of [{ ids: selection.ids }, { confirm: false, ids: selection.ids },
      { confirm: true, ids: [] }, { confirm: true, ids: ['bogus'] }]) {
      expect((await request('blocked', body)).status).toBe(400);
    }
    expect((await request(String(ids[0]), {})).status).toBe(400);
    expect((await request('invalid', { confirm: true })).status).toBe(400);
  });

  test('preview includes solutions and only reads blocked documents', async () => {
    const rows = [{ _id: ids[0], solution: [{ from: [1, 0] }], isBlocked: true }];
    const find = spyOn(collection, 'find').mockResolvedValue({ toArray: async () => rows } as never);
    const res = await request('blocked?id=' + ids[0]);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).puzzles[0].solution).toEqual(rows[0]!.solution);
    expect(find.mock.calls[0]![0]).toEqual({ _id: ids[0], isBlocked: true });
    await request('blocked');
    expect(find.mock.calls[1]![0]).toEqual({ isBlocked: true });
  });

  test('single delete cannot remove an active or missing puzzle', async () => {
    const remove = spyOn(collection, 'deleteOne').mockResolvedValueOnce({ acknowledged: true, deletedCount: 0 })
      .mockResolvedValueOnce({ acknowledged: true, deletedCount: 1 });
    expect((await request(String(ids[0]), { confirm: true })).status).toBe(409);
    expect(remove.mock.calls[0]![0]).toEqual({ _id: ids[0], isBlocked: true });
    expect((await (await request(String(ids[0]), { confirm: true })).json()).deletedCount).toBe(1);
  });

  test('refuses stale, substituted and duplicate selections without writing', async () => {
    spyOn(collection, 'distinct').mockResolvedValue(ids);
    const remove = spyOn(collection, 'deleteMany').mockResolvedValue({ acknowledged: true, deletedCount: 0 });
    for (const list of [ids.slice(1), [...ids.slice(1), new Types.ObjectId()], [...ids, ids[0]]]) {
      expect((await request('blocked', { confirm: true, ids: list.map(String) })).status).toBe(409);
    }
    expect(remove).not.toHaveBeenCalled();
  });

  test('deletes only the confirmed blocked IDs across pages and reports concurrent changes', async () => {
    const read = spyOn(collection, 'distinct').mockResolvedValue([...ids].reverse());
    const remove = spyOn(collection, 'deleteMany').mockResolvedValueOnce({ acknowledged: true, deletedCount: 139 })
      .mockResolvedValueOnce({ acknowledged: true, deletedCount: 138 });
    const res = await request('blocked', selection);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, deletedCount: 139 });
    expect(read.mock.calls[0]![1]).toEqual({ isBlocked: true });
    expect(remove.mock.calls[0]![0]).toEqual({ _id: { $in: ids }, isBlocked: true });
    const partial = await request('blocked', selection);
    expect(partial.status).toBe(409);
    expect((await partial.json()).deletedCount).toBe(138);
  });
});
