"use client";

import { useCallback, useSyncExternalStore } from "react";

type KeyedRecord = { readonly id: string | number };
type Listener = () => void;
type Subscription = { listener: Listener };
type Channel = { subscriptions: Set<Subscription> };

export type RecordStore<T extends KeyedRecord> = {
  get(id: T["id"]): Readonly<T> | undefined;
  getIds(): readonly T["id"][];
  useRecord(id: T["id"]): Readonly<T> | undefined;
  useIds(): readonly T["id"][];
  upsertMany(records: Iterable<T>): void;
  removeMany(ids: Iterable<T["id"]>): void;
};

export function createRecordStore<T extends KeyedRecord>(initial?: Iterable<T>): RecordStore<T> {
  type Id = T["id"];

  function collectRecords(input?: Iterable<T>): Map<Id, Readonly<T>> {
    const collected = new Map<Id, Readonly<T>>();
    if (!input) return collected;

    for (const record of input) {
      const id = record?.id;
      if (typeof id !== "string" && typeof id !== "number") {
        throw new TypeError("Record IDs must be strings or numbers");
      }
      collected.set(id, record);
    }
    // Iterators can reuse records or mutate them after yielding.
    for (const [original, record] of collected) {
      const current = record.id;
      if (current !== original && !(Number.isNaN(current) && Number.isNaN(original))) {
        throw new TypeError("Record ID changed while reading the input");
      }
    }
    return collected;
  }

  const records = collectRecords(initial);
  for (const record of records.values()) Object.freeze(record);
  const recordChannels = new Map<Id, Channel>();
  const idsChannel: Channel = { subscriptions: new Set() };
  const pending = new Set<Channel>();
  let delivering: Set<Subscription> | undefined;
  let cachedIds: readonly Id[] | undefined;
  let hydrationRecords: Map<Id, Readonly<T> | undefined> | undefined;
  let hydrationIds: readonly Id[] | undefined;

  function subscribe(channel: Channel, listener: Listener, close?: () => void): () => void {
    const entry = { listener };
    if (channel.subscriptions === delivering) channel.subscriptions = new Set(delivering);
    channel.subscriptions.add(entry);
    return () => {
      if (!channel.subscriptions.has(entry)) return;
      if (channel.subscriptions === delivering) channel.subscriptions = new Set(delivering);
      channel.subscriptions.delete(entry);
      if (!channel.subscriptions.size) close?.();
    };
  }

  function subscribeRecord(id: Id, listener: Listener): () => void {
    let channel = recordChannels.get(id);
    if (!channel) recordChannels.set(id, channel = { subscriptions: new Set() });
    return subscribe(channel, listener, () => recordChannels.delete(id));
  }

  function subscribeIds(listener: Listener): () => void {
    return subscribe(idsChannel, listener);
  }

  function queue(channel: Channel | undefined): void {
    if (channel?.subscriptions.size) pending.add(channel);
  }

  function deliver(membershipChanged: boolean): void {
    if (membershipChanged) {
      cachedIds = undefined;
      queue(idsChannel);
    }
    if (delivering) return;

    let failure: { error: unknown } | undefined;
    try {
      // Reentrant writes can queue another delivery after the current channel.
      for (const channel of pending) {
        pending.delete(channel);
        delivering = channel.subscriptions;
        for (const { listener } of delivering) {
          try {
            listener();
          } catch (error) {
            failure ??= { error };
          }
        }
      }
    } finally {
      delivering = undefined;
    }
    if (failure) throw failure.error;
  }

  function get(id: Id): Readonly<T> | undefined {
    return records.get(id);
  }

  function getIds(): readonly Id[] {
    return cachedIds ??= Object.freeze([...records.keys()]);
  }

  function getServerRecord(id: Id): Readonly<T> | undefined {
    if (typeof window === "undefined") return get(id);
    const original = hydrationRecords ??= new Map();
    return original.has(id) ? original.get(id) : get(id);
  }

  function getServerIds(): readonly Id[] {
    if (typeof window === "undefined") return getIds();
    hydrationRecords ??= new Map();
    return hydrationIds ??= getIds();
  }

  function useRecord(id: Id): Readonly<T> | undefined {
    const listen = useCallback((listener: Listener) => subscribeRecord(id, listener), [id, subscribeRecord]);
    const read = useCallback(() => get(id), [id, get]);
    const readServer = useCallback(() => getServerRecord(id), [id, getServerRecord]);
    return useSyncExternalStore(listen, read, readServer);
  }

  function useIds(): readonly Id[] {
    return useSyncExternalStore(subscribeIds, getIds, getServerIds);
  }

  function upsertMany(input: Iterable<T>): void {
    const updates = collectRecords(input);
    // Freeze every replacement before publishing any part of the batch.
    for (const [id, record] of updates) {
      if (records.get(id) !== record) Object.freeze(record);
    }
    let membershipChanged = false;
    for (const [id, record] of updates) {
      const previous = records.get(id);
      if (previous === record) continue;
      if (hydrationRecords) {
        // Remember the first value for each changed ID without copying the index.
        if (!hydrationRecords.has(id)) hydrationRecords.set(id, previous);
        if (previous === undefined) hydrationIds ??= getIds();
      }
      if (previous === undefined) membershipChanged = true;
      records.set(id, record);
      queue(recordChannels.get(id));
    }
    deliver(membershipChanged);
  }

  function removeMany(input: Iterable<Id>): void {
    const ids = new Set(input);
    let membershipChanged = false;
    for (const id of ids) {
      const previous = records.get(id);
      if (previous === undefined) continue;
      if (hydrationRecords) {
        hydrationIds ??= getIds();
        if (!hydrationRecords.has(id)) hydrationRecords.set(id, previous);
        else if (hydrationRecords.get(id) === undefined) hydrationRecords.delete(id);
      }
      records.delete(id);
      membershipChanged = true;
      queue(recordChannels.get(id));
    }
    deliver(membershipChanged);
  }

  return { get, getIds, useRecord, useIds, upsertMany, removeMany };
}
