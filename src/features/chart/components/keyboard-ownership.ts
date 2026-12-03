import { useEffect, useState } from "react";

/**
 * First-mounted ownership registry for terminal-wide keyboard surfaces.
 *
 * Multi-chart workspaces mount one keyboard-shortcut controller per cell, but
 * a small number of actions are intentionally terminal-global (currently the
 * shortcuts help dialog and the broadcast theme toggle). Exactly one mounted
 * controller may answer those keys; when it unmounts the next mounted
 * controller is promoted in mount order.
 */
export interface FirstMountedOwnershipRegistry {
  mount: (id: number) => () => void;
  ownerId: () => number | null;
  subscribe: (listener: () => void) => () => void;
}

export function createFirstMountedOwnershipRegistry(): FirstMountedOwnershipRegistry {
  const mounted: number[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  return {
    mount(id) {
      // Keep one entry per mount effect. That makes accidental double-mounting
      // the same instance harmless: the matching cleanup removes only its own
      // claim, while ownership order for distinct instances stays FIFO.
      mounted.push(id);
      notify();

      let released = false;
      return () => {
        if (released) return;
        released = true;
        const index = mounted.indexOf(id);
        if (index !== -1) mounted.splice(index, 1);
        notify();
      };
    },
    ownerId() {
      return mounted[0] ?? null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * React binding for {@link createFirstMountedOwnershipRegistry}. The first
 * committed instance owns terminal-global keyboard actions. Instance ids are
 * render-stable and monotonic, while ownership itself is effect-mounted so a
 * never-committed concurrent render cannot claim the terminal.
 */
export function useFirstMountedOwnership(
  registry: FirstMountedOwnershipRegistry,
  nextInstanceId: () => number,
): boolean {
  const [id] = useState(nextInstanceId);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    const sync = () => {
      const owned = registry.ownerId() === id;
      setIsOwner((previous) => (previous === owned ? previous : owned));
    };
    const unsubscribe = registry.subscribe(sync);
    const release = registry.mount(id);
    sync();
    return () => {
      unsubscribe();
      release();
    };
  }, [id, registry]);

  return isOwner;
}
