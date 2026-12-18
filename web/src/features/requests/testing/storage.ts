// Storage stand-ins for DemoClient tests. They are test-only.

// A browser that blocks storage: every access throws, as it can with cookies disabled.
export function unavailableStorage(): Storage {
  const fail = (): never => {
    throw new DOMException('Storage is not available', 'SecurityError')
  }
  return { length: 0, key: fail, getItem: fail, setItem: fail, removeItem: fail, clear: fail }
}

// A browser that can read but not save, as when the storage quota is full.
export function storageThatFailsToSave(inner: Storage): Storage {
  return {
    get length() {
      return inner.length
    },
    key: (index) => inner.key(index),
    getItem: (key) => inner.getItem(key),
    setItem: () => {
      throw new DOMException('The quota has been exceeded', 'QuotaExceededError')
    },
    removeItem: (key) => inner.removeItem(key),
    clear: () => inner.clear(),
  }
}
