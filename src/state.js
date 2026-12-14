// Küçük durum deposu. "Seçili an" (step) dahil tüm ortak değerler burada durur;
// bir değer değişince abone olan parçalar yeniden çizilir.
export function createStore(initial) {
  let state = { ...initial };
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = { ...state, ...patch };
      if (!Object.keys(next).some((key) => next[key] !== state[key])) return;
      state = next;
      for (const listener of listeners) listener(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
