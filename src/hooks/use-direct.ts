"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PinGuest, PinHost, type GuestState, type HostState, type PeerFactory } from "@/lib/direct/connection";
import { createPeerFactory } from "@/lib/direct/peer-factory";

const START_ERROR = "Couldn't start direct transfer. Check your connection and try again.";

/**
 * Host side of /direct: owns a PinHost for the life of the page. `localOnly` is "Same Wi-Fi
 * only"; pass null until the stored setting is loaded, so no PIN is made without it.
 */
export function useDirectHost(localOnly: boolean | null) {
  const [state, setState] = useState<HostState>({ phase: "starting" });
  const [attempt, setAttempt] = useState(0);
  const hostRef = useRef<PinHost | null>(null);
  const localOnlyRef = useRef(false);
  const ready = localOnly !== null;

  useEffect(() => {
    localOnlyRef.current = localOnly ?? false;
    hostRef.current?.setLocalOnly(localOnlyRef.current);
  }, [localOnly]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let host: PinHost | null = null;
    createPeerFactory()
      .then((factory) => {
        if (cancelled) return;
        host = new PinHost(factory, setState);
        hostRef.current = host;
        host.setLocalOnly(localOnlyRef.current);
        host.start();
      })
      .catch(() => {
        if (!cancelled) setState({ phase: "error", message: START_ERROR });
      });
    return () => {
      cancelled = true;
      host?.dispose();
      hostRef.current = null;
    };
  }, [attempt, ready]);

  const retry = useCallback(() => {
    if (hostRef.current) hostRef.current.start();
    else {
      setState({ phase: "starting" });
      setAttempt((a) => a + 1);
    }
  }, []);

  return { state, host: hostRef, retry };
}

/** Guest side of /direct. The PeerJS factory (and /api/ice) is loaded on the first connect. */
export function useDirectGuest() {
  const [state, setState] = useState<GuestState>({ phase: "enter" });
  const guestRef = useRef<PinGuest | null>(null);
  const factoryRef = useRef<Promise<PeerFactory> | null>(null);

  useEffect(
    () => () => {
      guestRef.current?.dispose();
      guestRef.current = null;
    },
    [],
  );

  const connect = useCallback(async (pin: string) => {
    setState({ phase: "connecting" });
    try {
      factoryRef.current ??= createPeerFactory();
      const factory = await factoryRef.current;
      guestRef.current ??= new PinGuest(factory, setState);
      guestRef.current.connect(pin);
    } catch {
      factoryRef.current = null;
      setState({ phase: "enter", error: START_ERROR });
    }
  }, []);

  return { state, guest: guestRef, connect };
}
