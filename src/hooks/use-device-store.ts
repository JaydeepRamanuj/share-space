"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_SETTINGS,
  getProfile,
  getSettings,
  listRooms,
  migrateFromLocalStorage,
  subscribeDeviceStore,
  type Profile,
  type Settings,
  type StoredRoom,
} from "@/lib/device-store";

export type DeviceState = {
  loaded: boolean;
  profile: Profile | null;
  settings: Settings;
  live: StoredRoom[];
  past: StoredRoom[];
};

const INITIAL: DeviceState = { loaded: false, profile: null, settings: DEFAULT_SETTINGS, live: [], past: [] };

let migration: Promise<void> | null = null;
/** Last state read, so a view mounted later starts from it instead of empty. */
let lastState: DeviceState = INITIAL;

/** Profile, settings and recent rooms from this browser, kept current across views and tabs. */
export function useDeviceStore(): DeviceState {
  const [state, setState] = useState<DeviceState>(() => lastState);
  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      migration ??= migrateFromLocalStorage().catch(() => undefined);
      await migration;
      const [profile, settings, rooms] = await Promise.all([getProfile(), getSettings(), listRooms()]);
      lastState = { loaded: true, profile, settings, ...rooms };
      if (!cancelled) setState(lastState);
    };
    void read();
    const off = subscribeDeviceStore(() => void read());
    // A live room turns into a past one when its time is up.
    const timer = setInterval(() => void read(), 30_000);
    return () => {
      cancelled = true;
      off();
      clearInterval(timer);
    };
  }, []);
  return state;
}
