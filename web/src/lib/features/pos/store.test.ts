import { beforeEach, describe, expect, it, vi } from 'vitest';

// MIGRATION_PROMPT §3: posDraft is persisted, so a stale idempotency key must
// never cross into a new sale. This suite locks that contract.
//
// The scenario the brief spells out:
//   persist a draft, reload, check out, start a new cart
//   → the second sale carries a different key.

function freshStore() {
  // Reimport the module so the Zustand instance is a brand-new one — this is
  // what simulates a reload, since localStorage persists but module state
  // doesn't.
  vi.resetModules();
  return import('./store');
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('posDraft persistence + stale-key defense', () => {
  it('restores the draft (and its key) after a reload', async () => {
    const first = (await freshStore()).usePosStore;
    first.getState().patch({ cart: [{ productId: 'p1', qty: 1, discount: 0 }] });
    const originalKey = first.getState().ui.key;
    first.getState().stashDraft();
    expect(first.getState().draft?.cart[0]?.productId).toBe('p1');
    expect(first.getState().draft?.key).toBe(originalKey);

    // Reload — module state is reset, localStorage persists the draft.
    const second = (await freshStore()).usePosStore;
    second.getState().restoreDraft();
    expect(second.getState().ui.cart[0]?.productId).toBe('p1');
    expect(second.getState().ui.key).toBe(originalKey);
  });

  it('reset() rotates the key so the NEXT cart cannot ride the old one', async () => {
    const s = (await freshStore()).usePosStore;
    s.getState().patch({ cart: [{ productId: 'p1', qty: 1, discount: 0 }] });
    const oldKey = s.getState().ui.key;

    // Checkout success path: reset() clears the UI AND fetches a fresh key.
    s.getState().reset();
    const newKey = s.getState().ui.key;
    expect(newKey).not.toBe(oldKey);
    expect(s.getState().ui.cart).toEqual([]);
    expect(s.getState().draft).toBeNull();
  });

  it('full round-trip: persist, reload, checkout, new cart → different key', async () => {
    // 1. Build a cart and stash as draft.
    const a = (await freshStore()).usePosStore;
    a.getState().patch({ cart: [{ productId: 'p1', qty: 1, discount: 0 }] });
    const draftKey = a.getState().ui.key;
    a.getState().stashDraft();

    // 2. Reload. Restore draft; we're now sitting on the original cart + key.
    const b = (await freshStore()).usePosStore;
    b.getState().restoreDraft();
    expect(b.getState().ui.key).toBe(draftKey);

    // 3. Checkout: in Pos.finishSale on success we call reset().
    b.getState().reset();

    // 4. Start a new cart — the key must be fresh.
    b.getState().patch({ cart: [{ productId: 'p2', qty: 1, discount: 0 }] });
    expect(b.getState().ui.key).not.toBe(draftKey);
  });

  it('draft that only contains a rotated key is NOT stashed', async () => {
    // stashDraft() only persists if the cart or payLines are non-empty — an
    // empty rotated-key UI should not overwrite the draft slot.
    const s = (await freshStore()).usePosStore;
    s.getState().reset();
    s.getState().stashDraft();
    expect(s.getState().draft).toBeNull();
  });
});
